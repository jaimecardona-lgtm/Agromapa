"""Regresión de rendimiento/estabilidad HTTP: event loop libre, caché pública, compresión y cabeceras."""

import asyncio
import time

import pytest
from fastapi.testclient import TestClient

import app.main as main_module
from app.core.offload import offload_io
from app.core.ttl_cache import TTLCache
from app.main import app
from app.services import territorial_service as svc


@offload_io
class SlowRepo:
    async def slow(self):
        time.sleep(0.3)  # llamada síncrona, como el cliente de Supabase
        return "ok"

    async def nested(self):
        return await self.slow()


@pytest.mark.asyncio
async def test_offloaded_sync_calls_do_not_block_the_event_loop():
    ticks = []

    async def ticker():
        for _ in range(5):
            await asyncio.sleep(0.05)
            ticks.append(time.monotonic())

    started = time.monotonic()
    result, _ = await asyncio.gather(SlowRepo().slow(), ticker())
    assert result == "ok"
    # El ticker avanzó mientras la llamada síncrona corría: el loop no estuvo bloqueado 0,3 s.
    assert ticks[-1] - started < 0.3 + 0.1
    assert len(ticks) == 5


@pytest.mark.asyncio
async def test_offload_nested_calls_work():
    assert await SlowRepo().nested() == "ok"


@pytest.mark.asyncio
async def test_ttl_cache_single_flight_and_no_empty_caching():
    cache = TTLCache(ttl_seconds=60, stale_seconds=60)
    calls = 0

    async def loader():
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return [1]

    results = await asyncio.gather(*(cache.get("k", loader) for _ in range(10)))
    assert results == [[1]] * 10 and calls == 1

    empty_calls = 0

    async def empty():
        nonlocal empty_calls
        empty_calls += 1
        return []

    await cache.get("e", empty)
    await cache.get("e", empty)
    assert empty_calls == 2  # un vacío (posible fallo transitorio) no se cachea


@pytest.mark.asyncio
async def test_ttl_cache_serves_stale_while_refreshing():
    cache = TTLCache(ttl_seconds=0.01, stale_seconds=60)
    values = iter([["v1"], ["v2"]])

    async def loader():
        return next(values)

    assert await cache.get("k", loader) == ["v1"]
    await asyncio.sleep(0.05)
    assert await cache.get("k", loader) == ["v1"]  # obsoleto, refresca en segundo plano
    await asyncio.sleep(0.05)
    assert await cache.get("k", loader) == ["v2"]


def test_simplify_geojson_reduces_size_and_keeps_type():
    import math

    ring = [[math.cos(t / 500 * 6.2832) * 0.5, math.sin(t / 500 * 6.2832) * 0.5] for t in range(500)]
    ring.append(ring[0])
    geometry = {"type": "Polygon", "coordinates": [ring]}
    out = svc.simplify_geojson(geometry, 0.002)
    assert out["type"] == "Polygon"
    assert len(out["coordinates"][0]) < len(ring)
    assert svc.simplify_geojson(None, 0.002) is None
    assert svc.simplify_geojson({"type": "Bogus"}, 0.002) == {"type": "Bogus"}


@pytest.fixture
def territory_client(monkeypatch):
    svc.clear_territorial_cache()
    calls = {"list": 0, "ids": 0}
    units = [
        {"id": "d1", "level": "department", "dane_code": "76", "name": "Valle", "parent_id": None,
         "parent_name": None, "centroid_geojson": None},
    ]
    square = {"type": "Polygon", "coordinates": [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]}

    async def list_units(level, parent_id=None, department_code=None):
        calls["list"] += 1
        return [dict(u) for u in units]

    async def get_units_by_ids(ids):
        calls["ids"] += 1
        return [{**units[0], "geojson": square}]

    monkeypatch.setattr(svc.geo_repo, "list_units", list_units)
    monkeypatch.setattr(svc.geo_repo, "get_units_by_ids", get_units_by_ids)
    yield TestClient(app), calls
    svc.clear_territorial_cache()


def test_departments_without_geometry_and_with_cache_header(territory_client):
    client, _ = territory_client
    response = client.get("/api/territories/departments?geometry=false")
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1 and body["data"][0]["geojson"] is None
    assert response.headers["cache-control"] == "public, max-age=300"


def test_departments_with_geometry_are_cached_between_requests(territory_client):
    client, calls = territory_client
    for _ in range(3):
        response = client.get("/api/territories/departments")
        assert response.status_code == 200
        assert response.json()["data"][0]["geojson"]["type"] == "Polygon"
    assert calls["ids"] == 1  # una sola carga de geometría para tres visitas


def test_territory_failure_is_a_clear_503_not_a_hang(monkeypatch):
    svc.clear_territorial_cache()

    async def boom(*args, **kwargs):
        raise RuntimeError("supabase down")

    monkeypatch.setattr(svc.geo_repo, "list_units", boom)
    response = TestClient(app).get("/api/territories/departments")
    assert response.status_code == 503
    assert "cache-control" not in response.headers or "public" not in response.headers["cache-control"]


def test_gzip_applies_to_large_json(territory_client, monkeypatch):
    client, _ = territory_client
    big = [{"id": str(i), "name": "x" * 50} for i in range(200)]

    async def many(include_geometry=True):
        return big

    monkeypatch.setattr("app.routers.territories.get_departments", many)
    response = client.get("/api/territories/departments", headers={"Accept-Encoding": "gzip"})
    assert response.headers.get("content-encoding") == "gzip"


def test_static_cache_headers(tmp_path, monkeypatch):
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<html></html>")
    (static / "assets" / "main-abc123.js").write_text("console.log(1)")
    (static / "logo.png").write_bytes(b"\x89PNG")
    monkeypatch.setattr(main_module, "static_dir", static)

    from fastapi import FastAPI

    # El mount de /assets se hace al importar; aquí se prueba la clase y las rutas SPA.
    mini = FastAPI()
    mini.mount("/assets", main_module.ImmutableStaticFiles(directory=static / "assets"))
    mini.add_api_route("/{full_path:path}", main_module.serve_spa, methods=["GET", "HEAD"])
    client = TestClient(mini)

    asset = client.get("/assets/main-abc123.js")
    assert asset.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert client.get("/").headers["cache-control"] == "no-cache"
    assert client.get("/logo.png").headers["cache-control"] == "public, max-age=3600"
    assert client.get("/assets/nope.js").status_code == 404
    assert client.head("/logo.png").status_code == 200  # sondas HEAD (proxies/ngrok) no reciben 405


@pytest.mark.asyncio
async def test_eva_is_cached_but_misses_are_not(monkeypatch):
    from app.services import agriculture_service as ag

    ag.clear_agriculture_cache()
    calls = {"muni": 0}

    async def muni(level, code):
        calls["muni"] += 1
        return {"id": "m1", "name": "Jamundí", "parent_name": "Valle del Cauca"} if code == "76364" else None

    async def stats(municipality_id, year):
        return [{"crop_name": "Maíz", "area_planted_ha": 10, "area_harvested_ha": 9, "production_tons": 20, "yield_t_ha": 2.2}]

    monkeypatch.setattr(ag.geo_repo, "get_by_dane_code", muni)
    monkeypatch.setattr(ag.ag_repo, "get_by_municipality_and_year", stats)
    first = await ag.get_municipality_agriculture("76364", 2024)
    second = await ag.get_municipality_agriculture("76364", 2024)
    assert first == second and first is not None
    assert calls["muni"] == 1

    assert await ag.get_municipality_agriculture("00000", 2024) is None
    assert await ag.get_municipality_agriculture("00000", 2024) is None
    assert calls["muni"] == 3  # los "no encontrado" no se cachean
    ag.clear_agriculture_cache()
