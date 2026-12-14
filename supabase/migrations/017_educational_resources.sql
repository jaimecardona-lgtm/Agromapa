-- ============================================================
-- 017_educational_resources.sql  (PROPUESTA — NO APLICADA)
-- Raíces Conectadas: biblioteca educativa dinámica y administrable.
--
-- Crea SOLO objetos nuevos:
--   public.educational_resources   catálogo (metadatos + rutas de Storage)
--   public.content_admins          permiso de administración de contenido, INDEPENDIENTE de
--                                  los roles comerciales producer/buyer (user_roles no se toca)
--   storage bucket 'educational-resources' (privado) y sus políticas
--
-- NO modifica 001–016, tablas operativas, políticas existentes ni otros buckets.
-- Idempotente. Revisar y aplicar manualmente (SQL Editor o `supabase db push`) tras autorización.
--
-- Modelo de acceso (mismo patrón que 009–013): el navegador NO lee ni escribe estas tablas ni el bucket.
-- Todo pasa por FastAPI (service_role), que verifica la autorización por su cuenta:
--   * lectura pública: solo status = 'published', por /api/resources
--   * archivos: URLs firmadas de corta duración emitidas por el backend
--   * administración: solo usuarios presentes en content_admins
-- Nadie puede concederse permisos desde el frontend o el registro: content_admins no tiene
-- política para anon/authenticated ni endpoint de escritura; el alta es un INSERT manual (ver docs).
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. CONTENT ADMINS
-- ------------------------------------------------------------
create table if not exists public.content_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  granted_by text,
  note       text,
  created_at timestamptz not null default now()
);

comment on table public.content_admins is
  'Administradores de contenido educativo. Independiente de user_roles (producer/buyer). Alta solo manual.';

-- ------------------------------------------------------------
-- 2. EDUCATIONAL RESOURCES
-- ------------------------------------------------------------
create table if not exists public.educational_resources (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null,
  title        text not null,
  description  text not null default '',
  category     text not null,
  tags         text[] not null default '{}',
  authors      text[] not null default '{}',
  publication_year smallint,
  venue        text,                 -- congreso / revista / editorial (artículos y ponencias)
  doi          text,
  external_url text,
  storage_path text,                 -- ruta dentro del bucket (documents/, videos/, ...)
  thumbnail_path text,
  mime_type    text,
  file_size_bytes bigint,
  original_filename text,            -- solo informativo (nombre que vio el usuario); nunca se usa como ruta
  status       text not null default 'draft',
  created_by   uuid references auth.users(id) on delete set null,
  updated_by   uuid references auth.users(id) on delete set null,
  search_text  text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  published_at timestamptz,

  constraint educational_resources_slug_format
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 120),
  constraint educational_resources_title_len
    check (char_length(title) between 3 and 200),
  constraint educational_resources_description_len
    check (char_length(description) <= 4000),
  constraint educational_resources_category_check
    check (category in ('video', 'document', 'guide', 'template', 'scientific_article')),
  constraint educational_resources_status_check
    check (status in ('draft', 'published', 'archived')),
  constraint educational_resources_year_check
    check (publication_year is null or publication_year between 1900 and 2100),
  constraint educational_resources_doi_format
    check (doi is null or doi ~ '^10\.[0-9]{4,9}/\S+$'),
  constraint educational_resources_external_url_https
    check (external_url is null or (external_url ~ '^https://' and char_length(external_url) <= 500)),
  constraint educational_resources_size_check
    check (file_size_bytes is null or file_size_bytes > 0),
  constraint educational_resources_tags_limit
    check (cardinality(tags) <= 20),
  constraint educational_resources_authors_limit
    check (cardinality(authors) <= 30),
  -- rutas relativas seguras dentro del bucket: sin '..', sin '/' inicial, solo carpetas conocidas
  constraint educational_resources_storage_path_check
    check (storage_path is null or storage_path ~ '^(documents|videos|templates|scientific-articles)/[A-Za-z0-9._/-]+$'
           and storage_path !~ '\.\.'),
  constraint educational_resources_thumbnail_path_check
    check (thumbnail_path is null or thumbnail_path ~ '^thumbnails/[A-Za-z0-9._/-]+$'
           and thumbnail_path !~ '\.\.'),
  -- un recurso publicado debe ser accesible: archivo, enlace externo o DOI
  constraint educational_resources_published_has_content
    check (status <> 'published' or storage_path is not null or external_url is not null or doi is not null),
  constraint educational_resources_published_at_check
    check (status <> 'published' or published_at is not null)
);

create unique index if not exists educational_resources_slug_key
  on public.educational_resources (slug);

-- Listado público: published por categoría y fecha.
create index if not exists educational_resources_status_category_idx
  on public.educational_resources (status, category, published_at desc);

-- Filtro por etiqueta (tags @> '{x}').
create index if not exists educational_resources_tags_gin_idx
  on public.educational_resources using gin (tags);

-- DOI único cuando existe (evita registrar dos veces el mismo artículo).
create unique index if not exists educational_resources_doi_key
  on public.educational_resources (lower(doi)) where doi is not null;

comment on table public.educational_resources is
  'Catálogo de recursos educativos. Acceso solo vía backend (service_role). Público: únicamente published.';

-- search_text (título + descripción + autores + etiquetas) y updated_at mantenidos por trigger.
create or replace function public.educational_resources_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.search_text := lower(
    coalesce(new.title, '') || ' ' || coalesce(new.description, '') || ' ' ||
    array_to_string(new.authors, ' ') || ' ' || array_to_string(new.tags, ' ')
  );
  new.updated_at := now();
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists educational_resources_before_write on public.educational_resources;
create trigger educational_resources_before_write
  before insert or update on public.educational_resources
  for each row execute function public.educational_resources_before_write();

-- ------------------------------------------------------------
-- 3. RLS de las tablas nuevas (solo backend)
-- ------------------------------------------------------------
alter table public.educational_resources enable row level security;
alter table public.content_admins enable row level security;

revoke all on public.educational_resources
from public, anon, authenticated, service_role;

revoke all on public.content_admins
from public, anon, authenticated, service_role;

grant select, insert, update, delete
on public.educational_resources
to service_role;

grant select
on public.content_admins
to service_role;

-- Políticas explícitas de denegación: dejan por escrito que el acceso directo no existe.
-- (service_role omite RLS; la autorización real la hace FastAPI.)
drop policy if exists educational_resources_no_direct_access on public.educational_resources;
create policy educational_resources_no_direct_access
  on public.educational_resources
  for all to anon, authenticated
  using (false) with check (false);

drop policy if exists content_admins_no_direct_access on public.content_admins;
create policy content_admins_no_direct_access
  on public.content_admins
  for all to anon, authenticated
  using (false) with check (false);

-- ------------------------------------------------------------
-- 4. STORAGE: bucket privado 'educational-resources'
-- Límite 50 MB por objeto (videos). El plan de Supabase puede imponer un límite global menor
-- (50 MB en el plan gratuito): ver docs/EDUCATIONAL_LIBRARY_AND_DEMO.md.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'educational-resources',
  'educational-resources',
  false,
  52428800,
  array[
    'application/pdf',
    'video/mp4',
    'video/webm',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/png',
    'image/jpeg',
    'image/webp'
  ]
)
on conflict (id) do nothing;

-- Política RESTRICTIVA limitada a este bucket: ninguna política permisiva (presente o futura)
-- puede dar acceso directo a anon/authenticated sobre sus objetos. No afecta a otros buckets
-- (la condición es verdadera para ellos). service_role omite RLS y es quien firma las URLs.
drop policy if exists educational_resources_bucket_backend_only on storage.objects;
create policy educational_resources_bucket_backend_only
  on storage.objects
  as restrictive
  for all to anon, authenticated
  using (bucket_id <> 'educational-resources')
  with check (bucket_id <> 'educational-resources');

commit;
