# Biblioteca educativa y datos demo (OPS02)

Estado a 11/12/2026: migración 017 **aplicada** (ver `MIGRATION_017_RUNBOOK.md`), catálogo inicial y datos demo **cargados** en Supabase `simena`. Aún **no hay archivos subidos** al bucket.

## Qué existe
- Tablas `educational_resources` y `content_admins` (RLS activo, sin acceso directo para `anon`/`authenticated`; todo pasa por FastAPI con `service_role`).
- Bucket **privado** `educational-resources`: límite 50 MB por objeto (el plan de Supabase puede imponer uno global menor), MIME: pdf, mp4, webm, csv, xlsx, docx, png, jpeg, webp. Política restrictiva en `storage.objects`. Archivos solo por URL firmada de corta duración.
- Catálogo: **2 artículos publicados** (IEEE CONCAPAN XLIII 2025, con DOI real: 10.1109/CONCAPAN66820.2025.11512437 y 10.1109/CONCAPAN66820.2025.11512472; son publicaciones externas de sus autores, no productos de Raíces Conectadas) y **7 borradores** sin archivo (no son visibles ni descargables).
- Datos demo del mercado: 8 productores, 12 fincas, 24 cultivos y 24 ofertas, todos ficticios, con marcador `[DEMO]`, document_type `DEMO`, sin teléfono, correo ni usuario, e insignia visible "Datos demostrativos" en el frontend.

## Administración de contenido
- Solo usuarios en `content_admins` (independiente de los roles producer/buyer). No existe endpoint ni UI para conceder el permiso; el alta es SQL manual:
```sql
insert into public.content_admins (user_id, granted_by, note)
select id, 'manual-sql', '<motivo>' from auth.users where email = '<correo>'
on conflict (user_id) do nothing returning user_id;
```
- Comprobar con sesión válida: `GET /api/admin/me` → `is_admin: true`. Crear/editar/publicar/archivar y subir archivos: panel de administración de recursos o `/api/admin/resources/*`.
- Un recurso solo puede publicarse si tiene archivo, enlace externo o DOI. Los borradores se publican cuando exista el archivo autorizado.
- Historial: administrador inicial dado de alta el 11/12/2026 (único registro en `content_admins`).

## Scripts (desde `backend/`, `PYTHONIOENCODING=utf-8`; requieren `backend/.env`)
- `python scripts/seed_resources.py` (dry-run) · `RESOURCES_SEED_AUTHORIZED=yes python scripts/seed_resources.py --apply`. Idempotente por slug; no modifica los existentes. Plantilla de nueva investigación: `scripts/resources_catalog/_plantilla_nueva_investigacion.json`.
- `python scripts/demo_marketplace.py` (dry-run) · `DEMO_SEED_AUTHORIZED=yes python scripts/demo_marketplace.py --apply`. Ids deterministas (uuid5); aborta si un id demo colisiona con una fila sin marcador. Manifiesto de lo creado: `backend/scripts/out/demo_manifest.json` (ignorado por git).
- `python scripts/cleanup_resource_orphans.py` (dry-run): objetos huérfanos en Storage.

## Eliminación selectiva de datos demo
```bash
python scripts/demo_marketplace.py --cleanup                                   # dry-run
DEMO_SEED_AUTHORIZED=yes python scripts/demo_marketplace.py --cleanup --apply  # borra solo ids demo con marcador [DEMO]
```
Borra en orden inverso (ofertas → cultivos → fincas → productores). No toca registros reales ni usuarios.

## Línea base y verificación (11/12/2026)
Antes: producers 2, farms 2, farm_crops 7, production_offers 2. Después: 10 / 14 / 31 / 26 (+8/+12/+24/+24). Los registros previos conservan idéntico hash; `game_scores` (5), `geo_units` (1156), `agricultural_stats` (25553) y `auth.users` (1) sin cambios.

Límites: subida directa por PUT a URL firmada (con progreso); subida reanudable (TUS) queda como mejora futura.
