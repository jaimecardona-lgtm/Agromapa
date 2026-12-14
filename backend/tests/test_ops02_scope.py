"""Regresión del alcance OPS02 (entregables 1 y 2). Sin red ni Supabase: todo es doble de prueba."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import app.main as main_module
from app.core import scope
from app.main import app
from app.repositories.game_scores_repository import GameScoresRepository
from app.repositories.identity_repository import IdentityRepository

client = TestClient(app)


# ---------- constantes de alcance ----------


def test_scope_is_a_code_constant_with_only_cosechas_enabled():
    assert scope.APP_SCOPE == "ops02"
    assert scope.ENABLED_GAMES == ("cosechas",)
    assert not any([scope.FEATURE_AGENT, scope.FEATURE_MESSAGING, scope.FEATURE_IMAGE_GENERATION, scope.FEATURE_GENERAL_RANKING])
    assert scope.is_game_enabled("cosechas")
    assert not scope.is_game_enabled("eco-puzzle")


def test_scope_cannot_be_enabled_through_environment(monkeypatch):
    monkeypatch.setenv("APP_SCOPE", "full")
    monkeypatch.setenv("FEATURE_AGENT", "true")
    from app.core.config import Settings

    assert not hasattr(Settings(), "FEATURE_AGENT")
    assert scope.ENABLED_GAMES == ("cosechas",)


# ---------- endpoints reservados ----------


@pytest.mark.parametrize(
    "method,path",
    [
        ("post", "/api/agent/chat"),
        ("get", "/api/conversations"),
        ("post", "/api/conversations"),
        ("get", f"/api/conversations/{uuid4()}/messages"),
        ("post", f"/api/operational/farm-crops/{uuid4()}/illustration"),
        ("get", "/api/inexistente"),
    ],
)
def test_reserved_and_unknown_api_routes_are_json_404_for_any_method(method, path):
    response = getattr(client, method)(path)
    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")


def _mounted_paths() -> set[str]:
    # app.openapi() enumera las rutas reales de los routers incluidos, con docs abiertas o cerradas.
    return set(app.openapi()["paths"])


def test_reserved_routers_are_not_mounted():
    mounted = _mounted_paths()
    assert not any(path.startswith("/api/agent") or path.startswith("/api/conversations") for path in mounted)
    assert not any(path.endswith("/illustration") for path in mounted)


def test_openapi_and_docs_are_closed_when_not_debug(monkeypatch):
    from fastapi import FastAPI

    # La app de producción se construye con APP_DEBUG=false: sin /docs ni /openapi.json.
    production = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    assert TestClient(production).get("/openapi.json").status_code == 404
    assert main_module.settings.APP_DEBUG == (app.docs_url == "/docs")


def test_health_and_public_endpoints_remain_mounted():
    mounted = _mounted_paths()
    for expected in (
        "/api/health",
        "/api/games/scores",
        "/api/rankings",
        "/api/marketplace/producers/{producer_id}",
        "/api/territories/departments",
        "/api/me/game-scores/link",
    ):
        assert expected in mounted, expected


# ---------- juegos reservados ----------


def test_leaderboards_and_rankings_of_reserved_games_are_404():
    for slug in ("eco-puzzle", "cazadores-residuos"):
        assert client.get(f"/api/games/leaderboard/{slug}").status_code == 404
        assert client.get(f"/api/games/leaderboard/{slug}/registered").status_code == 404
        assert client.get(f"/api/rankings?game={slug}").status_code == 404
    assert client.get("/api/rankings?game=general").status_code == 404


# ---------- repositorios: filtro en la base ----------


class RecordingQuery:
    def __init__(self, log):
        self.log = log
        self.rows = []

    def __getattr__(self, name):
        def call(*args, **kwargs):
            self.log.append((name, args))
            return self

        return call

    @property
    def not_(self):
        return self

    def execute(self):
        return SimpleNamespace(data=self.rows)


class RecordingClient:
    def __init__(self):
        self.log = []

    def table(self, _name):
        return RecordingQuery(self.log)


@pytest.mark.parametrize(
    "call",
    [
        lambda repo: repo.get_player_scores(uuid4(), 20),
        lambda repo: repo.get_player_best_candidates(uuid4()),
    ],
)
async def test_game_score_reads_filter_enabled_games_in_the_database(monkeypatch, call):
    fake = RecordingClient()
    monkeypatch.setattr(GameScoresRepository, "_client", lambda self: fake)
    await call(GameScoresRepository())
    assert ("in_", ("game_slug", ["cosechas"])) in fake.log


async def test_guest_link_only_claims_enabled_games_and_never_touches_reserved_rows(monkeypatch):
    fake = RecordingClient()
    monkeypatch.setattr(IdentityRepository, "_client", lambda self: fake)
    await IdentityRepository().claim_guest_scores(uuid4(), uuid4())
    names = [name for name, _ in fake.log]
    assert "update" in names and ("in_", ("game_slug", ["cosechas"])) in fake.log
    assert ("is_", ("user_id", "null")) in fake.log  # nunca reasigna partidas ya vinculadas


async def test_user_score_history_is_filtered_to_enabled_games(monkeypatch):
    fake = RecordingClient()
    monkeypatch.setattr(IdentityRepository, "_client", lambda self: fake)
    await IdentityRepository().list_user_game_scores(uuid4(), 20)
    assert ("in_", ("game_slug", ["cosechas"])) in fake.log


# ---------- SPA estático: fallback seguro y path traversal ----------


@pytest.fixture
def static_site(tmp_path, monkeypatch):
    root = tmp_path / "static"
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text("<html>spa</html>", encoding="utf-8")
    (root / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("TOP-SECRET", encoding="utf-8")
    monkeypatch.setattr(main_module, "static_dir", root)
    return root


def test_spa_routes_fall_back_to_index(static_site):
    for path in ("/", "/cuenta", "/mercado/oferta/123", "/juegos/ranking", "/mensajes"):
        response = client.get(path)
        assert response.status_code == 200 and "spa" in response.text


def test_existing_static_file_is_served(static_site):
    (static_site / "favicon.svg").write_text("<svg/>", encoding="utf-8")
    assert client.get("/favicon.svg").status_code == 200


@pytest.mark.parametrize("path", ["/..%2fsecret.txt", "/%2e%2e/secret.txt", "/..%5csecret.txt", "/assets/..%2f..%2fsecret.txt", "/....//secret.txt"])
def test_path_traversal_never_leaks_files_outside_static(static_site, path):
    response = client.get(path)
    assert "TOP-SECRET" not in response.text


def test_missing_asset_with_extension_is_404_not_html(static_site):
    response = client.get("/nope.js")
    assert response.status_code == 404


# --- Vinculación de invitados: compatibilidad OPS02 -> producto completo -------------------


class InMemoryDb:
    """Mini-Supabase en memoria: soporta select/insert/update con eq/in_/is_/limit."""

    def __init__(self):
        self.tables = {"game_scores": [], "guest_score_claims": []}

    def table(self, name):
        return _Query(self.tables, name)


class _Query:
    def __init__(self, tables, name):
        self.rows = tables[name]
        self.op = "select"
        self.payload = None
        self.filters = []
        self.max = None

    def select(self, *_a, **_k):
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def eq(self, col, val):
        self.filters.append(lambda r: r.get(col) == val)
        return self

    def in_(self, col, vals):
        self.filters.append(lambda r: r.get(col) in vals)
        return self

    def is_(self, col, _null):
        self.filters.append(lambda r: r.get(col) is None)
        return self

    def limit(self, n):
        self.max = n
        return self

    def execute(self):
        if self.op == "insert":
            if "player_id" in self.payload and any(
                r.get("player_id") == self.payload["player_id"] for r in self.rows
            ) and "game_slug" not in self.payload:
                raise RuntimeError("duplicate key")
            self.rows.append(dict(self.payload))
            return SimpleNamespace(data=[self.payload])
        matched = [r for r in self.rows if all(f(r) for f in self.filters)]
        if self.op == "update":
            for r in matched:
                r.update(self.payload)
        return SimpleNamespace(data=matched[: self.max] if self.max else matched)


@pytest.mark.asyncio
async def test_guest_link_ops02_then_full_product_links_reserved_games_without_conflict(monkeypatch):
    """OPS02 vincula solo Cosechas; el producto completo, con la misma cuenta, vincula el resto."""
    from app.repositories import identity_repository as repo_module
    from app.services import identity_service

    db = InMemoryDb()
    player, user = uuid4(), uuid4()
    for slug in ("cosechas", "eco-puzzle", "cazadores-residuos"):
        db.tables["game_scores"].append(
            {"player_id": str(player), "game_slug": slug, "user_id": None}
        )

    repo = repo_module.identity_repository
    monkeypatch.setattr(repo, "_client", lambda: db)
    auth_user = SimpleNamespace(id=user)

    # 1) OPS02
    assert await identity_service.link_guest_scores(auth_user, player) == 1
    by_slug = {r["game_slug"]: r["user_id"] for r in db.tables["game_scores"]}
    assert by_slug["cosechas"] == str(user)
    assert by_slug["eco-puzzle"] is None and by_slug["cazadores-residuos"] is None
    assert len(db.tables["guest_score_claims"]) == 1

    # 2) Repetir en OPS02 es idempotente
    assert await identity_service.link_guest_scores(auth_user, player) == 0

    # 3) Producto completo (sin filtro de juegos), misma cuenta: sin conflicto en guest_score_claims
    monkeypatch.setattr(repo_module, "ENABLED_GAMES", ("cosechas", "eco-puzzle", "cazadores-residuos"))
    assert await identity_service.link_guest_scores(auth_user, player) == 2
    assert all(r["user_id"] == str(user) for r in db.tables["game_scores"])
    assert len(db.tables["guest_score_claims"]) == 1  # misma fila, sin duplicados


@pytest.mark.asyncio
async def test_guest_link_other_account_still_conflicts(monkeypatch):
    from app.repositories import identity_repository as repo_module
    from app.services import identity_service
    from app.services.identity_service import IdentityConflictError

    db = InMemoryDb()
    player = uuid4()
    monkeypatch.setattr(repo_module.identity_repository, "_client", lambda: db)
    await identity_service.link_guest_scores(SimpleNamespace(id=uuid4()), player)
    with pytest.raises(IdentityConflictError):
        await identity_service.link_guest_scores(SimpleNamespace(id=uuid4()), player)
