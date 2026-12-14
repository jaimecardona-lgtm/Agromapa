# Despliegue OPS02 — Docker unificado + ngrok

Versión demostrable para la Fundación Universitaria de Popayán (contrato COPS027/2026): **entregables 1 y 2**.
Rama `release/ops02` (worktree `Agromapa-ops02`). Mismo Supabase que el producto completo.

## 1. Qué incluye y qué no

| Incluido (operativo) | Reservado (bloqueado en código, no solo oculto) |
|---|---|
| Mapa de Colombia, departamentos y municipios | Agente de IA (`/api/agent/*`) |
| Estadísticas EVA 2024 | Captura automática por GPS (solo coordenadas manuales) |
| Registro e inicio de sesión (Supabase Auth) | Eco-Puzzle de Conexiones |
| Productores, fincas, cultivos, coordenadas manuales | Cazadores de Residuos |
| Ofertas: cantidad, unidad, precio, vigencia, estados | Ranking general de los tres juegos |
| Marketplace, detalle de oferta, perfil público del productor | Mensajería comprador-productor (`/api/conversations/*`) |
| Recursos educativos | Generación de imágenes con IA (`.../illustration`) |
| Minijuego **Cosechas**: partidas, puntajes y clasificación | |

## 2. Cómo se aplica la restricción (cambios **exclusivos de OPS02**)

El alcance es una **constante de código** (no una variable de entorno): ningún `.env` ni build mal configurado puede activar el producto completo.

- Backend: `backend/app/core/scope.py` (`ENABLED_GAMES = ("cosechas",)`, flags en `False`).
  - `main.py` no monta los routers `agent` ni `conversations`; todo `/api/*` sin handler responde `404` JSON con cualquier método.
  - Se eliminó el endpoint `POST /api/operational/farm-crops/{id}/illustration`.
  - `POST /api/games/scores` con un juego reservado → `403` y no se escribe nada. Leaderboards de juegos reservados → `404`.
  - `GET /api/rankings?game=general|eco-puzzle|cazadores-residuos` → `404`. `/api/me/ranking` solo calcula Cosechas.
  - Historial y mejores puntajes (`/api/games/player/*`, `/api/me/game-scores`) se filtran **en la consulta** (`game_slug IN ('cosechas')`) y de nuevo en el servicio.
  - `POST /api/me/game-scores/link` solo reclama partidas de Cosechas. La fila de `guest_score_claims` se conserva igual, así que las partidas de invitado de otros juegos quedan sin tocar y se podrán vincular desde el producto completo (misma cuenta: idempotente; otra cuenta: sigue el `409`).
  - Documentación interactiva (`/docs`, `/openapi.json`) cerrada cuando `APP_DEBUG=false`.
- Frontend: `frontend/src/scope.ts`.
  - `AgentPanel`, `EcoPuzzleGame`, `ResidueHuntersGame`, `MessagesPage` y los clientes `services/agent.ts` y `services/conversations.ts` **no se importan** desde la app → no entran al bundle (verificado con `grep` sobre `dist/`).
  - `/mensajes` muestra un aviso con salida; `/juegos/eco-puzzle` y `/juegos/cazadores-residuos` vuelven al portal.
  - Sin pestaña Agente, sin botón GPS, sin “Generar imagen”, sin “Contactar productor”/“Mensajes”. El detalle de oferta muestra solo el contacto público autorizado (`contact_visible`).
- Regresión: `backend/tests/test_ops02_scope.py`, `frontend/src/__tests__/ops02Scope.test.tsx`.

## 3. Cambios **comunes de infraestructura** (reutilizables en la rama completa)

`Dockerfile`, `compose.unified.yml`, `.dockerignore`, `.gitignore` (reforzado) y el SPA seguro de `main.py`
(protección contra path traversal, 404 real para recursos con extensión, sin `/docs` en producción).
Se pueden trasladar tal cual; no contienen restricciones de alcance. Ver `docs/DEPLOYMENT_FULL.md`.

## 4. Requisitos previos y archivos `.env` (rutas exactas)

Hay **dos** orígenes de variables, ambos no versionados (`.gitignore`/`.dockerignore` los excluyen):

| Archivo | Ruta (relativa a la raíz del worktree) | Qué contiene | Cuándo se usa |
|---|---|---|---|
| Secretos de runtime | `backend/.env` (o la ruta de `BACKEND_ENV_FILE`) | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY` | `env_file` del contenedor, solo en ejecución. Si falta, el contenedor arranca con `database: not_configured` |
| Variables públicas de build | `.env` en la **raíz** (`./.env`) o variables del shell | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Compose las sustituye como *build args*; se incrustan en el JS. Sin ellas no hay registro/login |

- Plantilla del backend: `backend/.env.example` (copiar a `backend/.env`; esa plantilla no lista `SUPABASE_ANON_KEY`, añadirla). No existe plantilla en la raíz: crear `./.env` con solo las dos líneas `VITE_*`.
- La clave `SUPABASE_SECRET_KEY` (service role) **nunca** va en `./.env` ni en `VITE_*`.
- `OPENROUTER_*` no se necesita en OPS02 (compose fuerza `OPENROUTER_ENABLED=false`).
- La base de datos debe tener aplicadas las migraciones 001–016 (este despliegue **no** migra ni siembra).

## 5. Arrancar

```bash
# desde la raíz del worktree Agromapa-ops02
docker compose -f compose.unified.yml config --quiet      # valida el compose
docker compose -f compose.unified.yml up -d --build        # OPS02 en http://127.0.0.1:10000
docker compose -f compose.unified.yml ps                   # STATUS debe pasar a "healthy"
curl http://127.0.0.1:10000/api/health
```

`/api/health` distingue tres estados (siempre HTTP 200 mientras la app responda, para que Docker no reinicie el contenedor por una caída de Supabase):

| Respuesta | Significado |
|---|---|
| `status: "ok"`, `database.status: "connected"` | Aplicación disponible y Supabase responde (RPC `health_check`, solo lectura) |
| `status: "ok"`, `database.status: "disconnected"` | Aplicación disponible; Supabase configurado pero no responde |
| `status: "ok"`, `database.status: "not_configured"` | Aplicación disponible; faltan `SUPABASE_URL`/`SUPABASE_SECRET_KEY` |

Variables útiles: `HOST_PORT` (por defecto `10000`), `BACKEND_ENV_FILE`, `PUBLIC_ORIGIN`.
El puerto se publica solo en `127.0.0.1`.

## 6. Detener

```bash
docker compose -f compose.unified.yml down
```

## 7. Publicar con ngrok (cuando se autorice)

```bash
ngrok http 10000 --inspect=false
```

`--inspect=false` desactiva la interfaz local de inspección de tráfico (4040). Ngrok no se ejecuta automáticamente.
Detener con `Ctrl+C` en la terminal de ngrok.

### Supabase Auth con el dominio HTTPS (configurar a mano en el panel de Supabase)

El registro envía `emailRedirectTo = <origen desde el que se registra>/cuenta` (`window.location.origin`), por lo que el
enlace de confirmación regresa al mismo dominio (localhost, ngrok o producción). **No es necesario cambiar el Site URL global.**

Autenticación → URL Configuration → **Redirect URLs** (solo añadir, sin quitar las existentes):
   - `https://<subdominio>.ngrok-free.app/**`
   - `http://127.0.0.1:10000/**` (opcional, pruebas locales)

Si el origen no está en la lista, Supabase ignora `emailRedirectTo` y usa el Site URL (el correo regresaría al dominio global).
El plan gratuito de ngrok cambia de dominio en cada arranque: añadir el nuevo dominio o usar un dominio reservado.

No se modifica ninguna configuración remota desde este repositorio.

## 8. Notas operativas

- Un solo contenedor, usuario sin privilegios, sistema de archivos de solo lectura, `cap_drop: ALL`, 512 MB / 1 CPU.
  Medido en reposo: ~0,2 % CPU y ~44 MiB RAM.
- No hay migraciones automáticas al arrancar.
- `docker-compose.yml` (dos servicios, puertos 8000/5173) queda como el compose de desarrollo previo; para la demo usar `compose.unified.yml`.

## 9. Estado de integración (11/12/2026)

| Elemento | Estado |
|---|---|
| Migración 017 | Aplicada manualmente; respaldo previo de 63.201.114 bytes. No reejecutar, no `db push`. Historial `supabase_migrations` inexistente en remoto. |
| Biblioteca educativa | 2 artículos con DOI publicados + 7 borradores. Sin archivos subidos. |
| Administrador de contenido | 1 usuario en `content_admins` (alta manual por SQL). |
| Marketplace demo | 8 productores / 12 fincas / 24 cultivos / 24 ofertas, marcados `[DEMO]`. |
| Pruebas | Backend 444 passed; frontend 369 passed (40 archivos); API local (10000) y ngrok con resultados idénticos. |
| Pendiente | Prueba en navegador real; `GET /api/admin/me` con sesión; rotación de claves; subida de archivos; minijuegos reservados siguen deshabilitados. |

Detalle en `EDUCATIONAL_LIBRARY_AND_DEMO.md` y `MIGRATION_017_RUNBOOK.md`.
