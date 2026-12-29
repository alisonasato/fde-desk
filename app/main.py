import os
import secrets
from threading import Lock
from time import monotonic
from contextlib import asynccontextmanager

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Request, Security
from fastapi.responses import FileResponse, JSONResponse, HTMLResponse
from fastapi.security import APIKeyHeader
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .incidents import incident_view
from . import chat, live, rag, workflow
from .ai import Engine, ProviderError, mask
from .contracts import (ChatMessage, ConversationState, CustomerMessage, Decision, Document,
                        Identifier, Input, NewConversation, Scenario, Ticket)
from .db import BASE, SEED, TENANT, bootstrap, create_event, db

engine = Engine()
token_header = APIKeyHeader(name="X-App-Token", auto_error=False)


sessions: dict[str, float] = {}
session_lock = Lock()
SESSION_SECONDS = 8 * 3600


def authorize(token: str | None = Security(token_header)):
    expected = os.getenv("APP_TOKEN", "")
    if expected and not secrets.compare_digest(expected.encode(), (token or "").encode()):
        with session_lock:
            if sessions.get(token, 0) <= monotonic():
                raise HTTPException(401, "Informe o token local da aplicação.")


@asynccontextmanager
async def lifespan(_app):
    bootstrap()
    workflow.resume()
    yield
    if engine.client:
        engine.client.close()


app = FastAPI(
    title="Case 02 · Atendimento com copiloto", version="1.2.0", lifespan=lifespan,
    description="Base local e RAG com aprovação humana. O destino de reenvios é um simulador.",
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
secured = [Depends(authorize)]


@app.post("/v1/session")
def sign_in(token: str | None = Security(token_header)):
    expected = os.getenv("APP_TOKEN", "")
    if not expected or not secrets.compare_digest(expected.encode(), (token or "").encode()):
        raise HTTPException(401, "Código de acesso inválido.")
    key = secrets.token_urlsafe(32)
    with session_lock:
        now = monotonic()
        for old in [k for k, expiry in sessions.items() if expiry <= now]:
            del sessions[old]
        sessions[key] = now + SESSION_SECONDS
    return {"session": key}


@app.post("/v1/session/logout")
def sign_out(token: str | None = Security(token_header)):
    with session_lock:
        sessions.pop(token, None)
    return {"ok": True}


@app.middleware("http")
async def browser_boundary(request: Request, call_next):
    if request.method not in ("GET", "HEAD"):
        origin = request.headers.get("origin")
        if origin and origin != f"{request.url.scheme}://{request.headers.get('host')}":
            return JSONResponse({"detail": "Origem não autorizada."}, 403)
        if request.headers.get("content-type", "").split(";")[0] != "application/json":
            return JSONResponse({"detail": "Envie um corpo JSON."}, 415)
    response = await call_next(request)
    # Somente as telas da demonstração podem ser incorporadas na mesma origem.
    response.headers["X-Frame-Options"] = "SAMEORIGIN" if request.url.path in {"/", "/cliente", "/incidentes"} else "DENY"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(ProviderError)
async def ai_error(_request, exc):
    return JSONResponse({"detail": str(exc)}, status_code=503)


@app.get("/incidentes", include_in_schema=False)
def incident_frame():
    return HTMLResponse(incident_view())


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(BASE / "static" / "index.html")


@app.get("/cliente", include_in_schema=False)
def simulator():
    return FileResponse(BASE / "static" / "cliente.html")


@app.get("/demo", include_in_schema=False)
def demo():
    return FileResponse(BASE / "static" / "demo.html")


@app.get("/v1/live", dependencies=secured)
async def desk_events():
    """Avisos do painel em tempo real. A API continua sendo a fonte dos dados."""
    return live.stream(TENANT, customer=False)


@app.get("/v1/simulator/live", dependencies=secured)
async def customer_events():
    """Avisa o simulador apenas quando há mudanças públicas."""
    return live.stream(TENANT, customer=True)


@app.post("/v1/simulator/start", dependencies=secured)
def simulator_start(item: Input):
    chat.examples()
    return {"provider": engine.provider, "conversations": simulator_list()}


@app.get("/v1/simulator/conversations", dependencies=secured)
def simulator_list():
    with db() as con:
        return [chat.customer_summary(row) for row in chat.inbox(con)]


@app.post("/v1/simulator/conversations", dependencies=secured)
def start_conversation(item: NewConversation, tasks: BackgroundTasks):
    result = workflow.submit(engine, item, tasks=tasks, from_customer=True)
    return chat.customer_view(result)


@app.get("/v1/simulator/conversations/{ticket_id}", dependencies=secured)
def customer_chat(ticket_id: Identifier):
    with db() as con:
        row = workflow.read_ticket(con, ticket_id)
        row["messages"] = chat.transcript(con, row)
        return chat.customer_view(row)


@app.post("/v1/simulator/conversations/{ticket_id}/messages", dependencies=secured)
def customer_send(ticket_id: Identifier, item: CustomerMessage, tasks: BackgroundTasks):
    message = ChatMessage(kind="customer", message_id=item.message_id, body=item.body)
    result = workflow.post_message(engine, ticket_id, message, tasks=tasks)
    if result["status"] == "checking":
        tasks.add_task(workflow.diagnose, ticket_id)
    return chat.customer_view(result)


@app.get("/health")
def health():
    """Prontidão local. Não faz uma chamada paga ao provedor."""
    with db() as con:
        counts = con.execute(
            """SELECT count(*) AS eligible, count(e.chunk_id) AS indexed,
               (SELECT extversion FROM pg_extension WHERE extname='vector') AS pgvector
               FROM eligible c LEFT JOIN embeddings e ON e.tenant=c.tenant AND
               e.chunk_id=c.chunk_id AND e.revision=c.revision AND e.model=%s
               WHERE c.tenant=%s""", (engine.vector_model, TENANT)
        ).fetchone()
    return {"status": "ok", "provider": engine.provider, "model": engine.model,
            "vector_model": engine.vector_model, "configured": not engine.online or bool(engine.client),
            "token_required": bool(os.getenv("APP_TOKEN")), **counts}


@app.get("/v1/chunks", dependencies=secured)
def documents():
    with db() as con:
        return con.execute(
            """SELECT c.chunk_id,c.doc,c.section,c.content,c.active,c.effective_date,c.expires_at,
                      c.revision, v.chunk_id IS NOT NULL AS eligible, e.chunk_id IS NOT NULL AS indexed
               FROM chunks c LEFT JOIN eligible v USING(tenant,chunk_id)
               LEFT JOIN embeddings e ON e.tenant=c.tenant AND e.chunk_id=c.chunk_id
                   AND e.revision=c.revision AND e.model=%s
               WHERE c.tenant=%s ORDER BY c.active DESC,c.chunk_id""", (engine.vector_model, TENANT)
        ).fetchall()


@app.put("/v1/chunks/{chunk_id}", dependencies=secured)
def save_document(chunk_id: Identifier, item: Document):
    """Salva uma seção. Trechos do exemplo são reservados e alterações invalidam o vetor antigo."""
    if chunk_id in {x[0] for x in SEED}:
        raise HTTPException(409, "Trecho reservado do exemplo. Use um novo identificador.")
    with db() as con:
        return con.execute(
            """INSERT INTO chunks AS c
               (tenant,chunk_id,doc,section,content,active,effective_date,expires_at)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (tenant,chunk_id) DO UPDATE SET
                 doc=EXCLUDED.doc,section=EXCLUDED.section,content=EXCLUDED.content,
                 active=EXCLUDED.active,effective_date=EXCLUDED.effective_date,
                 expires_at=EXCLUDED.expires_at,revision=c.revision+
                 CASE WHEN (c.doc,c.section,c.content,c.active,c.effective_date,c.expires_at)
                   IS DISTINCT FROM (EXCLUDED.doc,EXCLUDED.section,EXCLUDED.content,
                     EXCLUDED.active,EXCLUDED.effective_date,EXCLUDED.expires_at)
                   THEN 1 ELSE 0 END
               RETURNING chunk_id,revision,active""",
            (TENANT, chunk_id, mask(item.doc), mask(item.section), mask(item.content),
             item.active, item.effective_date, item.expires_at),
        ).fetchone()


@app.post("/v1/index", dependencies=secured)
def build_index(item: Input):
    """Indexa fontes pendentes. O uso de um provedor externo pode consumir créditos."""
    return {"indexed_now": rag.index(engine), "model": engine.vector_model}


@app.post("/v1/sandbox/events", dependencies=secured)
def add_event(scenario: Scenario):
    """Cria um novo evento sintético. Nenhum evento existente é alterado."""
    with db() as con:
        return {"event_id": create_event(con, scenario.scenario)}


@app.post("/v1/tickets", dependencies=secured)
def triage(item: Ticket, tasks: BackgroundTasks):
    """Cria o chamado. No Gemini, acompanhe suggestion_state até ready ou error."""
    result = workflow.submit(engine, item, tasks=tasks)
    if result["status"] == "checking":
        tasks.add_task(workflow.diagnose, item.ticket_id)
    return result


@app.get("/v1/tickets", dependencies=secured)
def recent():
    with db() as con:
        return con.execute(
            """SELECT ticket_id,status,created_at,engine,suggestion_state FROM tickets WHERE tenant=%s
               ORDER BY created_at DESC LIMIT 30""", (TENANT,)
        ).fetchall()


@app.get("/v1/tickets/{ticket_id}", dependencies=secured)
def get_ticket(ticket_id: Identifier):
    with db() as con:
        return workflow.snapshot(con, ticket_id)


@app.post("/v1/tickets/{ticket_id}/decision", dependencies=secured)
def decide(ticket_id: Identifier, item: Decision):
    """Confirma ou rejeita a única proposta pendente. Os parâmetros vêm do servidor."""
    return workflow.decide(ticket_id, item.decision)


@app.post("/v1/sandbox/inbox", dependencies=secured)
def seed_inbox(item: Input):
    """Instala as conversas fictícias ausentes com o motor local, sem créditos."""
    chat.examples()
    return inbox()


@app.get("/v1/conversations", dependencies=secured)
def inbox():
    with db() as con:
        return chat.inbox(con)


@app.post("/v1/tickets/{ticket_id}/read", dependencies=secured)
def mark_read(ticket_id: Identifier, item: Input):
    with db() as con:
        con.execute("UPDATE tickets SET last_read=clock_timestamp() WHERE tenant=%s AND ticket_id=%s",
                    (TENANT, ticket_id))
        return workflow.snapshot(con, ticket_id)


@app.post("/v1/tickets/{ticket_id}/messages", dependencies=secured)
def append_message(ticket_id: Identifier, item: ChatMessage, tasks: BackgroundTasks):
    """Registra uma resposta ou nota local. Uma fala simulada do cliente gera nova análise."""
    result = workflow.post_message(engine, ticket_id, item, tasks=tasks)
    if result["status"] == "checking":
        tasks.add_task(workflow.diagnose, ticket_id)
    return result


@app.post("/v1/tickets/{ticket_id}/suggestion", dependencies=secured)
def regenerate(ticket_id: Identifier, item: Input, tasks: BackgroundTasks):
    result = workflow.refresh(engine, ticket_id, tasks=tasks)
    if result["status"] == "checking":
        tasks.add_task(workflow.diagnose, ticket_id)
    return result


@app.post("/v1/tickets/{ticket_id}/state", dependencies=secured)
def conversation_state(ticket_id: Identifier, item: ConversationState):
    return workflow.change_state(ticket_id, item.resolved)


app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
