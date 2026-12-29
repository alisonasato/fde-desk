import json
from pathlib import Path
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

TENANT = "org_demo"
RETRY_RULE = "chk_109"
BASE = Path(__file__).parent

# Apenas o procedimento incluído pelo servidor pode autorizar uma proposta.
SEED = [
    (RETRY_RULE, "manual-integracao-v3.pdf", "4.2 Retentativas",
     "Em caso de erro HTTP 504 na entrega de um webhook, confirme no destino se o evento "
     "foi recebido. Só proponha reenviar o webhook quando a ausência estiver confirmada e o "
     "destino garantir deduplicação pela referência original. O reenvio exige aprovação "
     "humana. Se a consulta ao ERP estiver pendente, mantenha o reenvio bloqueado.", True),
    ("chk_110", "manual-integracao-v3.pdf", "4.3 Código ERR_4022",
     "O código ERR_4022 indica que o identificador do pedido está ausente. Confira o campo "
     "order_id no corpo do evento e corrija a origem antes de realizar uma nova publicação.", True),
    ("chk_111", "manual-integracao-v3.pdf", "2.1 Idempotência",
     "Envie o identificador do evento no cabeçalho Idempotency-Key. Quando a mesma chave é "
     "reutilizada com conteúdo diferente, a API retorna HTTP 409. Preserve a publicação original "
     "e compare as versões do pedido antes de prosseguir.", True),
    ("chk_024", "manual-integracao-v2.pdf", "3.1 Procedimento antigo",
     "Versão obsoleta. O reenvio de webhook após um erro HTTP 504 era feito automaticamente.", False),
]


def db():
    # psycopg lê PGHOST, PGDATABASE, PGUSER e PGPASSWORD diretamente do ambiente.
    return psycopg.connect(row_factory=dict_row, connect_timeout=5)


def bootstrap():
    with db() as con:
        con.execute((BASE / "schema.sql").read_text(encoding="utf-8"))
        for item in SEED:
            con.execute(
                """INSERT INTO chunks (tenant,chunk_id,doc,section,content,active,effective_date)
                   VALUES (%s,%s,%s,%s,%s,%s,'2024-01-01') ON CONFLICT DO NOTHING""",
                (TENANT, *item),
            )
        for event, scenario in [
            ("evt_7721a", "missing"), ("evt_7722b", "timeout"),
            ("evt_7723c", "delivered"), ("evt_7724d", "no_dedup"),
        ]:
            create_event(con, scenario, event)


def create_event(con, scenario, event=None):
    event = event or "evt_" + uuid4().hex[:16]
    con.execute(
        """INSERT INTO events(tenant,event_id,state,dedup,receipt)
           VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
        (TENANT, event, "missing" if scenario == "no_dedup" else scenario,
         scenario != "no_dedup", "rcp_" + event[4:] if scenario == "delivered" else None),
    )
    return event


def audit(con, ticket, kind, actor="sistema", **details):
    con.execute(
        "INSERT INTO audit(tenant,ticket_id,kind,actor,details) VALUES (%s,%s,%s,%s,%s)",
        (TENANT, ticket, kind, actor, Jsonb(details)),
    )
    # O PostgreSQL só entrega o aviso depois do commit. O texto fica no banco.
    con.execute("SELECT pg_notify('fde_desk',%s)", (json.dumps([TENANT, ticket, kind]),))
