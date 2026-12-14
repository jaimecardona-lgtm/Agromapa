import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { SiteHeader } from '@/components/shell/SiteHeader';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { navigateTo } from '@/components/public/publicRoutes';
import { errorDetail } from '@/services/identity';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  CATEGORY_SINGULAR,
  formatBytes,
  resourcesApi,
  uploadToSignedUrl,
  type ResourceAdmin,
  type ResourceCategory,
  type ResourceInput,
  type ResourceStatus,
} from '@/services/resources';
import { ResourceCard } from './ResourceCard';
import { resourcePath } from './resourceRoutes';
import '../../styles/Resources.css';

const STATUS_LABELS: Record<ResourceStatus, string> = { draft: 'Borrador', published: 'Publicado', archived: 'Archivado' };

const FILE_HINT: Record<ResourceCategory, string> = {
  video: 'MP4 o WebM · hasta 500 MB',
  document: 'PDF · hasta 50 MB',
  guide: 'PDF · hasta 50 MB',
  template: 'XLSX, DOCX o CSV · hasta 10 MB',
  scientific_article: 'PDF autorizado · hasta 50 MB (o usa DOI/enlace)',
};
const FILE_ACCEPT: Record<ResourceCategory, string> = {
  video: '.mp4,.webm',
  document: '.pdf',
  guide: '.pdf',
  template: '.xlsx,.docx,.csv',
  scientific_article: '.pdf',
};
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

function mimeFor(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? file.type;
}

interface FormState {
  title: string;
  description: string;
  category: ResourceCategory;
  tags: string;
  authors: string;
  year: string;
  venue: string;
  doi: string;
  externalUrl: string;
}

const EMPTY_FORM: FormState = {
  title: '', description: '', category: 'guide', tags: '', authors: '', year: '', venue: '', doi: '', externalUrl: '',
};

function formFrom(resource: ResourceAdmin): FormState {
  return {
    title: resource.title,
    description: resource.description,
    category: resource.category,
    tags: resource.tags.join(', '),
    authors: resource.authors.join('\n'),
    year: resource.publication_year ? String(resource.publication_year) : '',
    venue: resource.venue ?? '',
    doi: resource.doi ?? '',
    externalUrl: resource.external_url ?? '',
  };
}

function inputFrom(form: FormState): ResourceInput {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    category: form.category,
    tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
    authors: form.authors.split('\n').map((t) => t.trim()).filter(Boolean),
    publication_year: form.year.trim() ? Number(form.year) : null,
    venue: form.venue.trim() || null,
    doi: form.doi.trim() || null,
    external_url: form.externalUrl.trim() || null,
  };
}

// ------------------------------------------------------------------ editor

function UploadPanel({
  resource, kind, onUpdated,
}: { resource: ResourceAdmin; kind: 'file' | 'thumbnail'; onUpdated: (r: ResourceAdmin) => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [phase, setPhase] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const isThumb = kind === 'thumbnail';
  const present = isThumb ? resource.has_thumbnail : resource.has_file;

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setProgress(0);
    setPhase('Preparando…');
    abort.current = new AbortController();
    try {
      const { data: upload } = await resourcesApi.admin.uploadUrl(resource.id, {
        kind, filename: file.name, content_type: mimeFor(file), size: file.size,
      });
      setPhase('Subiendo…');
      await uploadToSignedUrl({ ...upload, content_type: mimeFor(file) }, file, setProgress, abort.current.signal);
      setPhase('Verificando contenido…');
      const { data: updated } = await resourcesApi.admin.uploadComplete(resource.id, {
        kind, path: upload.path, original_filename: file.name,
      });
      onUpdated(updated);
      setPhase('Listo');
    } catch (err) {
      setError(errorDetail(err, (err as Error).message || 'La subida falló.'));
      setPhase('');
    } finally {
      setProgress(null);
      abort.current = null;
    }
  }

  return (
    <div className="adm-upload rc-card">
      <strong>{isThumb ? 'Miniatura' : 'Archivo principal'}</strong>
      <span className="adm-row-meta">
        {isThumb ? 'PNG, JPG o WebP · hasta 2 MB' : FILE_HINT[resource.category]}
      </span>
      {present && (
        <span className="adm-row-meta">
          ✔ Cargado{!isThumb && resource.original_filename ? `: ${resource.original_filename}` : ''}
          {!isThumb && resource.file_size_bytes ? ` · ${formatBytes(resource.file_size_bytes)}` : ''}
        </span>
      )}
      {resource.status === 'published' && !isThumb && present && (
        <span className="adm-row-meta">Reemplazar sustituye el archivo publicado.</span>
      )}
      <input
        className="rc-input"
        type="file"
        aria-label={isThumb ? 'Subir miniatura' : 'Subir archivo'}
        accept={isThumb ? '.png,.jpg,.jpeg,.webp' : FILE_ACCEPT[resource.category]}
        disabled={progress !== null}
        onChange={(event) => {
          void onPick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {progress !== null && (
        <>
          <div className="adm-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <span className="adm-row-meta">{phase} {Math.round(progress * 100)}%</span>
          <button type="button" className="rc-btn rc-btn-ghost rc-btn-sm" onClick={() => abort.current?.abort()}>
            Cancelar
          </button>
        </>
      )}
      {progress === null && phase === 'Listo' && <span className="adm-row-meta">✔ Archivo verificado y registrado.</span>}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </div>
  );
}

function Editor({ initial, onBack }: { initial: ResourceAdmin | null; onBack: () => void }) {
  const [resource, setResource] = useState<ResourceAdmin | null>(initial);
  const [form, setForm] = useState<FormState>(initial ? formFrom(initial) : EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (key: keyof FormState, value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = resource
        ? await resourcesApi.admin.update(resource.id, inputFrom(form))
        : await resourcesApi.admin.create(inputFrom(form));
      setResource(res.data);
      setForm(formFrom(res.data));
      setMessage({ ok: true, text: resource ? 'Cambios guardados.' : 'Recurso creado como borrador. Ahora puedes cargar archivos.' });
    } catch (err) {
      setMessage({ ok: false, text: errorDetail(err, 'No se pudo guardar.') });
    } finally {
      setSaving(false);
    }
  }

  async function change(action: 'publish' | 'unpublish' | 'archive') {
    if (!resource) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await resourcesApi.admin[action](resource.id);
      setResource(res.data);
      setMessage({ ok: true, text: `Estado: ${STATUS_LABELS[res.data.status]}.` });
    } catch (err) {
      setMessage({ ok: false, text: errorDetail(err, 'No se pudo cambiar el estado.') });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" className="rc-btn rc-btn-ghost rc-btn-sm" onClick={onBack} style={{ alignSelf: 'flex-start' }}>
        ← Volver al listado
      </button>
      <form className="rc-card adm-form" onSubmit={save} aria-label="Datos del recurso">
        <label className="rc-field adm-wide">
          <span>Título</span>
          <input className="rc-input" required minLength={3} maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} />
        </label>
        <label className="rc-field">
          <span>Categoría</span>
          <select
            className="rc-select"
            value={form.category}
            disabled={Boolean(resource?.has_file || resource?.has_thumbnail)}
            onChange={(e) => set('category', e.target.value)}
          >
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>{CATEGORY_SINGULAR[c]}</option>
            ))}
          </select>
        </label>
        <label className="rc-field">
          <span>Año</span>
          <input className="rc-input" type="number" min={1900} max={2100} value={form.year} onChange={(e) => set('year', e.target.value)} />
        </label>
        <label className="rc-field adm-wide">
          <span>Descripción</span>
          <textarea className="rc-textarea" maxLength={4000} value={form.description} onChange={(e) => set('description', e.target.value)} />
        </label>
        <label className="rc-field">
          <span>Etiquetas (separadas por coma)</span>
          <input className="rc-input" value={form.tags} onChange={(e) => set('tags', e.target.value)} />
        </label>
        <label className="rc-field">
          <span>Autores (uno por línea)</span>
          <textarea className="rc-textarea" style={{ minHeight: 70 }} value={form.authors} onChange={(e) => set('authors', e.target.value)} />
        </label>
        <label className="rc-field">
          <span>Congreso / revista</span>
          <input className="rc-input" value={form.venue} onChange={(e) => set('venue', e.target.value)} />
        </label>
        <label className="rc-field">
          <span>DOI</span>
          <input className="rc-input" placeholder="10.xxxx/xxxxx" value={form.doi} onChange={(e) => set('doi', e.target.value)} />
        </label>
        <label className="rc-field adm-wide">
          <span>Enlace externo autorizado (https)</span>
          <input className="rc-input" type="url" placeholder="https://…" value={form.externalUrl} onChange={(e) => set('externalUrl', e.target.value)} />
        </label>
        <div className="adm-wide" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="submit" className="rc-btn" disabled={saving}>{resource ? 'Guardar cambios' : 'Crear borrador'}</button>
          {message && <span role="status" className={message.ok ? 'auth-notice' : 'auth-error'}>{message.text}</span>}
        </div>
      </form>

      {resource && (
        <>
          <section className="adm-uploads" aria-label="Archivos">
            <UploadPanel resource={resource} kind="file" onUpdated={setResource} />
            <UploadPanel resource={resource} kind="thumbnail" onUpdated={setResource} />
          </section>

          <section className="rc-card" style={{ padding: 16, display: 'grid', gap: 12 }} aria-label="Publicación">
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`rc-badge adm-status-${resource.status}`}>{STATUS_LABELS[resource.status]}</span>
              {resource.has_file && <span className="adm-row-meta">{resource.mime_type} · {formatBytes(resource.file_size_bytes)}</span>}
            </div>
            {resource.readiness.length > 0 && resource.status !== 'published' && (
              <ul className="adm-problems" aria-label="Pendientes para publicar">
                {resource.readiness.map((p) => <li key={p}>{p}</li>)}
              </ul>
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {resource.status !== 'published' && (
                <button type="button" className="rc-btn" disabled={saving || resource.readiness.length > 0} onClick={() => change('publish')}>
                  Publicar
                </button>
              )}
              {resource.status === 'published' && (
                <>
                  <button type="button" className="rc-btn rc-btn-ghost" disabled={saving} onClick={() => change('unpublish')}>
                    Despublicar
                  </button>
                  <button type="button" className="rc-btn rc-btn-ghost" onClick={() => navigateTo(resourcePath(resource.slug))}>
                    Ver en la biblioteca
                  </button>
                </>
              )}
              {resource.status !== 'archived' && (
                <button type="button" className="rc-btn rc-btn-danger" disabled={saving} onClick={() => change('archive')}>
                  Archivar
                </button>
              )}
            </div>
          </section>

          <section aria-label="Previsualización">
            <h2 style={{ margin: '0 0 10px' }}>Previsualización</h2>
            <ul className="res-grid" style={{ gridTemplateColumns: 'minmax(0, 380px)' }}>
              <ResourceCard resource={resource} onOpen={() => undefined} />
            </ul>
            <p className="adm-row-meta">Así se verá la tarjeta en la biblioteca (solo si está publicada).</p>
          </section>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ página

export function ResourcesAdminPage() {
  const { status } = useAuth();
  const [access, setAccess] = useState<'checking' | 'denied' | 'ok'>('checking');
  const [rows, setRows] = useState<ResourceAdmin[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState({ status: '', category: '', q: '' });
  const [editing, setEditing] = useState<ResourceAdmin | 'new' | null>(null);

  useEffect(() => {
    if (status === 'loading') return;
    if (status !== 'authenticated') {
      setAccess('denied');
      return;
    }
    resourcesApi.admin
      .me()
      .then((res) => setAccess(res.data.is_content_admin ? 'ok' : 'denied'))
      .catch(() => setAccess('denied'));
  }, [status]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await resourcesApi.admin.list({ ...filter, page_size: 100 });
      setRows(res.data.data);
      setCounts(res.data.counts);
    } catch (err) {
      setError(errorDetail(err, 'No se pudo cargar el listado.'));
    }
  }, [filter]);

  useEffect(() => {
    if (access === 'ok' && editing === null) void load();
  }, [access, editing, load]);

  return (
    <div className="rc-page">
      <SiteHeader active="admin" tag="Administración de contenido" />
      <Breadcrumbs items={[{ label: 'Inicio', href: '/' }, { label: 'Recursos', href: '/recursos' }, { label: 'Administrar' }]} />
      <main className="rc-main">
        <section className="rc-hero">
          <h1>Administrar recursos</h1>
          <p>Crea, edita, publica y archiva los materiales de la biblioteca educativa.</p>
        </section>

        {access === 'checking' && <div className="rc-skeleton" style={{ height: 160 }} aria-label="Verificando permisos" />}
        {access === 'denied' && (
          <div className="rc-state rc-state-error" role="alert">
            <h3>Acceso restringido</h3>
            <p>
              {status === 'authenticated'
                ? 'Tu cuenta no tiene permisos de administración de contenido.'
                : 'Inicia sesión con una cuenta autorizada para administrar contenido.'}
            </p>
            <button type="button" className="rc-btn" onClick={() => navigateTo('/recursos')}>Ir a la biblioteca</button>
          </div>
        )}

        {access === 'ok' && editing !== null && (
          <Editor initial={editing === 'new' ? null : editing} onBack={() => setEditing(null)} />
        )}

        {access === 'ok' && editing === null && (
          <>
            <div className="adm-toolbar">
              <label className="rc-field">
                <span>Buscar</span>
                <input className="rc-input" type="search" value={filter.q} onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))} />
              </label>
              <label className="rc-field">
                <span>Estado</span>
                <select className="rc-select" value={filter.status} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value }))}>
                  <option value="">Todos</option>
                  {(Object.keys(STATUS_LABELS) as ResourceStatus[]).map((s) => (
                    <option key={s} value={s}>{STATUS_LABELS[s]} ({counts[s] ?? 0})</option>
                  ))}
                </select>
              </label>
              <label className="rc-field">
                <span>Categoría</span>
                <select className="rc-select" value={filter.category} onChange={(e) => setFilter((f) => ({ ...f, category: e.target.value }))}>
                  <option value="">Todas</option>
                  {CATEGORY_ORDER.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
                </select>
              </label>
              <button type="button" className="rc-btn" onClick={() => setEditing('new')}>+ Nuevo recurso</button>
            </div>
            {error && <p className="auth-error" role="alert">{error}</p>}
            {rows === null && !error && <div className="rc-skeleton" style={{ height: 120 }} />}
            {rows !== null && rows.length === 0 && (
              <div className="rc-state"><h3>Sin recursos</h3><p>Crea el primero con “Nuevo recurso”.</p></div>
            )}
            <ul className="adm-list">
              {rows?.map((r) => (
                <li key={r.id} className="rc-card adm-row">
                  <div className="adm-row-main">
                    <strong>{r.title}</strong>
                    <span className="adm-row-meta">
                      {CATEGORY_SINGULAR[r.category]} · {r.has_file ? formatBytes(r.file_size_bytes) : r.doi ? 'DOI' : r.external_url ? 'Enlace' : 'Sin archivo'}
                    </span>
                  </div>
                  <span className={`rc-badge adm-status-${r.status}`}>{STATUS_LABELS[r.status]}</span>
                  <button type="button" className="rc-btn rc-btn-ghost rc-btn-sm" onClick={() => setEditing(r)}>Editar</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
