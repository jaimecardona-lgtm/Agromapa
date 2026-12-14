"""Territories API routes."""

import json
import logging

from fastapi import APIRouter, HTTPException, Response

from app.services.territorial_service import (
    get_departments,
    get_municipalities_by_department,
    get_municipality_detail,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/territories", tags=["territories"])

# Datos territoriales públicos: el navegador puede reutilizarlos unos minutos.
PUBLIC_CACHE_CONTROL = "public, max-age=300"


def _public_cache(response: Response) -> None:
    response.headers["Cache-Control"] = PUBLIC_CACHE_CONTROL


# JSON ya serializado por lista cacheada: evita re-codificar cientos de KB de GeoJSON en cada visita.
# Se reutiliza solo mientras sea el MISMO objeto que entrega la caché territorial (mismo dato).
_encoded: dict[str, tuple[list, bytes]] = {}
_MAX_ENCODED = 64


def _json_response(key: str, data: list) -> Response:
    hit = _encoded.get(key)
    if hit is None or hit[0] is not data:
        if len(_encoded) >= _MAX_ENCODED:
            _encoded.pop(next(iter(_encoded)))
        body = json.dumps({"count": len(data), "data": data}, ensure_ascii=False, default=str).encode("utf-8")
        _encoded[key] = (data, body)
    return Response(
        content=_encoded[key][1],
        media_type="application/json",
        headers={"Cache-Control": PUBLIC_CACHE_CONTROL},
    )


@router.get("/departments")
async def list_departments(response: Response, geometry: bool = True):
    """Departamentos. `geometry=false` omite el GeoJSON (listados y filtros)."""

    try:
        departments = await get_departments(include_geometry=geometry)
    except Exception as exc:
        logger.error("Departamentos no disponibles: %s", str(exc)[:200])
        raise HTTPException(status_code=503, detail="Datos territoriales no disponibles. Intenta de nuevo.")

    if not departments:
        return {
            "message": "No departments found. Run: python -m app.jobs.sync_upra_geo",
            "data": [],
        }

    return _json_response(f"departments:{geometry}", departments)


@router.get("/departments/{department_code}/municipalities")
async def list_municipalities(department_code: str, response: Response, geometry: bool = True):
    """Municipios de un departamento. `geometry=false` omite el GeoJSON."""

    try:
        municipalities = await get_municipalities_by_department(department_code, include_geometry=geometry)
    except Exception as exc:
        logger.error("Municipios no disponibles: %s", str(exc)[:200])
        raise HTTPException(status_code=503, detail="Datos territoriales no disponibles. Intenta de nuevo.")

    if not municipalities:
        return {
            "message": f"No municipalities found for department {department_code}",
            "data": [],
        }

    return _json_response(f"municipalities:{department_code}:{geometry}", municipalities)


@router.get("/departments/{department_code}/municipalities/{municipality_code}")
async def get_municipality(department_code: str, municipality_code: str):
    """Get detailed information about a municipality."""

    municipality = await get_municipality_detail(department_code, municipality_code)

    if not municipality:
        raise HTTPException(status_code=404, detail="Municipality not found")

    return {
        "data": municipality,
    }
