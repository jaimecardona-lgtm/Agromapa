"""Caché en memoria con TTL, una sola carga concurrente y datos obsoletos mientras se refresca.

Solo para datos PÚBLICOS e idénticos para todos los usuarios (territorio). Nunca para sesiones,
datos autenticados, ofertas ni nada cuya vigencia dependa del momento.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

logger = logging.getLogger(__name__)


class TTLCache:
    def __init__(self, ttl_seconds: float, stale_seconds: float, max_entries: int = 64):
        self.ttl = ttl_seconds
        self.stale = stale_seconds
        self.max_entries = max_entries
        self._data: dict[str, tuple[Any, float]] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self._refreshing: set[str] = set()

    def clear(self) -> None:
        self._data.clear()
        self._locks.clear()
        self._refreshing.clear()

    def _lock(self, key: str) -> asyncio.Lock:
        return self._locks.setdefault(key, asyncio.Lock())

    async def get(self, key: str, loader: Callable[[], Awaitable[Any]]) -> Any:
        entry = self._data.get(key)
        now = time.monotonic()
        if entry is not None:
            value, loaded_at = entry
            age = now - loaded_at
            if age < self.ttl:
                return value
            if age < self.ttl + self.stale:
                self._refresh_in_background(key, loader)
                return value

        async with self._lock(key):
            entry = self._data.get(key)
            if entry is not None and time.monotonic() - entry[1] < self.ttl:
                return entry[0]
            value = await loader()
            self._store(key, value)
            return value

    def _store(self, key: str, value: Any) -> None:
        # No se guardan resultados vacíos: suelen ser un fallo transitorio de Supabase.
        if not value:
            return
        if len(self._data) >= self.max_entries and key not in self._data:
            oldest = min(self._data, key=lambda k: self._data[k][1])
            self._data.pop(oldest, None)
        self._data[key] = (value, time.monotonic())

    def _refresh_in_background(self, key: str, loader: Callable[[], Awaitable[Any]]) -> None:
        if key in self._refreshing:
            return
        self._refreshing.add(key)

        async def run() -> None:
            try:
                self._store(key, await loader())
            except Exception as exc:  # el dato obsoleto sigue sirviéndose
                logger.warning("Refresh de caché fallido (%s): %s", key, exc)
            finally:
                self._refreshing.discard(key)

        asyncio.get_running_loop().create_task(run())
