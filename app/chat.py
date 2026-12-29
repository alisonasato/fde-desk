"""Conversa local. Nenhuma resposta ou nota é enviada a serviços de mensageria."""
import re
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from . import db as store
from .ai import Engine, mask
from .contracts import Ticket

# Os IDs do sandbox são independentes dos exemplos consumidos pela API pública.
EXAMPLES = [
    ("Mariana Costa", "Vértice Store", "missing", 2, [
        ("customer", "Oi! Um pedido foi atualizado no nosso ERP, mas a mudança ainda não apareceu na loja."),
        ("reply", "Oi, Mariana! Pode me passar o número do pedido e a mensagem de erro que apareceu?"),
        ("customer", "É o pedido #418. No histórico da integração aparece o erro 504."),
        ("customer", "Vocês conseguem reenviar o webhook pra gente?"),
    ]),
    ("Rafael Lima", "Orla Logística", None, 9, [
        ("customer", "Bom dia! Estamos integrando o sistema de pedidos."),
        ("customer", "O que significa o erro ERR_4022? Como posso corrigir?"),
    ]),
    ("Camila Santos", "Lume Design", None, 16, [
        ("customer", "Olá! Preciso de ajuda com uma cobrança."),
        ("customer", "É possível solicitar um crédito fora do prazo do contrato?"),
    ]),
    ("Bruno Almeida", "Ponto Sul", "timeout", 27, [
        ("customer", "Oi, tudo bem? Estamos com uma falha de conexão."),
        ("customer", "O ERP está fora do ar. Podem reenviar o webhook do pedido #725?"),
    ]),
    ("Juliana Mori", "Nativa Cosméticos", None, 38, [
        ("customer", "Alteramos o valor do pedido e fizemos uma nova chamada."),
        ("customer", "A API retornou HTTP 409. Posso reutilizar a mesma chave?"),
    ]),
    ("Lucas Martins", "Cais Digital", "delivered", 56, [
        ("customer", "Olá! A tela de pedidos ainda está desatualizada."),
        ("customer", "Conseguem verificar a entrega e reenviar o webhook?"),
    ]),
]


def examples():
    """Instala os exemplos uma única vez, pelo motor local, sem chamadas pagas."""
    from . import workflow
    engine = Engine(local_example=True)
    with store.db() as con:
        existing = {r["ticket_id"] for r in con.execute(
            "SELECT ticket_id FROM tickets WHERE tenant=%s AND ticket_id LIKE 'ATD-98%%'",
            (store.TENANT,),
        )}
    for index, (name, company, scenario, age, lines) in enumerate(EXAMPLES):
        ticket = f"ATD-{98412-index}"
        if ticket in existing:
            continue
        event = None
        if scenario:
            with store.db() as con:
                event = store.create_event(con, scenario, f"evt_chat_{index+1:02d}")
        text = " ".join(body for kind, body in lines if kind == "customer")
        item = Ticket(ticket_id=ticket, customer_name=name, company=company,
                      message=text, event_id=event)
        data = workflow.submit(engine, item, example=(index, age, lines))
        if data["status"] == "checking":
            workflow.diagnose(ticket)


def initialize(con, ticket, message, example=None):
    now = datetime.now(timezone.utc)
    photo, age, lines = example or (None, 0, [("customer", message)])
    first = now - timedelta(minutes=age + len(lines) - 1)
    con.execute("""UPDATE tickets SET portrait=%s, created_at=%s, last_read=%s
                   WHERE tenant=%s AND ticket_id=%s""",
                (photo, first, None if photo in [1, 2, 3] else now, store.TENANT, ticket))
    for idx, (kind, body) in enumerate(lines):
        con.execute("""INSERT INTO messages(tenant,ticket_id,message_id,kind,body,created_at)
                       VALUES (%s,%s,%s,%s,%s,%s)""",
                    (store.TENANT, ticket, f"init_{idx}", kind, body, first + timedelta(minutes=idx)))


def transcript(con, row):
    history = con.execute(
        """SELECT id,kind,body,created_at,message_id='init_0' AS initial FROM messages
           WHERE tenant=%s AND ticket_id=%s ORDER BY id""",
        (store.TENANT, row["ticket_id"]),
    ).fetchall()
    if not history or not history[0]["initial"]:
        history.insert(0, {"id": 0, "kind": "customer", "body": row["message"], "created_at": row["created_at"]})
    for item in history:
        item.pop("initial", None)
    return history


def inbox(con):
    return con.execute(
        """SELECT t.ticket_id,t.customer_name,t.company,t.portrait,t.status,t.resolved,
                  t.suggestion_state,t.suggestion_version,m.id AS last_message_id,
                  COALESCE(m.body,t.message) AS preview,coalesce(m.kind,'customer') AS kind,
                  COALESCE(m.created_at,t.created_at) AS updated,
                  (m.kind='customer' AND (t.last_read IS NULL OR t.last_read<m.created_at)) AS unread
           FROM tickets t
           LEFT JOIN LATERAL (
             SELECT id,body,kind,created_at FROM messages
             WHERE tenant=t.tenant AND ticket_id=t.ticket_id AND kind<>'note'
             ORDER BY id DESC LIMIT 1
           ) m ON TRUE
           WHERE t.tenant=%s AND (t.customer_name <> '' OR m.kind IS NOT NULL)
           ORDER BY updated DESC,t.ticket_id""", (store.TENANT,)
    ).fetchall()


def customer_summary(row):
    return {k: row[k] for k in ("ticket_id", "customer_name", "company", "portrait", "resolved")}


def customer_view(row):
    """Projeção pública idêntica para leituras e envios do simulador."""
    messages = [
        {k: item[k] for k in ("id", "kind", "body", "created_at")}
        for item in row["messages"] if item["kind"] in {"customer", "reply"}
    ]
    return {**customer_summary(row), "messages": messages}


def suggest(row):
    """Separa a comunicação ao cliente da instrução operacional para o atendente."""
    if row["suggestion_state"] != "ready":
        return ""
    status = row["status"]
    name = row["customer_name"].split()
    hello = f"{name[0]}, " if name else ""
    latest = next(m["body"] for m in reversed(row["messages"]) if m["kind"] == "customer")
    order = re.search(r"pedido\s*#?(\d{1,8})\b", latest + " " + row["message"], re.I)
    target = f" do pedido #{order[1]}" if order else ""
    if status == "approved":
        return f"{hello}o webhook{target} foi reenviado e o destino confirmou o recebimento. Pode verificar se a atualização já aparece para você?"
    if status == "awaiting_approval":
        if row["engine"] != "extrativo-local":
            return row["draft_response"] + " O reenvio aguarda aprovação."
        return (f"{hello}verifiquei que o webhook{target} não chegou ao destino. "
                "O reenvio está aguardando aprovação. Aviso por aqui assim que a entrega for confirmada.")
    if status == "blocked" and row["receipt"]:
        return f"{hello}o destino já confirmou o recebimento do webhook{target}. Pode atualizar a página e verificar se a mudança apareceu?"
    if status in ("blocked", "checking", "invalidated", "rejected"):
        return f"{hello}o reenvio ainda não foi realizado. Precisamos verificar a integração antes de tentar novamente para evitar duplicidade."
    if status == "abstained":
        return f"{hello}preciso confirmar essa informação com a equipe responsável antes de te orientar. Posso dar continuidade ao atendimento por aqui?"
    if row["engine"] == "extrativo-local" and row["citations"]:
        source = row["citations"][0]["chunk_id"]
        if source == store.RETRY_RULE:
            return f"{hello}em caso de erro 504, primeiro precisamos verificar se o destino recebeu o evento. Um novo envio exige confirmação de que ele não chegou e proteção contra duplicidade."
        if source == "chk_110":
            return f"{hello}o erro ERR_4022 indica que faltou o identificador do pedido. Confira se o campo order_id está preenchido antes de publicar o evento novamente."
        if source == "chk_111":
            return f"{hello}o erro 409 ocorre quando a mesma chave é usada com dados diferentes. Compare as duas versões do pedido e preserve a publicação original."
    return row["draft_response"]


def append(con, row, item):
    key = (store.TENANT, row["ticket_id"])
    if item.message_id.startswith("init_"):
        raise HTTPException(422, "O prefixo init_ está reservado.")
    body = mask(item.body)
    previous = con.execute(
        "SELECT body,kind FROM messages WHERE tenant=%s AND ticket_id=%s AND message_id=%s",
        (*key, item.message_id),
    ).fetchone()
    if previous:
        if previous != {"body": body, "kind": item.kind}:
            raise HTTPException(409, "ID de mensagem já usado com outro conteúdo.")
        return False
    if row["resolved"]:
        raise HTTPException(409, "Reabra o atendimento para incluir uma mensagem.")
    con.execute("""INSERT INTO messages (tenant,ticket_id,message_id,kind,body)
                   VALUES (%s,%s,%s,%s,%s)""", (*key, item.message_id, item.kind, body))
    store.audit(con, row["ticket_id"], {"reply": "resposta_local", "note": "nota_interna",
                "customer": "mensagem_cliente"}[item.kind],
                actor="cliente_simulado" if item.kind == "customer" else "analista_local",
                message_id=item.message_id)
    return True
