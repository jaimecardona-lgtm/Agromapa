"""Acceso a educational_resources y content_admins (solo backend, service_role)."""

import logging
from typing import Optional
from uuid import UUID

from app.core.offload import offload_io
from app.services.supabase_service import supabase_service

logger = logging.getLogger(__name__)

TABLE = "educational_resources"

# Sin search_text ni columnas internas innecesarias para listados.
LIST_COLUMNS = (
    "id,slug,title,description,category,tags,authors,publication_year,venue,doi,external_url,"
    "storage_path,thumbnail_path,mime_type,file_size_bytes,original_filename,status,created_at,updated_at,"
    "published_at,search_text"
)


@offload_io
class ResourcesRepository:
    def _client(self):
        return supabase_service.get_client()

    async def is_content_admin(self, user_id: UUID) -> bool:
        response = (
            self._client().table("content_admins").select("user_id").eq("user_id", str(user_id)).limit(1).execute()
        )
        return bool(response.data)

    async def list_rows(self, status: Optional[str] = None, limit: int = 1000) -> list[dict]:
        query = self._client().table(TABLE).select(LIST_COLUMNS)
        if status:
            query = query.eq("status", status)
        return query.order("published_at", desc=True, nullsfirst=False).limit(limit).execute().data or []

    async def get_by_slug(self, slug: str) -> Optional[dict]:
        rows = self._client().table(TABLE).select("*").eq("slug", slug).limit(1).execute().data
        return rows[0] if rows else None

    async def get_by_id(self, resource_id: str) -> Optional[dict]:
        rows = self._client().table(TABLE).select("*").eq("id", resource_id).limit(1).execute().data
        return rows[0] if rows else None

    async def slug_exists(self, slug: str) -> bool:
        return bool(self._client().table(TABLE).select("id").eq("slug", slug).limit(1).execute().data)

    async def insert(self, data: dict) -> dict:
        return self._client().table(TABLE).insert(data).execute().data[0]

    async def update(self, resource_id: str, data: dict) -> dict:
        rows = self._client().table(TABLE).update(data).eq("id", resource_id).execute().data
        return rows[0] if rows else {}
