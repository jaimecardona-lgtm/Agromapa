"""Carga de LECTURA controlada: solo GET públicos. Uso: python scripts/load_check_readonly.py URL USUARIOS RONDAS."""

import statistics
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

PATHS = [
    "/",
    "/api/health",
    "/api/territories/departments",
    "/api/territories/departments?geometry=false",
    "/api/territories/departments/76/municipalities",
    "/api/agriculture/municipalities/76364?year=2024",
    "/api/operational/current-offer",
    "/brand/raices-conectadas-logo.png",
]


def hit(base: str, path: str):
    started = time.time()
    try:
        request = urllib.request.Request(base + path, headers={"Accept-Encoding": "gzip"})
        with urllib.request.urlopen(request, timeout=60) as response:
            response.read()
            code = response.status
    except Exception as exc:
        code = str(exc)[:40]
    return path, code, time.time() - started


def main() -> None:
    base, users, rounds = sys.argv[1].rstrip("/"), int(sys.argv[2]), int(sys.argv[3])

    def one_user(_):
        return [hit(base, path) for _ in range(rounds) for path in PATHS]

    started = time.time()
    with ThreadPoolExecutor(users) as pool:
        results = [item for batch in pool.map(one_user, range(users)) for item in batch]
    print(f"{users} usuarios x {rounds} rondas x {len(PATHS)} rutas = {len(results)} peticiones en {time.time() - started:.1f}s")
    errors = [r for r in results if r[1] != 200]
    print("errores:", len(errors), errors[:3])
    for path in PATHS:
        times = sorted(r[2] for r in results if r[0] == path)
        p95 = times[max(int(len(times) * 0.95) - 1, 0)]
        print(f"  p50={statistics.median(times) * 1000:7.0f}ms p95={p95 * 1000:7.0f}ms max={times[-1] * 1000:7.0f}ms  {path}")


if __name__ == "__main__":
    main()
