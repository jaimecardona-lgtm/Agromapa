"""Territorial service for geographic operations.

Los datos territoriales son públicos e idénticos para todos los usuarios, así que se sirven desde una
caché en memoria. La geometría (GeoJSON) se simplifica una sola vez al cargarla: la geometría original
de los 33 departamentos pesa ~17 MB y tardaba de 25 a 80 s en llegar al navegador; simplificada pesa
~0,5 MB y es más que suficiente para dibujar el mapa. Nada de esto toca la base de datos.
"""

import asyncio
import logging

from app.core.ttl_cache import TTLCache
from app.repositories.geo_repository import GeoRepository

logger = logging.getLogger(__name__)

geo_repo = GeoRepository()

# Tolerancias en grados (~0,002° ≈ 220 m). Los municipios son más pequeños: se simplifican menos.
DEPARTMENT_TOLERANCE = 0.002
MUNICIPALITY_TOLERANCE = 0.0005
COORD_PRECISION = 4  # ~11 m

TERRITORY_TTL_SECONDS = 3600
TERRITORY_STALE_SECONDS = 24 * 3600
FETCH_CONCURRENCY = 2

_cache = TTLCache(TERRITORY_TTL_SECONDS, TERRITORY_STALE_SECONDS, max_entries=64)


def clear_territorial_cache() -> None:
    _cache.clear()


def _round_coords(value):
    if value and isinstance(value[0], (int, float)):
        return [round(v, COORD_PRECISION) for v in value]
    return [_round_coords(item) for item in value]


def simplify_geojson(geometry: dict | None, tolerance: float) -> dict | None:
    """Simplifica una geometría GeoJSON conservando la topología. Si falla, devuelve la original."""
    if not geometry or not isinstance(geometry, dict):
        return geometry
    try:
        from shapely.geometry import mapping, shape

        simplified = shape(geometry).simplify(tolerance, preserve_topology=True)
        if simplified.is_empty:
            return geometry
        result = mapping(simplified)
        return {"type": result["type"], "coordinates": _round_coords(result["coordinates"])}
    except Exception as exc:
        logger.warning("No se pudo simplificar la geometría: %s", exc)
        return geometry


def _simplify_rows(rows: list[dict], tolerance: float) -> list[dict]:
    for row in rows:
        row["geojson"] = simplify_geojson(row.get("geojson"), tolerance)
    return rows


async def _load_with_geometry(units: list[dict], tolerance: float, batch_size: int) -> list[dict]:
    """Trae la geometría por lotes en paralelo y simplifica cada lote para liberar el original."""
    ids = [unit["id"] for unit in units]
    batches = [ids[i : i + batch_size] for i in range(0, len(ids), batch_size)]
    semaphore = asyncio.Semaphore(FETCH_CONCURRENCY)

    async def one(batch: list[str]) -> list[dict]:
        async with semaphore:
            rows = await geo_repo.get_units_by_ids(batch)
            return await asyncio.to_thread(_simplify_rows, rows, tolerance)

    results = await asyncio.gather(*(one(batch) for batch in batches))
    rows = [row for batch in results for row in batch]
    rows.sort(key=lambda row: row.get("name") or "")
    return rows


async def _load_departments() -> list[dict]:
    units = await geo_repo.list_units("department")
    if not units:
        return []
    return await _load_with_geometry(units, DEPARTMENT_TOLERANCE, batch_size=1)


async def _load_municipalities(department_code: str) -> list[dict]:
    units = await geo_repo.list_units("municipality", department_code=department_code)
    if not units:
        return []
    return await _load_with_geometry(units, MUNICIPALITY_TOLERANCE, batch_size=8)


async def get_departments(include_geometry: bool = True):
    """Departamentos. `include_geometry=False` devuelve solo el listado (sin geojson)."""
    if not include_geometry:
        units = await _cache.get("departments:list", lambda: geo_repo.list_units("department"))
        return [{**unit, "geojson": None} for unit in units or []]
    return await _cache.get("departments:geo", _load_departments)


async def get_municipalities_by_department(department_code: str, include_geometry: bool = True):
    """Municipios de un departamento."""
    if not include_geometry:
        units = await _cache.get(
            f"municipalities:list:{department_code}",
            lambda: geo_repo.list_units("municipality", department_code=department_code),
        )
        return [{**unit, "geojson": None} for unit in units or []]
    return await _cache.get(
        f"municipalities:geo:{department_code}", lambda: _load_municipalities(department_code)
    )


async def get_municipality_detail(department_code: str, municipality_code: str):
    """Get detailed information about a municipality."""
    municipality = await geo_repo.get_by_dane_code("municipality", municipality_code)

    if not municipality:
        return None

    # Verify it belongs to the department
    parent = await geo_repo.get_by_dane_code("department", department_code)

    if not parent or municipality.get("parent_id") != parent.get("id"):
        return None

    municipality["geojson"] = await asyncio.to_thread(
        simplify_geojson, municipality.get("geojson"), MUNICIPALITY_TOLERANCE
    )
    return municipality
