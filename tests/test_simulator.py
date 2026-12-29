import json

from app import db, live
from .test_gemini import google  # noqa: F401 - usa o mesmo transporte fictício

BASE = "/v1/simulator/conversations"
TICKET = "SIM-10AAAABBBB22"
URL = BASE + "/" + TICKET
FIRST = {"customer_name": "Rafael", "ticket_id": TICKET, "message": "Recebi ERR_4022"}
DESK = "/v1/tickets/" + TICKET
KEYS = {"customer_name", "company", "portrait", "ticket_id", "resolved"}


def test_public_data_and_private_notes(api):
    assert api.get("/cliente").status_code == 200
    lobby = api.post("/v1/simulator/start", json={}).json()
    assert len(lobby["conversations"]) == 6
    assert all(set(row) == KEYS for row in lobby["conversations"])
    first = api.post(BASE, json=FIRST).json()
    assert set(first) == KEYS | {"messages"}
    assert len(first["messages"]) == 1
    assert api.get("/v1/conversations").json()[0]["unread"]
    assert api.get(URL).json() == first
    assert api.get("/v1/conversations").json()[0]["unread"]
    api.post(DESK+"/messages", json={"message_id":"private", "kind":"note", "body":"Nota secreta"}).raise_for_status()
    assert api.get(URL).json() == first
    api.post(DESK+"/messages", json={"message_id":"reply", "kind":"reply", "body":"Vou conferir."}).raise_for_status()
    second = {"message_id":"public", "body":"Qual o campo?"}
    result = api.post(URL+"/messages", json=second).json()
    assert api.post(URL+"/messages", json=second).json() == result
    assert set(result) == KEYS | {"messages"}
    assert [m["kind"] for m in result["messages"]] == ["customer", "reply", "customer"]
    assert "Nota secreta" not in str(result)
    assert api.get(URL).json() == result
    assert api.post(URL+"/messages", json={**second, "kind":"reply"}).status_code == 422
    assert api.post(URL+"/messages", json={**second, "body":"outro"}).status_code == 409
    assert api.post(BASE, json={**FIRST, "event_id":"evt_7721a"}).status_code == 422


def test_resolve_reopen_and_authorization(api, monkeypatch):
    api.post(BASE, json=FIRST).raise_for_status()
    msg = {"message_id":"client_01", "body":"Obrigado!"}
    api.post(DESK+"/state", json={"resolved":True}).raise_for_status()
    assert api.get(URL).json()["resolved"]
    assert api.post(URL+"/messages", json=msg).status_code == 409
    api.post(DESK+"/state", json={"resolved":False}).raise_for_status()
    assert not api.post(URL+"/messages", json=msg).json()["resolved"]
    monkeypatch.setenv("APP_TOKEN", "token-ficticio")
    for path in [BASE, URL, "/v1/live", "/v1/simulator/live"]:
        assert api.get(path).status_code == 401
    assert api.post(URL+"/messages", json=msg).status_code == 401
    assert api.get(URL, headers={"X-App-Token":"token-ficticio"}).status_code == 200


def test_simulator_generates_once_and_keeps_gemini_private(api, google):
    for _ in range(2):
        api.post(BASE, json=FIRST).raise_for_status()
    for _ in range(2):
        incoming = api.post(URL+"/messages", json={"message_id":"m02", "body":"Qual campo?"}).json()
        assert set(incoming) == KEYS | {"messages"}
        assert "order_id" not in str(incoming)
    assert len(google["prompts"]) == 2
    desk = api.get(DESK).json()
    assert desk["suggestion_state"] == "ready" and desk["context_size"] == 1
    assert "order_id" in desk["suggested_reply"]
    assert desk["citations"][0]["chunk_id"] == "chk_110"


def test_commit_and_public_event_filter(api):
    tenant = db.TENANT
    assert live.event(json.dumps(["other", TICKET, "mensagem_cliente"]), tenant, False) is None
    for kind in ["nota_interna", "nova_analise", "geracao_iniciada", "aprovacao"]:
        assert live.event(json.dumps([tenant, TICKET, kind]), tenant, True) is None
    with db.db() as con:
        con.autocommit = True
        con.execute("LISTEN fde_desk")
        api.post(BASE, json=FIRST).raise_for_status()
        changes = [live.event(n.payload, tenant, True) for n in con.notifies(timeout=0.3)]
        assert 'data: {"id": "' + TICKET + '"}\n\n' in changes
        with db.db() as tx:
            db.audit(tx, TICKET, "mensagem_cliente")
            tx.rollback()
        assert not any(live.event(n.payload, tenant, True) for n in con.notifies(timeout=0.2))
