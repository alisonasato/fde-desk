"""Avisos leves de alteração para a mesa e o simulador local."""
import json

import psycopg
from fastapi.responses import StreamingResponse

PUBLIC = {"mensagem_cliente", "resposta_local", "resolvido", "reaberto"}


def event(payload, tenant, customer):
    try:
        org, ticket, kind = json.loads(payload)
        if org != tenant or not isinstance(ticket, str) or not isinstance(kind, str):
            return None
    except (TypeError, ValueError):
        return None
    if customer and kind not in PUBLIC:
        return None
    data = {"id": ticket}
    if not customer:
        data["kind"] = kind
    return f"data: {json.dumps(data)}\n\n"


async def notifications(tenant, customer):
    # Uma assinatura por aba. O cliente sincroniza o estado ao abrir ou reconectar.
    async with await psycopg.AsyncConnection.connect(autocommit=True, connect_timeout=5) as con:
        await con.execute("LISTEN fde_desk")
        yield "data: {}\n\n"
        while True:
            async for notice in con.notifies(timeout=12):
                data = event(notice.payload, tenant, customer)
                if data:
                    yield data
            yield ": keepalive\n\n"


def stream(tenant, customer):
    return StreamingResponse(notifications(tenant, customer), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
