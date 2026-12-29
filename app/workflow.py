"""Máquina de estados do ticket. O modelo nunca recebe uma ferramenta de escrita."""
import re
from uuid import uuid4

from fastapi import HTTPException
from psycopg.types.json import Jsonb

from . import chat, rag
from .ai import ProviderError, financial, mask, normalize
from .db import RETRY_RULE, TENANT, audit, db


# A negação só vale quando se refere ao reenvio. "Não chegou, podem reenviar?" é um pedido.
RETRY = r"(?:reenvi|reprocess|retentativ|retry)\w*"
NEGATED_RETRY = re.compile(
    r"\b(?:nao|nunca|sem|evit\w*|cancel\w*)\s+"
    r"(?:(?:quero|queremos|desejo|gostaria|preciso|precisa|precisamos|deve\w*|pode\w*|vamos|"
    r"faca\w*|fazer|faz|e|para|que|se|o|a|de|um|mais|novo)\s+){0,4}" + RETRY
)


def route(message):
    m = normalize(message)
    if financial(m):
        return "revisao_financeira"
    if (re.search(r"\bwebhooks?\b", m)
            and re.search(r"\b" + RETRY, m)
            and not NEGATED_RETRY.search(m)):
        return "reprocessamento_webhook"
    return "consulta_documental"


def read_ticket(con, ticket, lock=False):
    row = con.execute(
        "SELECT * FROM tickets WHERE tenant=%s AND ticket_id=%s" + (" FOR UPDATE" if lock else ""),
        (TENANT, ticket),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Chamado não encontrado.")
    return row


def snapshot(con, ticket):
    row = read_ticket(con, ticket)
    row.pop("tenant")
    row.pop("event_version")
    row["proposed_action"] = None
    if row["status"] == "awaiting_approval" and not row["resolved"]:
        row["proposed_action"] = {
            "tool": "trigger_webhook_retry", "requires_human_approval": True,
            "params": {"event_id": row["event_id"], "idempotency_key": "retry-" + ticket},
        }
    row["audit"] = con.execute(
        """SELECT id,created_at,actor,kind,details FROM audit
           WHERE tenant=%s AND ticket_id=%s ORDER BY id""", (TENANT, ticket)
    ).fetchall()
    row["messages"] = chat.transcript(con, row)
    suggestion = chat.suggest(row)
    row["suggested_reply"] = suggestion[:1].upper() + suggestion[1:]
    return row


def analyze(engine, message, event_id, history=()):
    intent = route(message)
    draft, citations = rag.draft(engine, message, history)
    status, reason = "answered", "Orientação documental para revisão do analista."
    if not citations:
        status, reason = "abstained", "Sem evidência suficiente para responder ou agir."
    elif intent == "reprocessamento_webhook":
        if not event_id:
            status, reason = "blocked", "Informe o ID do evento em um novo chamado para consultar o destino."
        elif RETRY_RULE not in {c["chunk_id"] for c in citations}:
            status, reason = "blocked", "A regra de reenvio não foi citada."
        else:
            status, reason = "checking", "Aguardando consulta ao ERP e ao destino."
    return intent, draft, citations, status, reason


def submit(engine, request, *, example=None, tasks=None, from_customer=False):
    ticket = request.ticket_id
    message = mask(request.message)
    # Mesmo ID, mesmo corpo mascarado: devolve o resultado salvo sem gastar outra inferência.
    with db() as con:
        old = con.execute("SELECT * FROM tickets WHERE tenant=%s AND ticket_id=%s",
                          (TENANT, ticket)).fetchone()
        if old:
            return existing(con, old, message, request.event_id)
        if request.event_id and not con.execute(
            "SELECT 1 FROM events WHERE tenant=%s AND event_id=%s", (TENANT, request.event_id)
        ).fetchone():
            raise HTTPException(404, "Evento não cadastrado neste ambiente.")
    deferred = engine.provider == "gemini" and tasks is not None
    if deferred:
        intent, draft, citations, status, reason = route(message), "", [], "abstained", ""
    else:
        intent, draft, citations, status, reason = analyze(engine, message, request.event_id)
    with db() as con:
        result = con.execute(
            """INSERT INTO tickets (tenant,ticket_id,message,event_id,intent,engine,draft_response,
               citations,status,diagnosis) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT DO NOTHING""",
            (TENANT, ticket, message, request.event_id, intent, engine.model, draft, Jsonb(citations),
             status, reason),
        )
        if not result.rowcount:
            return existing(con, read_ticket(con, ticket), message, request.event_id)
        con.execute("UPDATE tickets SET customer_name=%s,company=%s WHERE tenant=%s AND ticket_id=%s",
                    (mask(request.customer_name), mask(request.company), TENANT, ticket))
        chat.initialize(con, ticket, message, example)
        if from_customer:
            con.execute("UPDATE tickets SET last_read=NULL WHERE tenant=%s AND ticket_id=%s",
                        (TENANT, ticket))
            audit(con, ticket, "mensagem_cliente", actor="cliente_simulado", message_id="init_0")
        if deferred:
            return enqueue(con, engine, ticket, tasks)
        audit(con, ticket, "triagem", engine=engine.model, status=status,
              chunks=[x["chunk_id"] for x in citations])
        return snapshot(con, ticket)


def existing(con, row, message, event):
    if row["message"] != message or row["event_id"] != event:
        raise HTTPException(409, "Esse ID já pertence a outro conteúdo. Use um novo ID de chamado.")
    return snapshot(con, row["ticket_id"])


def change_state(ticket, resolved):
    with db() as con:
        row = read_ticket(con, ticket, lock=True)
        if row["resolved"] != resolved:
            if resolved and (row["suggestion_state"] == "pending" or row["status"] in {"checking", "awaiting_approval"}):
                raise HTTPException(409, "Conclua a consulta e aprove ou rejeite a ação antes de resolver.")
            con.execute("UPDATE tickets SET resolved=%s WHERE tenant=%s AND ticket_id=%s",
                        (resolved, TENANT, ticket))
            audit(con, ticket, "resolvido" if resolved else "reaberto", actor="analista_local")
        return snapshot(con, ticket)


def context(con, row):
    """Última pergunta e até 12 turnos públicos anteriores, em ordem cronológica."""
    params = (TENANT, row["ticket_id"])
    latest = con.execute(
        """SELECT id,body,message_id FROM messages WHERE tenant=%s AND ticket_id=%s AND kind='customer'
           ORDER BY id DESC LIMIT 1""", params
    ).fetchone()
    if not latest:
        return row["message"], []
    turns = con.execute(
        """SELECT kind,body,message_id FROM messages WHERE tenant=%s AND ticket_id=%s
           AND id<%s AND kind IN ('customer','reply') ORDER BY id DESC LIMIT 12""",
        (*params, latest["id"]),
    ).fetchall()
    history, remaining = [], 6000
    for turn in turns:
        text = mask(turn["body"])[-remaining:]
        history.append((turn["kind"], text))
        remaining -= len(text)
        if remaining <= 0:
            break
    # Tickets anteriores ao chat guardavam a fala inicial apenas em tickets.message.
    if (remaining > 0 and len(turns) < 12 and latest["message_id"] != "init_0"
            and not any(t["message_id"] == "init_0" for t in turns)):
        history.append(("customer", mask(row["message"])[-remaining:]))
    return latest["body"], history[::-1]


def enqueue(con, engine, ticket, tasks):
    """Grava a versão com a mensagem. Só a versão mais nova pode publicar uma sugestão."""
    version = con.execute(
        """UPDATE tickets SET status='abstained',citations='[]',draft_response='',
           diagnosis='Preparando sugestão.',event_version=NULL,engine=%s,context_size=0,
           suggestion_state='pending',suggestion_version=suggestion_version+1
           WHERE tenant=%s AND ticket_id=%s RETURNING suggestion_version""",
        (engine.model, TENANT, ticket),
    ).fetchone()["suggestion_version"]
    audit(con, ticket, "geracao_iniciada", version=version, engine=engine.model)
    tasks.add_task(generate, engine, ticket, version)
    return snapshot(con, ticket)


def generate(engine, ticket, version):
    """A chamada de rede ocorre fora da transação e depois da resposta HTTP."""
    try:
        result = refresh(engine, ticket, version=version)
        if result and result["status"] == "checking":
            diagnose(ticket)
    except Exception as exc:
        # Nunca grave nem repasse o corpo de erro do provedor ou conteúdo sensível.
        reason = str(exc) if isinstance(exc, ProviderError) else "A análise falhou. Tente gerar novamente."
        with db() as con:
            applied = con.execute(
                """UPDATE tickets SET suggestion_state='error',diagnosis=%s
                   WHERE tenant=%s AND ticket_id=%s AND suggestion_version=%s AND suggestion_state='pending'""",
                (reason, TENANT, ticket, version),
            )
            if applied.rowcount:
                audit(con, ticket, "geracao_falhou", version=version, reason=reason)


def post_message(engine, ticket, item, tasks=None):
    with db() as con:
        row = read_ticket(con, ticket, lock=True)
        if not chat.append(con, row, item) or item.kind != "customer":
            return snapshot(con, ticket)
        if engine.provider == "gemini" and tasks is not None:
            return enqueue(con, engine, ticket, tasks)
        con.execute("""UPDATE tickets SET status='abstained',citations='[]',draft_response='',
                       event_version=NULL,diagnosis='Nova mensagem recebida. Atualize a sugestão.',
                       suggestion_state='ready',suggestion_version=suggestion_version+1
                       WHERE tenant=%s AND ticket_id=%s""", (TENANT, ticket))
    return refresh(engine, ticket)


def refresh(engine, ticket, tasks=None, version=None):
    with db() as con:
        row = read_ticket(con, ticket, lock=True)
        if version is not None and (
            row["suggestion_version"] != version or row["suggestion_state"] != "pending"
        ):
            return None
        if row["resolved"] or row["status"] in {"approved","rejected","checking","invalidated"}:
            raise HTTPException(409, "Aguarde uma nova mensagem para atualizar esta análise.")
        if tasks is not None and engine.provider == "gemini":
            if row["suggestion_state"] == "pending":
                return snapshot(con, ticket)
            return enqueue(con, engine, ticket, tasks)
        question, history = context(con, row)
    intent, draft, citations, status, reason = analyze(engine, question, row["event_id"], history)
    with db() as con:
        current = read_ticket(con, ticket, lock=True)
        if (current["resolved"] or current["status"] != row["status"]
                or current["suggestion_version"] != row["suggestion_version"]
                or current["suggestion_state"] != row["suggestion_state"]):
            return None if version is not None else snapshot(con, ticket)
        con.execute("""UPDATE tickets SET intent=%s,engine=%s,draft_response=%s,citations=%s,
                       status=%s,diagnosis=%s,event_version=NULL,suggestion_state='ready',context_size=%s
                       WHERE tenant=%s AND ticket_id=%s""",
                    (intent, engine.model, draft, Jsonb(citations), status, reason, len(history), TENANT, ticket))
        audit(con, ticket, "nova_analise", status=status, engine=engine.model, context_size=len(history),
              version=row["suggestion_version"], chunks=[r["chunk_id"] for r in citations])
        return snapshot(con, ticket)


def inspect_event(con, row):
    event = con.execute(
        "SELECT * FROM events WHERE tenant=%s AND event_id=%s FOR UPDATE",
        (TENANT, row["event_id"]),
    ).fetchone()
    if event["state"] == "delivered":
        return event, "O destino já confirmou o evento. Não repetir o envio."
    if event["state"] == "timeout":
        return event, "O ERP não respondeu. O estado da entrega continua incerto."
    if event["state"] != "missing" or not event["dedup"]:
        return event, "O destino não garante deduplicação. Reenvio bloqueado."
    if row["event_version"] is not None and event["version"] != row["event_version"]:
        return event, "O evento mudou desde a consulta. Faça uma nova triagem."
    if row["intent"] != "reprocessamento_webhook" or not any(
            r["chunk_id"] == RETRY_RULE for r in row["citations"]):
        return event, "A proposta não possui a regra obrigatória."
    for ref in row["citations"]:
        valid = con.execute(
            """SELECT 1 FROM eligible WHERE tenant=%s AND chunk_id=%s AND revision=%s FOR SHARE""",
            (TENANT, ref["chunk_id"], ref["revision"]),
        ).fetchone()
        if not valid:
            return event, "A fonte mudou ou perdeu vigência. Faça uma nova triagem."
    return event, None


def diagnose(ticket):
    # O status checking fica no PostgreSQL. Reiniciar a API retoma essa etapa.
    with db() as con:
        row = read_ticket(con, ticket, lock=True)
        if row["status"] != "checking":
            return
        event, error = inspect_event(con, row)
        status = "blocked" if error else "awaiting_approval"
        detail = error or "Ausência de entrega confirmada. O destino reconhece a chave original."
        con.execute(
            """UPDATE tickets SET status=%s,diagnosis=%s,event_version=%s,receipt=%s
               WHERE tenant=%s AND ticket_id=%s""",
            (status, detail, event["version"], event["receipt"], TENANT, ticket),
        )
        audit(con, ticket, "consulta_erp", actor="erp_sandbox", status=status,
              event_id=event["event_id"], version=event["version"], state=event["state"],
              dedup=event["dedup"])


def resume():
    with db() as con:
        # Após reinício, não repita chamadas externas de resultado incerto.
        con.execute("""UPDATE tickets SET suggestion_state='error',
                       diagnosis='Análise interrompida pelo reinício. Gere uma nova sugestão.'
                       WHERE tenant=%s AND suggestion_state='pending'""", (TENANT,))
        rows = con.execute("SELECT ticket_id FROM tickets WHERE tenant=%s AND status='checking'",
                           (TENANT,)).fetchall()
    for row in rows:
        diagnose(row["ticket_id"])


def decide(ticket, decision):
    # Ordem fixa de locks: ticket, evento, fontes. Auditoria e efeito local têm o mesmo commit.
    with db() as con:
        row = read_ticket(con, ticket, lock=True)
        if (decision, row["status"]) in {("approve", "approved"), ("reject", "rejected")}:
            return snapshot(con, ticket)
        if row["resolved"] or row["status"] != "awaiting_approval":
            raise HTTPException(409, "Não há proposta pendente para essa decisão.")
        receipt = None
        if decision == "reject":
            status, detail = "rejected", "Proposta rejeitada. Nenhum comando foi enviado."
            audit(con, ticket, "rejeicao", actor="analista_local")
        elif decision == "approve":
            event, problem = inspect_event(con, row)
            if problem:
                status, detail = "invalidated", problem
                receipt = event["receipt"]
                audit(con, ticket, "proposta_invalidada", reason=detail)
            else:
                # O único destino é a tabela do simulador, sem acesso a APIs de clientes.
                receipt = "rcp_" + uuid4().hex[:12]
                key = "retry-" + ticket
                con.execute(
                    """INSERT INTO executions(tenant,command_key,event_id,ticket_id,receipt)
                       VALUES (%s,%s,%s,%s,%s)""", (TENANT, key, row["event_id"], ticket, receipt),
                )
                con.execute(
                    """UPDATE events SET state='delivered',version=version+1,receipt=%s
                       WHERE tenant=%s AND event_id=%s""", (receipt, TENANT, row["event_id"]),
                )
                status, detail = "approved", "O destino simulado confirmou o reenvio."
                audit(con, ticket, "aprovacao", actor="analista_local", key=key)
                audit(con, ticket, "recibo", actor="erp_sandbox", receipt=receipt)
        else:
            raise HTTPException(422, "Decisão inválida.")
        con.execute(
            """UPDATE tickets SET status=%s,diagnosis=%s,receipt=%s
               WHERE tenant=%s AND ticket_id=%s""", (status, detail, receipt, TENANT, ticket),
        )
        return snapshot(con, ticket)
