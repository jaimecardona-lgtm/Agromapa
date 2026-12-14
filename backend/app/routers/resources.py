"""Biblioteca educativa: ruta pública (solo contenido publicado) y administración (solo content_admins)."""

import logging
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.auth import AuthUser, require_user
from app.schemas.resources import (
    AdminMe,
    ResourceAdmin,
    ResourceAdminList,
    ResourceCreate,
    ResourceFileLink,
    ResourceListResponse,
    ResourcePublic,
    ResourceUpdate,
    UploadCompleteRequest,
    UploadUrlRequest,
    UploadUrlResponse,
)
from app.services import resource_validation as rv
from app.services import resources_service as svc
from app.services.resource_storage import StorageError

logger = logging.getLogger(__name__)

public_router = APIRouter(prefix="/resources", tags=["resources"])
admin_router = APIRouter(prefix="/admin/resources", tags=["resources-admin"])
admin_me_router = APIRouter(prefix="/admin", tags=["resources-admin"])

def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Recurso no encontrado")


def _unavailable(exc: Exception) -> HTTPException:
    logger.error("Biblioteca no disponible: %s", str(exc)[:200])
    return HTTPException(status_code=503, detail="La biblioteca no está disponible en este momento.")


# ------------------------------------------------------------------ público


@public_router.get("", response_model=ResourceListResponse)
async def list_resources(
    q: str = Query("", max_length=100),
    category: str = Query("", max_length=30),
    tag: str = Query("", max_length=40),
    year: Optional[int] = Query(None, ge=1900, le=2100),
    page: int = Query(1, ge=1, le=1000),
    page_size: int = Query(12, ge=1, le=svc.MAX_PAGE_SIZE),
):
    if category and category not in rv.CATEGORIES:
        raise HTTPException(status_code=422, detail="Categoría no válida")
    try:
        return await svc.list_public(q, category, tag, year, page, page_size)
    except Exception as exc:
        raise _unavailable(exc)


@public_router.get("/{slug}", response_model=ResourcePublic)
async def read_resource(slug: str):
    try:
        return await svc.get_public(slug)
    except svc.ResourceNotFound:
        raise _not_found()
    except Exception as exc:
        raise _unavailable(exc)


@public_router.get("/{slug}/file", response_model=ResourceFileLink)
async def read_resource_file(slug: str, download: bool = False):
    """URL firmada de corta duración (reproducción o descarga). Solo contenido publicado."""
    try:
        return await svc.get_file_link(slug, download)
    except svc.ResourceNotFound:
        raise _not_found()
    except Exception as exc:
        raise _unavailable(exc)


# ------------------------------------------------------------------ administración


@admin_me_router.get("/me", response_model=AdminMe)
async def admin_me(user: AuthUser = Depends(require_user)):
    """¿Esta cuenta administra contenido? Solo informa; no concede nada."""
    try:
        return AdminMe(is_content_admin=await svc.resources_repo.is_content_admin(user.id))
    except Exception:
        return AdminMe(is_content_admin=False)


def _handle(exc: Exception) -> HTTPException:
    if isinstance(exc, svc.ResourceNotFound):
        return _not_found()
    if isinstance(exc, rv.ResourceValidationError):
        return HTTPException(status_code=422, detail=str(exc))
    if isinstance(exc, svc.ResourceConflict):
        return HTTPException(status_code=409, detail=str(exc))
    if isinstance(exc, StorageError):
        return HTTPException(status_code=502, detail=str(exc))
    return _unavailable(exc)


@admin_router.get("", response_model=ResourceAdminList)
async def admin_list(
    status: str = Query("", max_length=20),
    category: str = Query("", max_length=30),
    q: str = Query("", max_length=100),
    page: int = Query(1, ge=1, le=1000),
    page_size: int = Query(20, ge=1, le=100),
    _: AuthUser = Depends(svc.require_content_admin),
):
    try:
        return await svc.list_admin(status, category, q, page, page_size)
    except Exception as exc:
        raise _handle(exc)


@admin_router.post("", response_model=ResourceAdmin, status_code=201)
async def admin_create(payload: ResourceCreate, user: AuthUser = Depends(svc.require_content_admin)):
    try:
        return await svc.create_resource(payload, user)
    except Exception as exc:
        raise _handle(exc)


@admin_router.get("/{resource_id}", response_model=ResourceAdmin)
async def admin_read(resource_id: UUID, _: AuthUser = Depends(svc.require_content_admin)):
    try:
        return await svc.get_admin(resource_id)
    except Exception as exc:
        raise _handle(exc)


@admin_router.patch("/{resource_id}", response_model=ResourceAdmin)
async def admin_update(resource_id: UUID, payload: ResourceUpdate, user: AuthUser = Depends(svc.require_content_admin)):
    try:
        return await svc.update_resource(resource_id, payload, user)
    except Exception as exc:
        raise _handle(exc)


@admin_router.post("/{resource_id}/publish", response_model=ResourceAdmin)
async def admin_publish(resource_id: UUID, user: AuthUser = Depends(svc.require_content_admin)):
    try:
        return await svc.set_status(resource_id, "published", user)
    except Exception as exc:
        raise _handle(exc)


@admin_router.post("/{resource_id}/unpublish", response_model=ResourceAdmin)
async def admin_unpublish(resource_id: UUID, user: AuthUser = Depends(svc.require_content_admin)):
    try:
        return await svc.set_status(resource_id, "draft", user)
    except Exception as exc:
        raise _handle(exc)


@admin_router.post("/{resource_id}/archive", response_model=ResourceAdmin)
async def admin_archive(resource_id: UUID, user: AuthUser = Depends(svc.require_content_admin)):
    try:
        return await svc.set_status(resource_id, "archived", user)
    except Exception as exc:
        raise _handle(exc)


@admin_router.post("/{resource_id}/upload-url", response_model=UploadUrlResponse)
async def admin_upload_url(resource_id: UUID, payload: UploadUrlRequest, user: AuthUser = Depends(svc.require_content_admin)):
    try:
        return await svc.request_upload(resource_id, payload, user)
    except Exception as exc:
        raise _handle(exc)


@admin_router.post("/{resource_id}/upload-complete", response_model=ResourceAdmin)
async def admin_upload_complete(
    resource_id: UUID, payload: UploadCompleteRequest, user: AuthUser = Depends(svc.require_content_admin)
):
    try:
        return await svc.complete_upload(resource_id, payload, user)
    except Exception as exc:
        raise _handle(exc)
