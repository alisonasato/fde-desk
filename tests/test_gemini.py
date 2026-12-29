"""Integração com a API real da aplicação e transporte HTTP simulado do Gemini."""
import json

import httpx
import pytest
from fastapi import BackgroundTasks

from app import ai, main, workflow
from app.contracts import ChatMessage

TICKET = "TCK-GEMINI"
PATH = "/v1/tickets/" + TICKET


@pytest.fixture
def google(api, monkeypatch):
    config = {"prompts": [], "requests": [], "citation": "chk_110", "status": 200}

    def vector(item):
        assert item["outputDimensionality"] == 1536
        return {"values": ai.local_vector(item["content"]["parts"][0]["text"])}

    def handler(req):
        assert req.url.host == "generativelanguage.googleapis.com"
        assert req.headers["x-goog-api-key"] == "ficticia" and not req.url.query
        request = json.loads(req.content)
        config["requests"].append(request)
        if req.url.path.endswith("gemini-embedding-2:batchEmbedContents"):
            return httpx.Response(200, json={"embeddings": list(map(vector, request["requests"]))})
        if req.url.path.endswith("gemini-embedding-2:embedContent"):
            return httpx.Response(200, json={"embedding": vector(request)})
        assert req.url.path.endswith(":generateContent")
        assert request["generationConfig"]["responseMimeType"] == "application/json"
        prompt = json.loads(request["contents"][0]["parts"][0]["text"])
        config["prompts"].append(prompt)
        if config["status"] != 200:
            return httpx.Response(config["status"], json={"message": "privado-provedor"})
        answer = {"supported": True, "draft_response": "Confira order_id. " + prompt["pergunta"],
                  "chunk_ids": [config["citation"]]}
        return httpx.Response(200, json={"candidates": [{
            "finishReason": "STOP", "content": {"parts": [{"text": json.dumps(answer)}]},
        }]})

    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "ficticia")
    engine = ai.Engine(gemini_transport=httpx.MockTransport(handler))
    monkeypatch.setattr(main, "engine", engine)
    return config


def create(api, text="Recebi ERR_4022 no pedido."):
    result = api.post("/v1/tickets", json={"ticket_id": TICKET, "message": text})
    result.raise_for_status()
    return result.json()


def append(api, mid, body, kind="customer"):
    item = {"message_id": mid, "body": body, "kind": kind}
    response = api.post(PATH+"/messages", json=item)
    response.raise_for_status()
    return response.json()


def test_history_automatic_citation_and_no_double_charge(api, google):
    assert create(api)["suggestion_state"] == "pending"
    assert create(api)["suggestion_state"] == "ready"
    assert len(google["prompts"]) == 1
    append(api, "note1", "interno-privado", "note")
    append(api, "reply1", "Vou conferir. teste@example.org", "reply")
    assert len(google["prompts"]) == 1
    question = "Qual campo eu preciso corrigir?"
    first = append(api, "followup", question)
    assert first["suggestion_state"] == "pending" and not first["suggested_reply"]
    result = append(api, "followup", question)
    assert result["suggestion_state"] == "ready" and result["context_size"] == 2
    assert result["citations"][0]["chunk_id"] == "chk_110"
    assert "order_id" in result["suggested_reply"] and len(result["messages"]) == 4
    assert len(google["prompts"]) == 2
    prompt = google["prompts"][-1]
    assert prompt["pergunta"] == question
    assert prompt["historico"] == [
        {"autor": "cliente", "texto": "Recebi ERR_4022 no pedido."},
        {"autor": "atendente", "texto": "Vou conferir. [DADO_REMOVIDO]"}]
    assert "chk_110" in [s["chunk_id"] for s in prompt["trechos"]]
    assert "ERR_4022" in google["requests"][-2]["content"]["parts"][0]["text"]
    for forbidden in ("interno-privado", "teste@example.org", "ficticia"):
        assert forbidden not in json.dumps(google["requests"])


def test_stale_generation_cannot_replace_new_reply(api, google, monkeypatch):
    create(api)
    engine = main.engine
    normal = engine.answer

    def delayed(question, sources, history):
        if question == "Pergunta lenta sobre ERR_4022":
            # A segunda mensagem chega e termina enquanto a primeira aguarda a rede.
            item = ChatMessage(message_id="msg_new", body="Pergunta recente sobre ERR_4022", kind="customer")
            pending = workflow.post_message(engine, TICKET, item, tasks=BackgroundTasks())
            workflow.generate(engine, TICKET, pending["suggestion_version"])
        return normal(question, sources, history)

    monkeypatch.setattr(engine, "answer", delayed)
    append(api, "msg_old", "Pergunta lenta sobre ERR_4022")
    data = api.get(PATH).json()
    assert data["suggestion_version"] == 3 and data["suggestion_state"] == "ready"
    assert "recente" in data["suggested_reply"] and "lenta" not in data["suggested_reply"]
    assert len(google["prompts"]) == 3


def test_quota_and_manual_retry(api, google):
    google["status"] = 429
    create(api)
    failed = api.get(PATH).json()
    assert failed["suggestion_state"] == "error" and "cota" in failed["diagnosis"]
    assert "privado-provedor" not in str(failed) and not failed["suggested_reply"]
    google["status"] = 200
    assert api.post(PATH+"/suggestion", json={}).json()["suggestion_state"] == "pending"
    data = api.get(PATH).json()
    assert len(data["messages"]) == 1 and data["suggestion_state"] == "ready"


def test_missing_key_keeps_message(api, monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setattr(main, "engine", ai.Engine())
    create(api)
    data = api.get(PATH).json()
    assert data["suggestion_state"] == "error" and "GEMINI_API_KEY" in data["diagnosis"]
    assert "ERR_4022" in data["messages"][0]["body"]


def test_history_limit_and_topic_switch(api, google):
    create(api, "Recebi ERR_9999")
    for i in range(13):
        append(api, f"msg_{i}", f"Resposta {i}", "reply")
    append(api, "final", "Agora recebi ERR_4022.")
    data = api.get(PATH).json()
    assert data["context_size"] == 12
    assert google["prompts"][-1]["historico"][0]["texto"] == "Resposta 1"
    assert "ERR_9999" not in google["requests"][-2]["content"]["parts"][0]["text"]
    assert data["citations"][0]["chunk_id"] == "chk_110"


def test_unknown_reference_and_finance_review(api, google):
    google["citation"] = "inventada"
    create(api)
    data = api.get(PATH).json()
    assert data["status"] == "abstained" and not data["citations"]
    count = len(google["requests"])
    append(api, "refund", "Podem dar desconto no contrato?")
    assert api.get(PATH).json()["status"] == "abstained"
    assert len(google["requests"]) == count
