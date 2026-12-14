# Runbook migración 017 — comandos, verificación y respaldo

Los marcadores `<...>` los completa quien ejecuta. Ninguna credencial va en este archivo.
## Estado: APLICADA el 11/12/2026 (manual)

- Proyecto `simena` (`yzcmctxqbvgtnoqifzys`). Aplicada a mano con psql (Docker `postgres:17`) en una transacción, tras auditoría previa y simulación con `ROLLBACK`.
- Respaldo previo: `pg_dump -Fc` de 63.201.114 bytes (legible con `pg_restore`), en `%LOCALAPPDATA%\RaicesConectadas\Backups\pre-017-20261211-200153` junto con `preflight-results.txt`.
- Ajustes respecto a la propuesta inicial: `service_role` con SELECT/INSERT/UPDATE/DELETE en `educational_resources` y solo SELECT en `content_admins`; `REVOKE ALL` a `PUBLIC`, `anon`, `authenticated` (y `service_role` antes de re-otorgar); bucket privado `educational-resources` con límite de **50 MB** (52.428.800 bytes) y 9 tipos MIME.
- **NO volver a ejecutarla ni usar `supabase db push`/`db reset`.** El esquema `supabase_migrations` **no existe** en el proyecto remoto (consultado en solo lectura): las migraciones 001–017 siempre se aplicaron manualmente, así que la CLI no tiene historial y `db push` intentaría reaplicarlas todas. No ejecutar `migration repair`.
- Los pasos 1–3 de abajo son el procedimiento original (ya realizados); se conservan como referencia y para la recuperación.

## 1. Respaldo previo
```bash
# esquema + datos de public (requiere SUPABASE_DB_URL con el rol postgres, desde un terminal propio)
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner -Fc -f backup_pre017_$(date +%Y%m%d_%H%M).dump
# políticas existentes de storage.objects (referencia para comparar después)
psql "$SUPABASE_DB_URL" -c "select policyname, permissive, roles, cmd from pg_policies where schemaname='storage' order by 1" > storage_policies_pre017.txt
psql "$SUPABASE_DB_URL" -c "select id, public from storage.buckets order by 1" > buckets_pre017.txt
```
(Alternativa: Dashboard → Database → Backups, o punto de restauración del plan.)

## 2. Aplicar SOLO la 017 (una transacción; si algo falla, no queda nada)
```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/017_educational_resources.sql
```
(O pegarla completa en el SQL Editor de Supabase.)

## 3. Alta de administrador (manual, por SQL)
```sql
insert into public.content_admins (user_id, granted_by, note)
select id, 'manual-sql', 'Administrador de contenido OPS02'
from auth.users where email = '<tu-correo>'
on conflict (user_id) do nothing
returning user_id;
```

## 4. Scripts (desde `backend/`, con `PYTHONIOENCODING=utf-8`)
```bash
python scripts/seed_resources.py                 # dry-run
python scripts/demo_marketplace.py               # dry-run (solo lecturas)
# tras autorización explícita:
RESOURCES_SEED_AUTHORIZED=yes python scripts/seed_resources.py --apply
DEMO_SEED_AUTHORIZED=yes     python scripts/demo_marketplace.py --apply
```

## 5. Verificación
```sql
select count(*) filter (where status='published') publicados, count(*) filter (where status='draft') borradores from public.educational_resources;  -- 2 y 7
select slug, category, status, doi from public.educational_resources order by category, slug;
select id, public, file_size_limit from storage.buckets where id='educational-resources';                -- public=false
select policyname, permissive from pg_policies where schemaname='storage' and policyname='educational_resources_bucket_backend_only'; -- RESTRICTIVE
select (select count(*) from public.producers where name like '[DEMO]%') p,
       (select count(*) from public.farms where name like '[DEMO]%') f,
       (select count(*) from public.production_offers where description like '[DEMO]%') o;            -- 8, 12, 24
-- el producto no debe haber cambiado: producers/farms/offers reales previos siguen (2/2/2 + demo)
```
Y por API: `GET /api/resources` (200, solo publicados), `GET /api/resources/<borrador>` (404), `GET /api/admin/me` con tu sesión (`is_content_admin: true`).

## 6. Recuperación
- **Quitar datos demo:** `python scripts/demo_marketplace.py --cleanup` (dry-run) y luego `DEMO_SEED_AUTHORIZED=yes python scripts/demo_marketplace.py --cleanup --apply` (solo ids demo con marcador).
- **Revertir la 017 completa** (solo objetos nuevos; no toca nada anterior). Primero vaciar el bucket por API (Storage no permite borrar objetos por SQL de forma soportada):
```bash
python scripts/cleanup_resource_orphans.py   # revisar; o vaciar desde Dashboard → Storage
```
```sql
begin;
drop policy if exists educational_resources_bucket_backend_only on storage.objects;
drop table if exists public.educational_resources;
drop function if exists public.educational_resources_before_write();
drop table if exists public.content_admins;
-- el bucket se elimina desde Dashboard/API de Storage una vez vacío
commit;
```
- **Restauración total:** `pg_restore` del respaldo del paso 1 solo si se corrompiera `public`; la 017 no modifica tablas existentes, por lo que normalmente basta el rollback anterior.
