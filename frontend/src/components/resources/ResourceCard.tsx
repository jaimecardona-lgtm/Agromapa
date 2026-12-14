import { navigateTo } from '@/components/public/publicRoutes';
import { CATEGORY_ICONS, CATEGORY_SINGULAR, formatBytes, type ResourcePublic } from '@/services/resources';
import { resourcePath } from './resourceRoutes';

/** Miniatura real si existe; si no, un bloque con el ícono de la categoría (nunca una imagen inventada). */
export function ResourceThumb({ resource, large = false }: { resource: ResourcePublic; large?: boolean }) {
  return resource.thumbnail_url ? (
    <img
      className={`res-thumb ${large ? 'res-thumb-lg' : ''}`}
      src={resource.thumbnail_url}
      alt=""
      loading="lazy"
      decoding="async"
    />
  ) : (
    <div className={`res-thumb res-thumb-fallback res-cat-${resource.category} ${large ? 'res-thumb-lg' : ''}`} aria-hidden="true">
      <span>{CATEGORY_ICONS[resource.category]}</span>
    </div>
  );
}

export function ResourceCard({ resource, onOpen }: { resource: ResourcePublic; onOpen?: () => void }) {
  const size = formatBytes(resource.file_size_bytes);
  return (
    <li className="res-card rc-card">
      <a
        className="res-card-link"
        href={resourcePath(resource.slug)}
        onClick={(event) => {
          event.preventDefault();
          onOpen?.();
          navigateTo(resourcePath(resource.slug));
        }}
      >
        <ResourceThumb resource={resource} />
        <div className="res-card-body">
          <div className="res-card-meta">
            <span className="rc-badge">{CATEGORY_ICONS[resource.category]} {CATEGORY_SINGULAR[resource.category]}</span>
            {resource.publication_year && <span className="rc-badge rc-badge-soft">{resource.publication_year}</span>}
          </div>
          <h3>{resource.title}</h3>
          {resource.authors.length > 0 && (
            <p className="res-authors">{resource.authors.slice(0, 3).join(', ')}{resource.authors.length > 3 ? ' et al.' : ''}</p>
          )}
          <p className="res-desc">{resource.description}</p>
          <div className="res-card-foot">
            {resource.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="res-tag">#{tag}</span>
            ))}
            <span className="res-card-cta">
              {resource.has_file ? `Ver${size ? ` · ${size}` : ''}` : resource.doi ? 'Ver referencia (DOI)' : 'Ver detalle'} →
            </span>
          </div>
        </div>
      </a>
    </li>
  );
}
