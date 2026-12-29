from app import main


def test_session(api, monkeypatch):
    def headers(value):
        return {"X-App-Token": value}

    def login(value):
        return api.post("/v1/session", json={}, headers=headers(value))

    assert login("").status_code == 401
    monkeypatch.setenv("APP_TOKEN", "desk-test")
    assert login("wrong").status_code == 401
    token = login("desk-test").json()["session"]
    assert token != "desk-test"
    assert login(token).status_code == 401
    assert api.get("/v1/conversations", headers=headers(token)).status_code == 200
    assert api.post("/v1/session/logout", json={}, headers=headers(token)).is_success
    assert api.get("/v1/conversations", headers=headers(token)).status_code == 401
    monkeypatch.setattr(main, "SESSION_SECONDS", 0)
    expired = login("desk-test").json()["session"]
    assert api.get("/v1/conversations", headers=headers(expired)).status_code == 401


def test_incidents_embedded(api):
    page = api.get("/incidentes")
    assert page.status_code == 200
    assert page.headers["X-Frame-Options"] == "SAMEORIGIN"
    assert "const local=true" in page.text
    assert "window.triagem" in page.text
    assert 'src="/incidentes"' in api.get("/").text
