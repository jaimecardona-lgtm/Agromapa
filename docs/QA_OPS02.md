# QA OPS02 — resultados reales

Fecha: 2026-12-09 · Rama `release/ops02` sobre `300ea65` · Entorno local Windows 11, Python 3.11.9, Node 22.22.0, Docker 27.2.0.
Sin credenciales de Supabase en el worktree: **todas las pruebas automatizadas usan mocks**; no se escribió en la base real.

## 1. Comandos y resultados

| Validación | Comando | Resultado |
|---|---|---|
| Compilación backend | `python -m compileall -q app` | OK |
| Lint backend | `python -m ruff check .` | OK, 0 hallazgos |
| Pruebas backend | `python -m pytest -q` | **345 passed** · 47 skipped (reservadas, ver §3) · 0 failed · 9 deselected (integración) |
| Lint frontend | `npx eslint .` | OK, 0 errores / 0 avisos |
| Tipos frontend | `npx tsc --noEmit -p .` | OK |
| Pruebas frontend | `npx vitest run` | 37 archivos · **322 passed** · 0 failed |
| Build frontend | `npm run build` | OK |
| Compose | `docker compose -f compose.unified.yml config --quiet` | OK |
| Imagen | `docker compose -f compose.unified.yml build` | OK (`raices-conectadas:ops02`) |
| Contenedor | `up -d` | `healthy` en < 15 s |

Checkpoint histórico: 358 backend / 321 frontend. Ahora: backend 388 recogidas (340 + 47 + 1; las 358 previas más pruebas nuevas de alcance); frontend 322 aprobadas.

## 2. Contenedor (sin credenciales de Supabase, `database: not_configured`)

- `/api/health` 200 JSON · `/`, `/cuenta`, `/mercado/oferta/x`, `/juegos/cosechas` 200 HTML (fallback SPA).
- `/assets/main-*.js` 200; `/assets/` y `/assets/nope.js` 404 JSON (no HTML).
- `/api/agent/chat` y `/api/conversations` 404 JSON; `/openapi.json` 404.
- Intentos de path traversal (`..%2f..%2fetc/passwd`) devuelven el `index.html` del SPA, nunca archivos del sistema.
- Proceso como UID 10001; la imagen no contiene `tests/` ni `.env`; puerto publicado solo en `127.0.0.1:10000`.
- Recursos en reposo: ~0,2 % CPU, ~44 MiB RAM (límite 512 MiB).

## 3. Cobertura de regresión OPS02

Backend (`test_ops02_scope.py`, 24 pruebas; más ajustes en `test_game_scores.py` y `test_rankings.py`):
constantes de alcance no configurables por entorno · rutas reservadas 404 con cualquier método · routers no montados ·
rutas públicas siguen montadas · scores de juegos reservados rechazados (403) · leaderboards/rankings reservados 404 ·
historial/mejores puntajes/vinculación de invitados filtran por `game_slug` en la consulta · SPA, fallback y path traversal.

Frontend (`ops02Scope.test.tsx` + pruebas adaptadas): catálogo y rutas solo Cosechas · ningún módulo de la app importa
componentes reservados · sin `navigator.geolocation` ni endpoints reservados en el código propio · navegación sin Agente/Mensajes ·
`/mensajes` con aviso y salida · ranking solo Cosechas · detalle de oferta sin mensajería · cultivos sin generación de imágenes.

Las 47 pruebas **omitidas** (`test_agent.py`, `test_conversations.py`, 3 de `test_agent_semantics.py`, 1 de `test_crop_illustrations.py`)
validan módulos reservados; se conservan con `skip` para ejecutarlas en la rama completa. No cuentan como aprobadas.

## 4. Fallo conocido (resuelto)

`test_fallback_disabled_no_retry` dependía de `CHAT_USE_FALLBACK` en `backend/.env`. Ahora construye `Settings(_env_file=None, CHAT_USE_FALLBACK=False)`,
provoca un 404 en el modelo primario y comprueba que solo se llama al primario. No lee `.env` y no cambia el comportamiento de producción.

## 4b. Cierre (segunda ronda)

- Vinculación de invitados: `test_guest_link_ops02_then_full_product_links_reserved_games_without_conflict` (BD en memoria) — OPS02 vincula solo Cosechas; repetir es idempotente; el producto completo con la misma cuenta vincula Eco-Puzzle/Cazadores sin duplicar `guest_score_claims`; otra cuenta sigue recibiendo conflicto.
- Health: tres pruebas (`connected`, `disconnected`, `not_configured`) con Supabase simulado.
- Auth: `signUp` envía `emailRedirectTo = <origin>/cuenta` (prueba en `AuthProvider.test.tsx`).
- `ops02Scope.test.tsx` usa `process.cwd()` en lugar de `import.meta.url` (fallaba de forma intermitente por esquema de URL).

## 5. Bundle de producción

`grep` sobre `dist/`: sin `api/agent`, `api/conversations`, `Generar imagen`, `Eco-Puzzle de Conexiones`.
Quedan solo: etiquetas de texto de juegos reservados en `rankings.ts` (`GAME_LABELS`), la ruta `/mensajes` (para el aviso),
la clase CSS `illustration-badge` (imágenes ya existentes) y `navigator.geolocation` interno de Leaflet.

## 6. No verificado

- Flujos contra Supabase real (registro, ofertas, Cosechas persistida, vinculación): sin credenciales; cubierto solo con mocks.
- Navegación responsive en navegador real y recorrido manual de la demo.
- Acceso por ngrok y correos de confirmación de Supabase con el dominio HTTPS.

## 7. Lista de verificación manual previa a la demo (con credenciales)

1. Registro e inicio de sesión (con y sin confirmación de correo).
2. Mapa → departamento → municipio → EVA 2024.
3. Productor → finca (coordenadas manuales) → cultivo → oferta → cambiar estado/vigencia.
4. `/mercado` anónimo → detalle → perfil del productor (sin teléfono/correo si `contact_visible=false`).
5. Cosechas completa → puntaje guardado → `/juegos/ranking` → `/cuenta` (progreso).
6. Confirmar que `/mensajes`, `/juegos/eco-puzzle` y `/api/agent/chat` no ofrecen funcionalidad reservada.
