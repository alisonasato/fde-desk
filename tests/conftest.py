from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from psycopg import sql

from app import ai, db, main, rag, workflow


@pytest.fixture
def api(monkeypatch):
    """Mesmo PostgreSQL do Compose, com um tenant descartável por teste."""
    tenant = "test_" + uuid4().hex
    for module in (db, main, rag, workflow):
        monkeypatch.setattr(module, "TENANT", tenant)
    monkeypatch.setenv("AI_PROVIDER", "local")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("APP_TOKEN", raising=False)
    monkeypatch.setattr(main, "engine", ai.Engine())
    try:
        with TestClient(main.app, base_url="http://127.0.0.1") as client:
            yield client
    finally:
        with db.db() as con:
            for table in ["audit", "executions", "tickets", "events", "embeddings", "chunks"]:
                con.execute(sql.SQL("DELETE FROM {} WHERE tenant=%s").format(sql.Identifier(table)),
                            (tenant,))
