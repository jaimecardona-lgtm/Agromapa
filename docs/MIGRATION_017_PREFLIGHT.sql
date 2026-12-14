-- SOLO LECTURA. Ejecutar en Supabase SQL Editor del proyecto simena (yzcmctxqbvgtnoqifzys) ANTES de la 017.
-- Guardar el resultado (Export/CSV) como respaldo de definiciones.

-- 0. Confirmar proyecto: la URL del Dashboard debe contener yzcmctxqbvgtnoqifzys.
select current_database() as db, current_user as rol, now() as ahora;

-- 1. Conflictos de nombres: TODAS las filas devueltas deben ser 0.
select 'tabla' tipo, count(*) from information_schema.tables
  where table_schema='public' and table_name in ('educational_resources','content_admins')
union all select 'funcion', count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='educational_resources_before_write'
union all select 'bucket', count(*) from storage.buckets where id='educational-resources'
union all select 'politica_storage', count(*) from pg_policies
  where schemaname='storage' and tablename='objects' and policyname='educational_resources_bucket_backend_only';

-- 2. Políticas actuales de storage y buckets (respaldo de definiciones).
select policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname='storage' order by tablename, policyname;
select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id;

-- 3. Políticas RLS de public (respaldo de definiciones).
select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname='public' order by tablename, policyname;

-- 4. Línea base de datos (esperado según lectura del 2026-12-10 vía API: producers 2, farms 2, farm_crops 7, offers 2, game_scores 4, geo_units 1156, agricultural_stats 25553).
select 'producers' t, count(*) from public.producers union all select 'farms', count(*) from public.farms
union all select 'farm_crops', count(*) from public.farm_crops union all select 'production_offers', count(*) from public.production_offers
union all select 'game_scores', count(*) from public.game_scores union all select 'geo_units', count(*) from public.geo_units
union all select 'agricultural_stats', count(*) from public.agricultural_stats;

-- 5. ¿Puede este rol crear políticas en storage.objects? (debe devolver true; si no, la 017 revierte entera)
select has_table_privilege(current_user, 'storage.objects', 'TRIGGER') or pg_has_role(current_user, (select tableowner from pg_tables where schemaname='storage' and tablename='objects'), 'member') as puede_crear_politicas;
