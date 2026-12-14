# Despliegue del producto completo (FULL) — Docker unificado + ngrok

El producto completo vive en `feature/raices-complete-product` (commit `300ea65`). Esta guía describe cómo
trasladarle la infraestructura común creada en `release/ops02` y cómo ejecutar ambas versiones en paralelo.
**No se modificó** esa rama desde OPS02.

## 1. Cambios comunes a trasladar (sin restricciones de alcance)

| Archivo | Qué aporta |
|---|---|
| `Dockerfile` | Build multietapa (`npm ci` + `npm run build`), claves públicas de Supabase solo en build, `VITE_API_BASE_URL` vacío (mismo origen), usuario sin privilegios, `HEALTHCHECK`, puerto 10000, `APP_ENV=production`, `APP_DEBUG=false`, sin tests ni `.env` en la imagen |
| `compose.unified.yml` | Un servicio, `HOST_PORT`, enlace a `127.0.0.1`, `APP_VARIANT` (nombre de imagen/contenedor/proyecto), contenedor endurecido |
| `.dockerignore`, `.gitignore` | Exclusión de secretos (`**/.env*`), entornos virtuales, `node_modules`, logs |
| `backend/app/main.py` (solo el bloque SPA) | Anti path traversal (`resolve()` + `is_relative_to`), 404 real para recursos con extensión, `/api/*` desconocido → 404 JSON, `/docs` y `/openapi.json` solo con `APP_DEBUG=true` |

Traslado sugerido (desde el worktree de la rama completa, sin commits automáticos):

```bash
git checkout release/ops02 -- Dockerfile compose.unified.yml .dockerignore .gitignore
# main.py: aplicar a mano SOLO el bloque SPA/docs; en FULL deben seguir montados los routers agent y conversations
# y NO debe existir el catch-all que responde 404 a esos routers.
```

**No trasladar** (exclusivo OPS02): `backend/app/core/scope.py`, los filtros `ENABLED_GAMES` en repositorios/servicios,
la supresión de routers/endpoints, `frontend/src/scope.ts`, `ReservedFeaturePage.tsx` y los cambios de UI/pruebas de OPS02.

En FULL: `OPENROUTER_ENABLED=true` (+ `OPENROUTER_API_KEY` en `backend/.env`) para habilitar el agente.

## 2. Ejecutar FULL junto a OPS02

```bash
# FULL en el puerto local 10001 (OPS02 sigue en 10000)
HOST_PORT=10001 APP_VARIANT=full docker compose -p raices-full -f compose.unified.yml up -d --build
curl http://127.0.0.1:10001/api/health
```

Misma base de datos Supabase para ambos: `BACKEND_ENV_FILE` apunta al mismo `backend/.env`. Los puntajes de Cosechas
guardados desde OPS02 aparecen en FULL, y las partidas de otros juegos creadas en FULL no se ven ni se modifican desde OPS02.

## 3. Detener

```bash
docker compose -p raices-full -f compose.unified.yml down
```

## 4. Publicar con ngrok

```bash
ngrok http 10001 --inspect=false
```

Si se publican OPS02 y FULL a la vez se necesitan dos túneles/dominios, y ambos dominios deben estar en
Supabase Auth (Redirect URLs de ambos dominios con `/**`; el registro usa `emailRedirectTo`, no hace falta tocar el Site URL global).
Detalle en `docs/DEPLOYMENT_OPS02.md`, sección 7.

## 5. Antes de ejecutar FULL

- Verificar que el código de FULL acepta `VITE_API_BASE_URL` vacío (mismo origen). El frontend ya lo soporta (`services/api.ts`).
- Ejecutar la suite completa de FULL antes de publicar (358 backend / 321 frontend en el checkpoint).
