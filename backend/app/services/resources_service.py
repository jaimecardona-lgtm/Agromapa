"""Biblioteca educativa: consulta pública (solo published) y administración (solo content_admins)."""

import logging
from typing import Optional
from uuid import UUID

from fastapi import Depends, HTTPException

from app.core.auth import AuthUser, require_user
from app.core.config import settings
from app.repositories.resources_repository import ResourcesRepository
from app.schemas.resources import (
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
from app.services.resource_storage import StorageError, resource_storage

logger = logging.getLogger(__name__)

resources_repo = ResourcesRepository()
storage = resource_storage

MAX_PAGE_SIZE = 48
THUMB_URL_SECONDS = 3600


class ResourceNotFound(Exception):
    pass


class ResourceConflict(Exception):
    pass


# ------------------------------------------------------------------ autorización


async def require_content_admin(user: AuthUser = Depends(require_user)) -> AuthUser:
    """Exige sesión válida Y pertenecer a content_admins. Independiente de producer/buyer.

    Se verifica aquí, en FastAPI, en cada petición: usar service_role no concede nada por sí mismo.
    """
    if not await resources_repo.is_content_admin(user.id):
        raise HTTPException(status_code=403, detail="No tienes permisos para administrar contenido.")
    return user


# ------------------------------------------------------------------ presentación


def _file_kind(row: dict) -> Optional[str]:
    mime = row.get("mime_type") or ""
    if mime.startswith("video/"):
        return "video"
    if mime == "application/pdf":
        return "pdf"
    if mime == "text/csv":
        return "csv"
    if "spreadsheetml" in mime:
        return "xlsx"
    if "wordprocessingml" in mime:
        return "docx"
    return None


def _public_fields(row: dict, thumbnails: dict[str, str]) -> dict:
    return {
        "slug": row["slug"],
        "title": row["title"],
        "description": row.get("description") or "",
        "category": row["category"],
        "tags": row.get("tags") or [],
        "authors": row.get("authors") or [],
        "publication_year": row.get("publication_year"),
        "venue": row.get("venue"),
        "doi": row.get("doi"),
        "doi_url": rv.doi_url(row.get("doi")),
        "external_url": row.get("external_url"),
        "thumbnail_url": thumbnails.get(row.get("thumbnail_path") or ""),
        "has_file": bool(row.get("storage_path")),
        "file_kind": _file_kind(row) if row.get("storage_path") else None,
        "mime_type": row.get("mime_type") if row.get("storage_path") else None,
        "file_size_bytes": row.get("file_size_bytes") if row.get("storage_path") else None,
        "published_at": row.get("published_at"),
    }


async def _thumbnail_urls(rows: list[dict]) -> dict[str, str]:
    paths = [r["thumbnail_path"] for r in rows if r.get("thumbnail_path")]
    try:
        return await storage.signed_urls(paths, THUMB_URL_SECONDS)
    except Exception as exc:  # una miniatura caída no debe romper el catálogo
        logger.warning("No se pudieron firmar miniaturas: %s", str(exc)[:200])
        return {}


def publish_readiness(row: dict) -> list[str]:
    """Motivos por los que el recurso aún no puede publicarse (lista vacía = listo)."""
    problems: list[str] = []
    category = row["category"]
    has_file = bool(row.get("storage_path"))
    has_link = bool(row.get("external_url"))
    has_doi = bool(row.get("doi"))
    if category == "template" and not has_file:
        problems.append("Una plantilla requiere subir el archivo (xlsx, docx o csv).")
    elif category == "scientific_article" and not (has_doi or has_link or has_file):
        problems.append("Un artículo científico requiere DOI, enlace autorizado o PDF autorizado.")
    elif category in ("video", "document", "guide") and not (has_file or has_link):
        problems.append("Sube el archivo o registra un enlace externo autorizado.")
    if len(row.get("description") or "") < 10:
        problems.append("Agrega una descripción de al menos 10 caracteres.")
    return problems


# ------------------------------------------------------------------ consulta pública


def _matches(row: dict, tokens: list[str]) -> bool:
    haystack = rv.fold(row.get("search_text") or "")
    return all(token in haystack for token in tokens)


async def list_public(
    q: str = "", category: str = "", tag: str = "", year: Optional[int] = None, page: int = 1, page_size: int = 12
) -> ResourceListResponse:
    page = max(page, 1)
    page_size = min(max(page_size, 1), MAX_PAGE_SIZE)
    rows = await resources_repo.list_rows(status="published")  # defensa: el filtro de estado va en la consulta

    tokens = [rv.fold(t) for t in rv.sanitize_query(q).split() if t]
    tag_key = rv.fold(tag.strip()) if tag else ""
    base = [
        r
        for r in rows
        if r.get("status") == "published"
        and (not tokens or _matches(r, tokens))
        and (not tag_key or tag_key in [rv.fold(t) for t in (r.get("tags") or [])])
        and (year is None or r.get("publication_year") == year)
    ]
    counts = {c: 0 for c in rv.CATEGORIES}
    for r in base:
        counts[r["category"]] = counts.get(r["category"], 0) + 1
    selected = [r for r in base if not category or r["category"] == category]

    tag_counts: dict[str, int] = {}
    for r in base:
        for t in r.get("tags") or []:
            tag_counts[t] = tag_counts.get(t, 0) + 1
    top_tags = [{"tag": t, "count": n} for t, n in sorted(tag_counts.items(), key=lambda x: (-x[1], x[0]))[:30]]

    start = (page - 1) * page_size
    window = selected[start : start + page_size]
    thumbs = await _thumbnail_urls(window)
    return ResourceListResponse(
        data=[ResourcePublic(**_public_fields(r, thumbs)) for r in window],
        total=len(selected),
        page=page,
        page_size=page_size,
        counts=counts,
        tags=top_tags,
    )


async def _get_published(slug: str) -> dict:
    row = await resources_repo.get_by_slug(slug)
    # Borrador, archivado e inexistente son indistinguibles desde fuera: siempre 404.
    if not row or row.get("status") != "published":
        raise ResourceNotFound()
    return row


async def get_public(slug: str) -> ResourcePublic:
    row = await _get_published(slug)
    return ResourcePublic(**_public_fields(row, await _thumbnail_urls([row])))


async def get_file_link(slug: str, download: bool) -> ResourceFileLink:
    row = await _get_published(slug)
    path = row.get("storage_path")
    if not path:
        raise ResourceNotFound()
    filename = f"{row['slug']}.{path.rsplit('.', 1)[-1]}"
    url = await storage.signed_url(
        path, settings.RESOURCE_SIGNED_URL_SECONDS, download_as=filename if download else None
    )
    return ResourceFileLink(
        url=url, expires_in=settings.RESOURCE_SIGNED_URL_SECONDS, filename=filename, mime_type=row.get("mime_type")
    )


# ------------------------------------------------------------------ administración


def _to_admin(row: dict, thumbs: dict[str, str]) -> ResourceAdmin:
    fields = _public_fields(row, thumbs)
    return ResourceAdmin(
        **fields,
        id=row["id"],
        status=row["status"],
        has_thumbnail=bool(row.get("thumbnail_path")),
        original_filename=row.get("original_filename"),
        readiness=publish_readiness(row),
        created_at=row.get("created_at"),
        updated_at=row.get("updated_at"),
    )


async def list_admin(
    status: str = "", category: str = "", q: str = "", page: int = 1, page_size: int = 20
) -> ResourceAdminList:
    page = max(page, 1)
    page_size = min(max(page_size, 1), 100)
    rows = await resources_repo.list_rows()
    tokens = [rv.fold(t) for t in rv.sanitize_query(q).split() if t]
    base = [r for r in rows if (not tokens or _matches(r, tokens)) and (not category or r["category"] == category)]
    counts = {s: 0 for s in rv.STATUSES}
    for r in base:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    selected = [r for r in base if not status or r["status"] == status]
    selected.sort(key=lambda r: r.get("updated_at") or "", reverse=True)
    start = (page - 1) * page_size
    window = selected[start : start + page_size]
    thumbs = await _thumbnail_urls(window)
    return ResourceAdminList(
        data=[_to_admin(r, thumbs) for r in window],
        total=len(selected), page=page, page_size=page_size, counts=counts,
    )


async def _get_by_id(resource_id: UUID | str) -> dict:
    row = await resources_repo.get_by_id(str(resource_id))
    if not row:
        raise ResourceNotFound()
    return row


async def get_admin(resource_id: UUID) -> ResourceAdmin:
    row = await _get_by_id(resource_id)
    return _to_admin(row, await _thumbnail_urls([row]))


def _clean_metadata(data: dict) -> dict:
    """Normaliza y valida campos de metadatos presentes en `data` (create y update)."""
    out: dict = {}
    if "title" in data and data["title"] is not None:
        out["title"] = " ".join(data["title"].split())
    if "description" in data and data["description"] is not None:
        out["description"] = data["description"].strip()
    if "category" in data and data["category"] is not None:
        out["category"] = data["category"]
    if "tags" in data and data["tags"] is not None:
        out["tags"] = rv.normalize_list(data["tags"], max_items=20, max_len=40, lower=True)
    if "authors" in data and data["authors"] is not None:
        out["authors"] = rv.normalize_list(data["authors"], max_items=30, max_len=120)
    if "publication_year" in data:
        out["publication_year"] = data["publication_year"]
    if "venue" in data:
        out["venue"] = (data["venue"] or "").strip() or None
    if "doi" in data:
        out["doi"] = rv.normalize_doi(data["doi"])
    if "external_url" in data:
        out["external_url"] = rv.validate_external_url(data["external_url"], settings.resource_allowed_link_domains)
    return out


async def _unique_slug(base: str) -> str:
    candidate, n = base, 2
    while await resources_repo.slug_exists(candidate):
        candidate = f"{base[:110]}-{n}"
        n += 1
    return candidate


async def create_resource(payload: ResourceCreate, user: AuthUser) -> ResourceAdmin:
    data = _clean_metadata(payload.model_dump())
    if payload.slug:
        slug = payload.slug.strip().lower()
        if not rv.SLUG_RE.match(slug) or not 3 <= len(slug) <= 120:
            raise rv.ResourceValidationError("El slug solo admite minúsculas, números y guiones.")
        if await resources_repo.slug_exists(slug):
            raise ResourceConflict("Ya existe un recurso con ese identificador (slug).")
    else:
        slug = await _unique_slug(rv.slugify(data["title"]))
    # Siempre nace como borrador, sin archivos; el estado solo cambia por los endpoints de publicación.
    row = await resources_repo.insert(
        {**data, "slug": slug, "status": "draft", "created_by": str(user.id), "updated_by": str(user.id)}
    )
    return _to_admin(row, {})


async def update_resource(resource_id: UUID, payload: ResourceUpdate, user: AuthUser) -> ResourceAdmin:
    row = await _get_by_id(resource_id)
    changes = _clean_metadata(payload.model_dump(exclude_unset=True))
    if "category" in changes and changes["category"] != row["category"] and (
        row.get("storage_path") or row.get("thumbnail_path")
    ):
        raise ResourceConflict("No se puede cambiar la categoría de un recurso con archivos cargados.")
    merged = {**row, **changes}
    if row["status"] == "published":
        problems = publish_readiness(merged)
        if problems:
            raise ResourceConflict("La edición dejaría el recurso publicado incompleto: " + " ".join(problems))
    if not changes:
        return _to_admin(row, await _thumbnail_urls([row]))
    updated = await resources_repo.update(str(resource_id), {**changes, "updated_by": str(user.id)})
    updated = updated or merged
    return _to_admin(updated, await _thumbnail_urls([updated]))


async def set_status(resource_id: UUID, target: str, user: AuthUser) -> ResourceAdmin:
    row = await _get_by_id(resource_id)
    if target not in rv.STATUSES:
        raise rv.ResourceValidationError("Estado no válido.")
    if target == "published":
        problems = publish_readiness(row)
        if problems:
            raise ResourceConflict("No se puede publicar: " + " ".join(problems))
    changes: dict = {"status": target, "updated_by": str(user.id)}
    if target == "published" and not row.get("published_at"):
        from datetime import datetime, timezone

        changes["published_at"] = datetime.now(timezone.utc).isoformat()
    updated = await resources_repo.update(str(resource_id), changes) or {**row, **changes}
    return _to_admin(updated, await _thumbnail_urls([updated]))


async def request_upload(resource_id: UUID, payload: UploadUrlRequest, user: AuthUser) -> UploadUrlResponse:
    row = await _get_by_id(resource_id)
    spec = rv.validate_upload_request(row["category"], payload.kind, payload.filename, payload.content_type, payload.size)
    path = rv.build_storage_path(str(row["id"]), spec)
    try:
        signed = await storage.create_signed_upload(path)
    except Exception as exc:
        logger.error("No se pudo crear URL de subida: %s", str(exc)[:200])
        raise StorageError("No se pudo preparar la subida. Intenta de nuevo.")
    return UploadUrlResponse(
        upload_url=signed["url"], path=path, token=signed["token"],
        expires_in=settings.RESOURCE_UPLOAD_URL_SECONDS, max_bytes=spec.max_bytes, content_type=spec.mime_type,
    )


async def complete_upload(resource_id: UUID, payload: UploadCompleteRequest, user: AuthUser) -> ResourceAdmin:
    """Cierra una subida: verifica ruta, tamaño y contenido REAL, y solo entonces registra el archivo.

    Fallos parciales:
    - objeto subido pero inválido -> se elimina de Storage y se informa el motivo
    - objeto válido pero falla la escritura en la base -> se elimina el objeto (no queda huérfano)
    - subida sin cierre (cierra la pestaña) -> sin registro; lo recoge scripts/cleanup_resource_orphans.py
    """
    row = await _get_by_id(resource_id)
    extension = rv.parse_storage_path(payload.path, str(row["id"]), row["category"], payload.kind)
    rule = rv.file_rule_for(row["category"], payload.kind)

    info = await storage.object_info(payload.path)
    if info is None:
        raise rv.ResourceValidationError("El archivo no llegó a Storage. Repite la subida.")
    size = info["size"]
    if size <= 0 or size > rule.max_bytes:
        await _discard(payload.path)
        raise rv.ResourceValidationError(f"El archivo supera el máximo de {rule.max_bytes // rv.MB} MB o está vacío.")
    try:
        head = await storage.read_head(payload.path)
    except Exception as exc:
        await _discard(payload.path)
        logger.warning("No se pudo verificar el archivo %s: %s", payload.path, str(exc)[:200])
        raise rv.ResourceValidationError("No se pudo verificar el contenido del archivo. Repite la subida.")
    if not rv.sniff_matches(extension, head):
        await _discard(payload.path)
        raise rv.ResourceValidationError("El contenido del archivo no corresponde a su extensión. Se descartó.")

    mime = rv.EXTENSION_MIME[extension]
    if payload.kind == "thumbnail":
        changes = {"thumbnail_path": payload.path}
        old_path = row.get("thumbnail_path")
    else:
        changes = {
            "storage_path": payload.path, "mime_type": mime, "file_size_bytes": size,
            "original_filename": rv.sanitize_original_filename(payload.original_filename),
        }
        old_path = row.get("storage_path")
    try:
        updated = await resources_repo.update(str(resource_id), {**changes, "updated_by": str(user.id)})
    except Exception:
        await _discard(payload.path)
        raise
    updated = updated or {**row, **changes}
    if old_path and old_path != payload.path:
        await _discard(old_path)  # reemplazo: el anterior se elimina después de confirmar el nuevo
    return _to_admin(updated, await _thumbnail_urls([updated]))


async def _discard(path: str) -> None:
    try:
        await storage.remove([path])
    except Exception as exc:
        logger.error("Objeto huérfano en Storage (limpiar con el script): %s (%s)", path, str(exc)[:200])
