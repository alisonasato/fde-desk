from app import main
from .test_case import send, decide


def test_examples_are_local_and_keep_history(api, monkeypatch):
    def fail(*a):
        raise AssertionError("O provedor da conta não deve ser usado para exemplos.")
    monkeypatch.setattr(main.engine, "embed", fail)
    for _ in range(2):
        rows = api.post("/v1/sandbox/inbox", json={}).json()
        assert len(rows) == 6
        assert rows[0]["customer_name"] == "Mariana Costa"
    item = api.get("/v1/tickets/ATD-98412").json()
    assert len(item["messages"]) == 4
    assert item["status"] == "awaiting_approval"
    assert "#418" in item["suggested_reply"]
    assert item["proposed_action"]["requires_human_approval"]


def test_replies_and_notes(api):
    send(api)
    base = "/v1/tickets/TCK-98412"
    for kind in ["reply", "note"]:
        item = {"kind": kind, "body": "Mensagem " + kind, "message_id": "msg_" + kind}
        for _ in range(2):
            updated = api.post(base+"/messages", json=item).json()
        assert updated["status"] == "awaiting_approval" and not updated["receipt"]
        assert api.post(base+"/messages", json={**item, "body": "outra"}).status_code == 409
    transcript = api.get(base).json()["messages"]
    assert [m["kind"] for m in transcript] == ["customer", "reply", "note"]
    assert api.get("/v1/conversations").json()[0]["preview"] == "Mensagem reply"
    assert api.post(base+"/state", json={"resolved": True}).status_code == 409
    assert decide(api).json()["status"] == "approved"
    assert api.post(base+"/state", json={"resolved": True}).json()["resolved"]
    assert api.post(base+"/messages", json={**item, "message_id": "new"}).status_code == 409
    assert not api.post(base+"/state", json={"resolved": False}).json()["resolved"]


def test_follow_up_is_reanalyzed(api):
    send(api)
    base = "/v1/tickets/TCK-98412"
    item = {"kind": "customer", "body": "Qual é o prazo para obter crédito?", "message_id": "msg2"}
    data = api.post(base+"/messages", json=item).json()
    assert data["status"] == "abstained" and not data["proposed_action"]
    assert decide(api).status_code == 409
    assert api.get("/v1/conversations").json()[0]["unread"]
    api.post(base+"/read", json={}).raise_for_status()
    assert not api.get("/v1/conversations").json()[0]["unread"]
    followup = {"kind":"customer", "body":"Como corrigir ERR_4022?", "message_id":"msg3"}
    data = api.post(base+"/messages", json=followup).json()
    assert "order_id" in data["suggested_reply"]
    refreshed = api.post(base+"/suggestion", json={}).json()
    assert refreshed["status"] == "answered"
    assert len(refreshed["messages"]) == 3
