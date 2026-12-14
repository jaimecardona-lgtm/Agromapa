import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.auth import close_auth_client
from app.core.config import settings
from app.routers import (
    agriculture,
    farms,
    game_scores,
    health,
    identity,
    marketplace,
    operational,
    rankings,
    resources,
    territories,
)
from app.services.supabase_service import supabase_service
from app.services.territorial_service import get_departments

logger = logging.getLogger(__name__)

async def _warm_territorial_cache() -> None:
    if not supabase_service.is_configured():
        return
    try:
        await get_departments(include_geometry=False)
        await get_departments(include_geometry=True)
        logger.info("Caché territorial precargada")
    except Exception as exc:  # no impide arrancar; la primera petición lo reintenta
        logger.warning("Precarga territorial fallida: %s", str(exc)[:200])


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Precarga en segundo plano la geometría de departamentos: la primera visita no espera a Supabase.
    warmup = asyncio.create_task(_warm_territorial_cache())
    yield
    warmup.cancel()
    await close_auth_client()


app = FastAPI(
    lifespan=lifespan,
    title=settings.APP_NAME,
    description="Plataforma de biodiversidad, territorio y bioeconomía con mapeo digital e inteligencia artificial",
    version="0.2.0",
    debug=settings.APP_DEBUG,
    # Producción: sin documentación interactiva ni esquema OpenAPI públicos.
    docs_url="/docs" if settings.APP_DEBUG else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.APP_DEBUG else None,
)

# Compresión: el JSON y el JS/CSS viajan por ngrok; gzip reduce 5-10 veces los bytes de texto.
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5)

# CORS: orígenes explícitos y solo los métodos/encabezados que usa la API.
# La sesión viaja en `Authorization: Bearer`, no en cookies: allow_credentials=False.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.get_cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

# Routers - Real data only
api_v1_prefix = settings.API_V1_PREFIX
app.include_router(health.router, prefix=api_v1_prefix, tags=["health"])
app.include_router(territories.router, prefix=api_v1_prefix)
app.include_router(resources.public_router, prefix=api_v1_prefix)
app.include_router(resources.admin_router, prefix=api_v1_prefix)
app.include_router(resources.admin_me_router, prefix=api_v1_prefix)
app.include_router(agriculture.router, prefix=api_v1_prefix)
app.include_router(farms.router, prefix=api_v1_prefix)
app.include_router(operational.router, prefix=api_v1_prefix)
app.include_router(marketplace.router, prefix=api_v1_prefix)
app.include_router(rankings.router, prefix=api_v1_prefix)
app.include_router(game_scores.router, prefix=api_v1_prefix)
app.include_router(identity.router, prefix=api_v1_prefix)

logger.info(f"Starting {settings.APP_NAME} in {settings.APP_ENV} mode")


@app.get("/api/info")
async def api_info():
    """API information and documentation."""
    return {
        "message": "Raíces Conectadas API",
        "version": "0.2.0",
        "docs": "/docs" if settings.APP_DEBUG else None,
        "health": "/api/health",
        "endpoints": {
            "territories": "/api/territories/departments",
            "agriculture": "/api/agriculture/municipalities/{code}",
            "farms": "/api/farms/municipalities/{code}",
        },
    }


# OPS02: agente IA y mensajería (routers `agent` y `conversations`) NO se montan. Cualquier ruta
# /api/* sin handler, con cualquier método, responde 404 JSON (no 405 ni el index.html del SPA).
@app.api_route(
    "/api/{reserved_path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    include_in_schema=False,
)
async def api_not_found(reserved_path: str):
    raise HTTPException(status_code=404, detail="Not Found")


# Archivos con hash (/assets/*) son inmutables; el resto (logo, favicon) se revalida cada hora.
ASSETS_CACHE_CONTROL = "public, max-age=31536000, immutable"
STATIC_CACHE_CONTROL = "public, max-age=3600"


class ImmutableStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = ASSETS_CACHE_CONTROL
        return response


# Serve React frontend from static directory
static_dir = Path(__file__).resolve().parents[1] / "static"

if static_dir.exists():
    logger.info(f"Serving static files from {static_dir}")

    assets_dir = static_dir / "assets"

    if assets_dir.exists():
        app.mount(
            "/assets",
            ImmutableStaticFiles(directory=assets_dir),
            name="assets",
        )


@app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
async def serve_spa(full_path: str):
    """Sirve el SPA: archivo estático existente dentro de static/ o fallback a index.html."""

    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(
            status_code=404,
            detail="Not Found",
        )

    if static_dir.exists():
        if full_path:
            # Protección contra path traversal: el destino resuelto debe seguir dentro de static/.
            static_root = static_dir.resolve()
            try:
                file_path = (static_root / full_path).resolve()
            except (OSError, ValueError):
                raise HTTPException(status_code=404, detail="Not Found")

            if file_path.is_relative_to(static_root) and file_path.is_file():
                return FileResponse(file_path, headers={"Cache-Control": STATIC_CACHE_CONTROL})

            # Un recurso con extensión que no existe es 404 real, no el SPA (evita servir HTML como .js).
            if Path(full_path).suffix and file_path.is_relative_to(static_root):
                raise HTTPException(status_code=404, detail="Not Found")

        index_path = static_dir / "index.html"

        if index_path.exists():
            # index.html referencia los bundles con hash: nunca debe quedar en caché.
            return FileResponse(index_path, headers={"Cache-Control": "no-cache"})

    raise HTTPException(
        status_code=404,
        detail="Not Found",
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=10000,
        reload=settings.APP_DEBUG,
    )
