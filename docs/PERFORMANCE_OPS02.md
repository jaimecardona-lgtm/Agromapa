# OPS02 — Diagnóstico y corrección de rendimiento / estabilidad HTTP

## 1. Causas (medidas en el contenedor `raices-ops02`, Supabase real, solo lecturas)

| # | Hallazgo | Evidencia | Estado |
|---|---|---|---|
| 1 | `GET /api/territories/departments` devolvía **17 MB** (GeoJSON de 33 departamentos a resolución completa) y tardaba **68–81 s** | `curl`: 17 089 862 B, ttfb 80 s. La consulta a Supabase sola: 24 s (`select *` de la vista `geo_units_api`) | **Confirmada** |
| 2 | Municipios de Valle: **2,6 MB**, 5,4 s | `curl` | **Confirmada** |
| 3 | El **Mercado y el Ranking descargaban esos 17 MB** solo para llenar un `<select>`; la petición de ofertas quedaba detrás en la cola de conexiones del navegador/ngrok → "cargando ofertas" | `MarketplacePage.tsx`, `RankingPage.tsx` llamaban `getDepartments()`; `current-offer` por sí sola responde en ~0,2 s | **Confirmada** (código + medición) |
| 4 | Repositorios `async def` que llaman al cliente **síncrono** de Supabase: bloquean el único event loop. Mientras corría una consulta lenta, `/`, `/api/health` y los estáticos esperaban (medido: `/` = 17 s) | `curl /` 17,5 s durante una carga de departamentos | **Confirmada** |
| 5 | `create_client()` **en cada llamada** (nuevo pool HTTP + TLS cada vez); sin timeouts configurados | `geo/agriculture/farm/operational_repository.py` | **Confirmada** |
| 6 | Memoria 405–423 MiB sobre un límite de 512 MiB; el contenedor se reinició 2 veces sin trazas de apagado ordenado (`OOMKilled=false`) | `docker stats`, `RestartCount` | **Hipótesis** (consistente con muerte por memoria; el reinicio exacto no se pudo atribuir) |
| 7 | `ERR_NGROK_3004` (respuesta inválida/incompleta del origen) | Coherente con 4 y 6: el origen deja de responder o se reinicia a mitad de una respuesta de 17 MB | **Hipótesis pendiente**: no se midió contra el dominio ngrok (no tengo el dominio; ver §5) |
| 8 | Logo/estáticos "desaparecen" al recargar | Sin `Cache-Control`: cada recarga volvía a pedir 547 KB del logo por el mismo origen bloqueado | **Hipótesis** coherente con 3–4 |
| 9 | `/api/health` hacía una consulta síncrona a Supabase cada 30 s (Docker) y por visita, sin timeout (en logs: errores Cloudflare 526 intermitentes) | `supabase_service.check_connection` | **Confirmada** |

## 2. Cambios

Backend (`backend/app/`)
- `core/offload.py` (nuevo): `@offload_io` ejecuta los repositorios en hilos → el event loop queda libre. Aplicado a Geo, Agriculture, Farm, Operational, Identity y GameScores.
- `services/supabase_service.py`: un solo cliente reutilizado (pool de conexiones), timeouts de 25 s; el health check va en hilo, con tope de 5 s y resultado cacheado 10 s.
- Repositorios: `create_client()` por llamada → cliente compartido.
- `core/ttl_cache.py` (nuevo): caché TTL con una sola carga concurrente, "obsoleto mientras refresca" y sin guardar vacíos.
- `services/territorial_service.py`: caché 1 h (obsoleto hasta 24 h) de datos **públicos** de territorio; geometría traída por lotes en paralelo (2 a la vez) y **simplificada con shapely** (departamentos 0,002° ≈ 220 m; municipios 0,0005°; 4 decimales). 17 MB → ~0,5 MB. Precarga en segundo plano al arrancar.
- `routers/territories.py`: parámetro `?geometry=false` (listados sin GeoJSON), JSON serializado una vez, `Cache-Control: public, max-age=300` solo en respuestas con datos, 503 claro si Supabase falla.
- `services/agriculture_service.py`: caché 1 h de EVA (dato histórico público; no cachea "no encontrado").
- `main.py`: `GZipMiddleware`; `/assets/*` con `immutable` 1 año; `index.html` `no-cache`; resto de estáticos 1 h; rutas SPA aceptan `HEAD`.
- `Dockerfile`: `MALLOC_ARENA_MAX=2` (menos fragmentación de memoria con hilos). `compose.unified.yml`: `mem_limit` 512m → 768m (margen); sin más workers (1 worker, 1 CPU).

Frontend: `axios` con timeout de 30 s (60 s para territorio) → los spinners terminan en error; Mercado y Ranking piden territorio con `geometry:false`.

**No se cachea** (a propósito): ofertas (`/api/operational/current-offer`, detalle), perfiles, cuentas, puntajes, rankings, nada autenticado.

## 3. Antes / después (localhost:10000, mismo contenedor, Supabase real)

| Recurso | Antes | Después (frío, 1.ª vez) | Después (caché) |
|---|---|---|---|
| `/api/territories/departments` | 68–81 s · 17,1 MB | ~14 s (una vez; precargado al arrancar) | **0,03 s** · 0,54 MB (**0,16 MB gzip**) |
| `…/departments?geometry=false` (Mercado/Ranking) | (no existía; 17 MB) | 0,3 s | **0,006 s** · 8 KB (1,9 KB gzip) |
| `…/departments/76/municipalities` | 5,4 s · 2,6 MB | ~3,3 s | **0,01 s** · 216 KB (55 KB gzip) |
| `/api/agriculture/municipalities/76364?year=2024` | 0,8 s | 0,5 s | **0,005 s** |
| `/api/operational/current-offer` | 0,28 s | 0,15–0,2 s (sin caché, por diseño) | igual |
| `/api/health` | 0,36 s (bloqueante) | 0,15 s | 0,005 s |
| `/` durante una carga lenta | **17,5 s** | ≤ 0,25 s | 0,007 s |
| Memoria | 405–423 MiB / 512 | ~290–350 MiB / 768 | ~290 MiB |

Carga concurrente de lectura (`backend/scripts/load_check_readonly.py`, 20 usuarios × 5 rondas × 8 rutas = 800 peticiones): **0 errores, 0 reinicios**; tiempo total 31,8 s → **10,6 s** tras la caché serializada; `/api/health` p95 ≈ 1 s por consulta real a Supabase cada 10 s; con 40 usuarios × 3 rondas: 960 peticiones, 0 errores.

## 4. Pendientes / límites
- Primer arranque en frío: la geometría tarda ~15 s en precargarse (el sitio responde mientras tanto; el mapa espera). Tras reiniciar el contenedor se repite.
- Los municipios de un departamento no visitado se cargan al primer clic (≈ 3 s en Valle).
- El logo pesa 547 KB (activo de diseño, no modificado); ahora se cachea 1 h.
- ngrok gratuito agrega su propio límite de conexiones y página intermedia; no se pudo medir.

## 5. Medir contra ngrok (cuando haya dominio activo)
```bash
python backend/scripts/load_check_readonly.py https://<subdominio>.ngrok-free.app 5 3
```
Solo hace GET de lectura. Mantener pocos usuarios: el plan gratuito limita conexiones.
