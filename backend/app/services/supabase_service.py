import asyncio
import logging
import time

from app.core.config import settings

logger = logging.getLogger(__name__)

REQUEST_TIMEOUT_SECONDS = 25
HEALTH_TIMEOUT_SECONDS = 5
HEALTH_CACHE_SECONDS = 10


class SupabaseService:
    def __init__(self):
        self.url = settings.SUPABASE_URL
        self.key = settings.SUPABASE_SECRET_KEY
        self._client = None
        self._health_cache: tuple[bool, float] | None = None

    def is_configured(self) -> bool:
        return bool(self.url and self.key)

    def get_client(self):
        if not self.is_configured():
            raise RuntimeError("Supabase is not configured")

        if self._client is None:
            from supabase import create_client
            from supabase.lib.client_options import SyncClientOptions

            # Un único cliente (pool de conexiones HTTP reutilizado) con timeouts acotados:
            # una consulta colgada no puede dejar peticiones pendientes indefinidamente.
            self._client = create_client(
                self.url,
                self.key,
                options=SyncClientOptions(
                    postgrest_client_timeout=REQUEST_TIMEOUT_SECONDS,
                    storage_client_timeout=REQUEST_TIMEOUT_SECONDS,
                    function_client_timeout=REQUEST_TIMEOUT_SECONDS,
                ),
            )

        return self._client

    def _check_connection_sync(self) -> bool:
        try:
            client = self.get_client()
            response = client.rpc("health_check").execute()
            if not response.data:
                return False
            return response.data[0].get("status") == "healthy"
        except Exception as exc:
            logger.error("Supabase connection failed: %s", str(exc)[:200])
            return False

    async def check_connection(self) -> bool:
        """Estado de la base de datos sin bloquear el event loop.

        Hilo aparte, tope de HEALTH_TIMEOUT_SECONDS y resultado cacheado HEALTH_CACHE_SECONDS para que
        el health check de Docker (cada 30 s) y los visitantes no encadenen consultas a Supabase.
        """
        if not self.is_configured():
            logger.warning("Supabase not configured")
            return False

        cached = self._health_cache
        if cached is not None and time.monotonic() - cached[1] < HEALTH_CACHE_SECONDS:
            return cached[0]

        try:
            ok = await asyncio.wait_for(
                asyncio.to_thread(self._check_connection_sync), timeout=HEALTH_TIMEOUT_SECONDS
            )
        except asyncio.TimeoutError:
            logger.error("Supabase health check timed out after %ss", HEALTH_TIMEOUT_SECONDS)
            ok = False
        self._health_cache = (ok, time.monotonic())
        return ok


supabase_service = SupabaseService()
