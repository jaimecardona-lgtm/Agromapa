"""Acceso al bucket privado de la biblioteca (Supabase Storage). Solo backend, con service_role.

- Los archivos nunca pasan por la memoria de FastAPI: la subida va directa del navegador a Storage por
  URL firmada y la reproducción/descarga también (URL firmada de corta duración).
- Para validar el contenido real solo se lee un fragmento inicial (Range) de objetos propios, por URL firmada
  y SOLO contra el host de Supabase configurado. No existe ninguna descarga de URLs arbitrarias.
"""

import logging
from typing import Optional
from urllib.parse import urlparse

import httpx

from app.core.config import settings
from app.core.offload import offload_io
from app.services.supabase_service import supabase_service

logger = logging.getLogger(__name__)

HEAD_BYTES = 8192


class StorageError(Exception):
    pass


@offload_io
class ResourceStorage:
    def _bucket(self):
        return supabase_service.get_client().storage.from_(settings.RESOURCES_BUCKET)

    def _expected_host(self) -> str:
        return (urlparse(settings.SUPABASE_URL).hostname or "").lower()

    async def create_signed_upload(self, path: str) -> dict:
        result = self._bucket().create_signed_upload_url(path)
        url = result.get("signed_url") or result.get("signedUrl")
        if not url:
            raise StorageError("Storage no devolvió URL de subida")
        return {"url": url, "token": result.get("token", ""), "path": path}

    async def signed_url(self, path: str, expires_in: int, download_as: Optional[str] = None) -> str:
        options = {"download": download_as} if download_as else None
        result = self._bucket().create_signed_url(path, expires_in, options) if options else self._bucket().create_signed_url(path, expires_in)
        url = result.get("signedURL") or result.get("signed_url") or result.get("signedUrl")
        if not url:
            raise StorageError("Storage no devolvió URL firmada")
        return url

    async def signed_urls(self, paths: list[str], expires_in: int) -> dict[str, str]:
        if not paths:
            return {}
        results = self._bucket().create_signed_urls(paths, expires_in)
        out: dict[str, str] = {}
        for item in results or []:
            url = item.get("signedURL") or item.get("signedUrl")
            path = item.get("path")
            if url and path and not item.get("error"):
                out[path] = url
        return out

    async def object_info(self, path: str) -> Optional[dict]:
        """Tamaño y tipo registrados por Storage, o None si el objeto no existe."""
        folder, _, name = path.rpartition("/")
        for entry in self._bucket().list(folder, {"search": name, "limit": 5}) or []:
            if entry.get("name") == name:
                meta = entry.get("metadata") or {}
                return {"size": int(meta.get("size") or 0), "mimetype": meta.get("mimetype")}
        return None

    async def read_head(self, path: str, length: int = HEAD_BYTES) -> bytes:
        url = await self.signed_url(path, 120)
        # La URL firmada es relativa al proyecto o absoluta; se exige el host configurado.
        if url.startswith("/"):
            url = settings.SUPABASE_URL.rstrip("/") + "/storage/v1" + url
        if (urlparse(url).hostname or "").lower() != self._expected_host():
            raise StorageError("Host de Storage inesperado")
        with httpx.Client(timeout=15, follow_redirects=False) as client:
            response = client.get(url, headers={"Range": f"bytes=0-{length - 1}"})
        if response.status_code not in (200, 206):
            raise StorageError(f"No se pudo leer el archivo ({response.status_code})")
        return response.content[:length]

    async def remove(self, paths: list[str]) -> None:
        if paths:
            self._bucket().remove(paths)


resource_storage = ResourceStorage()
