"""Contrato HTTP do SDK oficial com transporte em memória, sem chave ou cobrança."""
import json

import httpx
import openai

from app import ai, main
from .test_case import QUESTION, send


def sdk(handler):
    return openai.OpenAI(api_key="ficticia", max_retries=0,
                         http_client=httpx.Client(transport=httpx.MockTransport(handler)))


def test_openai_transport_pgvector_and_draft(api, monkeypatch):
    calls = []

    def handler(request):
        body = json.loads(request.content)
        assert "user@example.org" not in request.content.decode()
        calls.append(request.url.path)
        if request.url.path == "/v1/embeddings":
            assert body["model"] == "text-embedding-3-small" and body["dimensions"] == 1536
            return httpx.Response(200, json={
                "object": "list", "model": body["model"],
                "usage": {"prompt_tokens": 2, "total_tokens": 2},
                "data": [{"object": "embedding", "index": i, "embedding": ai.local_vector(t)}
                         for i, t in enumerate(body["input"])],
            })
        assert request.url.path == "/v1/responses" and not body["store"]
        assert body["text"]["format"]["type"] == "json_schema"
        assert "chk_109" in body["input"] and "chk_024" not in body["input"]
        text = json.dumps({"supported": True, "draft_response": "Confira a entrega antes de reenviar.",
                           "chunk_ids": ["chk_109"]})
        return httpx.Response(200, json={
            "id": "resp_demo", "object": "response", "created_at": 123, "status": "completed",
            "model": body["model"], "output": [
                {"id": "msg_demo", "type": "message", "role": "assistant", "status": "completed",
                 "content": [{"type": "output_text", "text": text, "annotations": []}]}
            ],
        })

    api.post("/v1/index", json={}).raise_for_status()  # Vetores locais já existem.
    monkeypatch.setattr(main, "engine", ai.Engine(client=sdk(handler)))
    result = send(api, text=QUESTION + " user@example.org")
    assert result["status"] == "awaiting_approval"
    assert result["draft_response"] == "Confira a entrega antes de reenviar."
    assert calls == ["/v1/embeddings", "/v1/embeddings", "/v1/responses"]


def test_no_fallback_on_bad_key(api, monkeypatch):
    def denied(_request):
        return httpx.Response(401, json={"error": {"message": "chave-secreta-nao-expor"}})
    monkeypatch.setattr(main, "engine", ai.Engine(client=sdk(denied)))
    result = api.post("/v1/tickets", json={"message": QUESTION})
    assert result.status_code == 503 and "chave-secreta" not in result.text
    assert api.get("/v1/tickets").json() == []


def test_missing_key(api, monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "openai")
    monkeypatch.setattr(main, "engine", ai.Engine())
    assert not api.get("/health").json()["configured"]
    assert api.post("/v1/index", json={}).status_code == 503
