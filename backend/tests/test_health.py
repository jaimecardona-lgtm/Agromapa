import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client():
    return TestClient(app)


def test_health_check(client):
    response = client.get("/api/health")
    assert response.status_code == 200

    data = response.json()
    assert "status" in data
    assert "service" in data
    assert "environment" in data
    assert "version" in data
    assert "database" in data


def test_health_status_ok(client):
    response = client.get("/api/health")
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "agromapa-api"


def test_health_database_not_configured(client, monkeypatch):
    from app.routers import health as health_router

    monkeypatch.setattr(health_router.supabase_service, "is_configured", lambda: False)
    data = client.get("/api/health").json()
    assert data["status"] == "ok"
    assert data["database"]["status"] == "not_configured"


def test_health_database_connected(client, monkeypatch):
    from app.routers import health as health_router

    async def connected():
        return True

    monkeypatch.setattr(health_router.supabase_service, "is_configured", lambda: True)
    monkeypatch.setattr(health_router.supabase_service, "check_connection", connected)
    data = client.get("/api/health").json()
    assert data["status"] == "ok"
    assert data["database"]["status"] == "connected"


def test_health_database_disconnected_keeps_app_available(client, monkeypatch):
    """La app sigue disponible (200, status ok) aunque Supabase no responda."""
    from app.routers import health as health_router

    async def disconnected():
        return False

    monkeypatch.setattr(health_router.supabase_service, "is_configured", lambda: True)
    monkeypatch.setattr(health_router.supabase_service, "check_connection", disconnected)
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["database"]["status"] == "disconnected"
