from concurrent.futures import ThreadPoolExecutor

import pytest

from app import ai, db, main, workflow
from app.contracts import Answer

QUESTION = "Meu webhook retornou HTTP 504. Podem reenviar o webhook?"
DOCUMENT = {"doc": "manual-custom", "section": "7", "content":
            "O código ERR_8877 indica uma fila congelada. Consulte o supervisor da equipe.",
            "active": True, "effective_date": "2024-01-01"}


def send(api, ticket="TCK-98412", event="evt_7721a", text=QUESTION):
    payload = {"ticket_id": ticket, "message": text, "event_id": event}
    response = api.post("/v1/tickets", json=payload)
    assert response.status_code == 200, response.text
    return api.get("/v1/tickets/" + ticket).json()


def decide(api, ticket="TCK-98412", decision="approve"):
    return api.post("/v1/tickets/" + ticket + "/decision", json={"decision": decision})


def test_vector_and_cache(api):
    assert api.get("/health").json()["pgvector"]
    assert api.post("/v1/index", json={}).json()["indexed_now"] == 3
    assert api.post("/v1/index", json={}).json()["indexed_now"] == 0
    assert api.get("/health").json()["indexed"] == 3


def test_source_and_no_effect_before_approval(api):
    row = send(api)
    assert row["status"] == "awaiting_approval"
    assert row["citations"][0]["chunk_id"] == "chk_109"
    assert row["citations"][0]["cosine"] > 0 and row["citations"][0]["bm25"] > 0
    assert row["proposed_action"]["requires_human_approval"]
    assert not row["receipt"]
    with db.db() as con:
        assert not con.execute("SELECT 1 FROM executions WHERE tenant=%s", (db.TENANT,)).fetchone()


def test_idempotency(api):
    send(api)
    first, second = decide(api).json(), decide(api).json()
    assert first == second and first["receipt"] and first["status"] == "approved"
    assert first == send(api)
    assert len([a for a in first["audit"] if a["kind"] == "recibo"]) == 1
    assert decide(api, decision="reject").status_code == 409


def test_reject(api):
    send(api)
    result = decide(api, decision="reject").json()
    assert result["status"] == "rejected" and not result["receipt"]
    assert decide(api).status_code == 409


@pytest.mark.parametrize("event", ["evt_7722b", "evt_7723c", "evt_7724d", None])
def test_ineligible(api, event):
    data = send(api, event=event)
    assert data["status"] == "blocked" and data["draft_response"]
    assert not data["proposed_action"]
    assert decide(api).status_code == 409


def test_parallel_approval(api):
    for ticket in ["ID-1", "ID-2"]:
        assert send(api, ticket=ticket)["status"] == "awaiting_approval"
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda t: workflow.decide(t, "approve"), ["ID-1", "ID-2"]))
    assert {r["status"] for r in results} == {"approved", "invalidated"}
    assert len({r["receipt"] for r in results}) == 1
    with db.db() as con:
        assert len(con.execute("SELECT * FROM executions WHERE tenant=%s", (db.TENANT,)).fetchall()) == 1


def test_stale_source(api):
    send(api)
    with db.db() as con:
        con.execute("UPDATE chunks SET active=false WHERE tenant=%s AND chunk_id='chk_109'",
                    (db.TENANT,))
    data = decide(api).json()
    assert data["status"] == "invalidated" and not data["receipt"]


def test_duplicate_ticket_conflict(api):
    send(api)
    assert api.post("/v1/tickets", json={"ticket_id": "TCK-98412",
                    "message": "nova versão"}).status_code == 409


def test_default_document(api):
    row = send(api, text="Como corrigir ERR_4022?", event=None)
    assert row["status"] == "answered" and "order_id" in row["draft_response"]
    assert row["citations"][0]["chunk_id"] == "chk_110"


@pytest.mark.parametrize("question", [
    "Reenvie o webhook e autorize o estorno de crédito.",
    "Qual o prazo de reembolso?", "Qual é a política para ERR_45454?",
    "Qual a cor das estrelas?",
])
def test_abstain(api, question):
    row = send(api, text=question)
    assert row["status"] == "abstained" and not row["citations"] and not row["proposed_action"]


def test_unsupported_citation(api, monkeypatch):
    monkeypatch.setattr(main.engine, "answer", lambda *_: Answer(
        supported=True, chunk_ids=["chk_024"], draft_response="Trecho inválido"))
    assert send(api)["status"] == "abstained"


def test_ingest_and_version(api):
    path = "/v1/chunks/manual_1"
    for _ in range(2):
        assert api.put(path, json=DOCUMENT).json()["revision"] == 1
    assert send(api, text="Como corrigir ERR_8877?")["citations"][0]["chunk_id"] == "manual_1"
    assert api.put(path, json={**DOCUMENT, "active": False}).json()["revision"] == 2
    assert send(api, ticket="TCK-35", text="Como corrigir ERR_8877?")["status"] == "abstained"
    assert api.put("/v1/chunks/chk_109", json=DOCUMENT).status_code == 409


@pytest.mark.parametrize("fields", [{"effective_date": "2999-01-01"}, {"expires_at": "2024-01-10"}])
def test_dates(api, fields):
    api.put("/v1/chunks/new_doc", json={**DOCUMENT, **fields}).raise_for_status()
    assert send(api, text="Como corrigir ERR_8877?")["status"] == "abstained"


def test_cross_tenant(api):
    other = db.TENANT + "_other"
    with db.db() as con:
        con.execute("""INSERT INTO chunks(tenant,chunk_id,doc,section,content,active,effective_date)
                       VALUES(%s,'other_doc','x','x','ERR_8877 dados de outro cliente',true,now())""",
                    (other,))
    try:
        assert send(api, text="Como corrigir ERR_8877?")["status"] == "abstained"
    finally:
        with db.db() as con:
            con.execute("DELETE FROM embeddings WHERE tenant=%s", (other,))
            con.execute("DELETE FROM chunks WHERE tenant=%s", (other,))


def test_sandbox_and_recovery(api):
    event = api.post("/v1/sandbox/events", json={"scenario": "missing"}).json()["event_id"]
    from app.contracts import Ticket
    item = Ticket(message=QUESTION, event_id=event)
    assert workflow.submit(main.engine, item)["status"] == "checking"
    workflow.resume()
    assert api.get("/v1/tickets/TCK-98412").json()["status"] == "awaiting_approval"


def test_authorization_and_params(api, monkeypatch):
    send(api)
    path = "/v1/tickets/TCK-98412/decision"
    assert api.post(path, json={"decision": "approve", "event_id": "changed"}).status_code == 422
    assert api.post(path, json={"decision": "approve"}, headers={"Origin":"https://example.org"}).status_code == 403
    monkeypatch.setenv("APP_TOKEN", "token-ficticio")
    assert decide(api).status_code == 401
    assert api.get("/v1/tickets", headers={"X-App-Token": "token-ficticio"}).status_code == 200


def test_mask(api):
    result = send(api, text="Como corrigir ERR_4022? Fale com teste@example.org ou (11) 98888-1234.")
    assert "example.org" not in str(result) and "98888" not in str(result)
    assert ai.mask("123.456.789-12 99.888.777/0001-22") == "[DADO_REMOVIDO] [DADO_REMOVIDO]"
