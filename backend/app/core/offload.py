"""Ejecuta fuera del event loop los repositorios que usan el cliente síncrono de Supabase.

El cliente `supabase` es síncrono: llamarlo dentro de `async def` bloquea el event loop de uvicorn
(un solo hilo) y congela TODAS las peticiones —incluidos los archivos estáticos y el health check—
mientras dura la consulta. `offload_io` envuelve cada método `async` de un repositorio para correr
en el pool de hilos. El cuerpo de esos métodos no hace I/O asíncrono real (solo llamadas síncronas),
por lo que ejecutarlo en un bucle propio dentro del hilo es equivalente y seguro.
"""

import asyncio
import contextvars
import functools
import inspect

_in_worker: contextvars.ContextVar[bool] = contextvars.ContextVar("offload_in_worker", default=False)


def _run_in_thread(fn, args, kwargs):
    _in_worker.set(True)
    return asyncio.run(fn(*args, **kwargs))


def _wrap(fn):
    @functools.wraps(fn)
    async def wrapper(*args, **kwargs):
        # Llamadas anidadas (un método que usa otro) ya están en un hilo: se ejecutan directo.
        if _in_worker.get():
            return await fn(*args, **kwargs)
        return await asyncio.to_thread(_run_in_thread, fn, args, kwargs)

    return wrapper


def offload_io(cls):
    """Decorador de clase: todos los métodos `async` propios pasan a ejecutarse en un hilo."""
    for name, member in list(vars(cls).items()):
        if inspect.iscoroutinefunction(member):
            setattr(cls, name, _wrap(member))
    return cls
