import { useEffect, useState } from 'react';
import { SiteHeader } from '@/components/shell/SiteHeader';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { navigateTo } from '@/components/public/publicRoutes';
import { errorDetail } from '@/services/identity';
import {
  CATEGORY_ICONS,
  CATEGORY_LABELS,
  CATEGORY_SINGULAR,
  formatBytes,
  resourcesApi,
  type ResourcePublic,
} from '@/services/resources';
import { ResourceThumb } from './ResourceCard';
import { lastResourcesPath } from './resourceRoutes';
import '../../styles/Resources.css';

/** Detalle de un recurso PUBLICADO. Un borrador o archivado responde 404 (no se distingue de inexistente). */
export function ResourceDetailPage({ slug }: { slug: string }) {
  const [resource, setResource] = useState<ResourcePublic | null>(null);
  const [error, setError] = useState<{ notFound: boolean; message: string } | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setResource(null);
    setError(null);
    setFileUrl(null);
    resourcesApi
      .get(slug)
      .then((res) => {
        if (!cancelled) setResource(res.data);
      })
      .catch((err) => {
        if (cancelled) return;
        const notFound = (err as { response?: { status?: number } }).response?.status === 404;
        setError({ notFound, message: notFound ? 'Este recurso no está disponible.' : errorDetail(err, 'No pudimos cargar el recurso.') });
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Video/PDF/imagen: la URL firmada se pide al abrir el detalle (vence en 30 min; ver "Reintentar" si caduca).
  useEffect(() => {
    if (!resource?.has_file || !['video', 'pdf'].includes(resource.file_kind ?? '')) return undefined;
    let cancelled = false;
    resourcesApi
      .fileLink(resource.slug)
      .then((res) => {
        if (!cancelled) setFileUrl(res.data.url);
      })
      .catch((err) => {
        if (!cancelled) setFileError(errorDetail(err, 'No pudimos preparar el archivo.'));
      });
    return () => {
      cancelled = true;
    };
  }, [resource]);

  async function download() {
    if (!resource) return;
    setBusy(true);
    setFileError(null);
    try {
      const res = await resourcesApi.fileLink(resource.slug, true);
      window.location.assign(res.data.url);
    } catch (err) {
      setFileError(errorDetail(err, 'No pudimos preparar la descarga.'));
    } finally {
      setBusy(false);
    }
  }

  const back = lastResourcesPath();
  const crumbs = [
    { label: 'Inicio', href: '/' },
    { label: 'Recursos', href: back },
    ...(resource ? [{ label: CATEGORY_LABELS[resource.category], href: `/recursos?categoria=${resource.category}` }] : []),
    { label: resource?.title ?? 'Recurso' },
  ];

  return (
    <div className="rc-page">
      <SiteHeader active="resources" tag="Biblioteca educativa" />
      <Breadcrumbs items={crumbs} />
      <main className="rc-main res-detail">
        <button type="button" className="rc-btn rc-btn-ghost rc-btn-sm res-back" onClick={() => navigateTo(back)}>
          ← Volver a la biblioteca
        </button>

        {error && (
          <div className="rc-state rc-state-error" role="alert">
            <h3>{error.notFound ? 'Recurso no disponible' : 'Error al cargar'}</h3>
            <p>{error.message}</p>
            <button type="button" className="rc-btn" onClick={() => navigateTo(back)}>
              Ir a la biblioteca
            </button>
          </div>
        )}
        {!resource && !error && <div className="rc-skeleton" style={{ height: 320 }} aria-label="Cargando recurso" />}

        {resource && (
          <article className="rc-card res-detail-card">
            <header className="res-detail-head">
              <ResourceThumb resource={resource} large />
              <div>
                <div className="res-card-meta">
                  <span className="rc-badge">{CATEGORY_ICONS[resource.category]} {CATEGORY_SINGULAR[resource.category]}</span>
                  {resource.publication_year && <span className="rc-badge rc-badge-soft">{resource.publication_year}</span>}
                  {resource.has_file && resource.file_size_bytes && (
                    <span className="rc-badge rc-badge-soft">{formatBytes(resource.file_size_bytes)}</span>
                  )}
                </div>
                <h1>{resource.title}</h1>
                {resource.authors.length > 0 && <p className="res-authors">{resource.authors.join(' · ')}</p>}
                {resource.venue && <p className="res-venue">{resource.venue}</p>}
              </div>
            </header>

            <p className="res-detail-desc">{resource.description}</p>

            {resource.file_kind === 'video' && fileUrl && (
              // preload=metadata: no descarga el video completo; se reproduce directo desde Storage.
              <video className="res-video" controls preload="metadata" src={fileUrl}>
                Tu navegador no puede reproducir este video.
              </video>
            )}
            {resource.file_kind === 'pdf' && fileUrl && (
              <iframe className="res-pdf" title={`Vista previa: ${resource.title}`} src={fileUrl} referrerPolicy="no-referrer" />
            )}
            {fileError && (
              <p className="auth-error" role="alert">
                {fileError}
              </p>
            )}

            <div className="res-actions">
              {resource.has_file && (
                <button type="button" className="rc-btn" onClick={download} disabled={busy}>
                  ⬇ {busy ? 'Preparando…' : 'Descargar'}
                </button>
              )}
              {resource.doi_url && (
                <a className="rc-btn rc-btn-ghost" href={resource.doi_url} target="_blank" rel="noopener noreferrer">
                  Ver publicación (DOI)
                </a>
              )}
              {resource.external_url && (
                <a className="rc-btn rc-btn-ghost" href={resource.external_url} target="_blank" rel="noopener noreferrer">
                  Abrir enlace externo ↗
                </a>
              )}
            </div>

            {resource.doi && (
              <dl className="res-refs">
                <div>
                  <dt>DOI</dt>
                  <dd>{resource.doi}</dd>
                </div>
              </dl>
            )}
            {resource.tags.length > 0 && (
              <p className="res-tags">
                {resource.tags.map((tag) => (
                  <a
                    key={tag}
                    className="res-tag"
                    href={`/recursos?etiqueta=${encodeURIComponent(tag)}`}
                    onClick={(event) => {
                      event.preventDefault();
                      navigateTo(`/recursos?etiqueta=${encodeURIComponent(tag)}`);
                    }}
                  >
                    #{tag}
                  </a>
                ))}
              </p>
            )}
          </article>
        )}
      </main>
    </div>
  );
}
