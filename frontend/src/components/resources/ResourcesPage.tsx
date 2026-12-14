import { useEffect, useRef, useState } from 'react';
import { SiteHeader } from '@/components/shell/SiteHeader';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { errorDetail } from '@/services/identity';
import {
  CATEGORY_ICONS,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  resourcesApi,
  type ResourceListResponse,
} from '@/services/resources';
import { ResourceCard } from './ResourceCard';
import {
  rememberResourcesSearch,
  resourceFiltersFromSearch,
  resourceSearchFromFilters,
  type ResourceFilters,
} from './resourceRoutes';
import '../../styles/Resources.css';

const PAGE_SIZE = 9;

function Skeletons() {
  return (
    <ul className="res-grid" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="res-card rc-card res-skel">
          <div className="rc-skeleton res-skel-img" />
          <div className="res-card-body">
            <div className="rc-skeleton res-skel-line" style={{ width: '40%' }} />
            <div className="rc-skeleton res-skel-line" style={{ width: '85%', height: 20 }} />
            <div className="rc-skeleton res-skel-line" style={{ width: '100%' }} />
            <div className="rc-skeleton res-skel-line" style={{ width: '70%' }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Biblioteca educativa: catálogo dinámico (solo contenido publicado), buscador y filtros combinables. */
export function ResourcesPage() {
  const [filters, setFilters] = useState<ResourceFilters>(() => resourceFiltersFromSearch(window.location.search));
  const [searchText, setSearchText] = useState(filters.q);
  const [data, setData] = useState<ResourceListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const firstRun = useRef(true);

  // Pausa corta al escribir para no pedir en cada tecla; reinicia a la página 1.
  useEffect(() => {
    if (searchText === filters.q) return undefined;
    const timer = window.setTimeout(() => setFilters((f) => ({ ...f, q: searchText.trim(), page: 1 })), 300);
    return () => window.clearTimeout(timer);
  }, [searchText, filters.q]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    if (!firstRun.current) setData((current) => (current ? { ...current } : current));
    firstRun.current = false;
    resourcesApi
      .list({ q: filters.q, category: filters.category, tag: filters.tag, page: filters.page, page_size: PAGE_SIZE })
      .then((res) => {
        if (!cancelled) setData(res.data);
      })
      .catch((err) => {
        if (!cancelled) setError(errorDetail(err, 'No pudimos cargar la biblioteca. Intenta de nuevo.'));
      });
    return () => {
      cancelled = true;
    };
  }, [filters.q, filters.category, filters.tag, filters.page, reloadKey]);

  // La URL refleja los filtros (compartible, sobrevive a F5) y se recuerda para volver desde el detalle.
  useEffect(() => {
    const search = resourceSearchFromFilters(filters);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${search}`);
    rememberResourcesSearch(search);
  }, [filters]);

  const totalAll = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;
  const pages = data ? Math.max(Math.ceil(data.total / data.page_size), 1) : 1;
  const hasFilters = Boolean(filters.q || filters.category || filters.tag);

  function clearAll() {
    setSearchText('');
    setFilters({ q: '', category: '', tag: '', page: 1 });
  }

  return (
    <div className="rc-page">
      <SiteHeader active="resources" tag="Biblioteca educativa" />
      <Breadcrumbs items={[{ label: 'Inicio', href: '/' }, { label: 'Recursos educativos' }]} />
      <main className="rc-main">
        <section className="rc-hero" aria-labelledby="res-title">
          <h1 id="res-title">Recursos educativos</h1>
          <p>Videos, guías, plantillas y artículos para profundizar en biodiversidad, territorio y bioeconomía.</p>
        </section>

        <section className="res-controls" aria-label="Buscar y filtrar">
          <label className="rc-field res-search">
            <span className="rc-visually-hidden">Buscar</span>
            <input
              className="rc-input"
              type="search"
              placeholder="Buscar por título, descripción, autor o etiqueta"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
            />
          </label>
          <div className="res-chips" role="group" aria-label="Categorías">
            <button
              type="button"
              className="rc-chip"
              aria-pressed={!filters.category}
              onClick={() => setFilters((f) => ({ ...f, category: '', page: 1 }))}
            >
              Todos {data && <span className="rc-count">{totalAll}</span>}
            </button>
            {CATEGORY_ORDER.map((category) => (
              <button
                key={category}
                type="button"
                className="rc-chip"
                aria-pressed={filters.category === category}
                onClick={() => setFilters((f) => ({ ...f, category: f.category === category ? '' : category, page: 1 }))}
              >
                {CATEGORY_ICONS[category]} {CATEGORY_LABELS[category]}{' '}
                {data && <span className="rc-count">{data.counts[category] ?? 0}</span>}
              </button>
            ))}
          </div>
          {data && data.tags.length > 0 && (
            <div className="res-chips" role="group" aria-label="Etiquetas">
              {data.tags.slice(0, 10).map(({ tag, count }) => (
                <button
                  key={tag}
                  type="button"
                  className="rc-chip res-tagchip"
                  aria-pressed={filters.tag === tag}
                  onClick={() => setFilters((f) => ({ ...f, tag: f.tag === tag ? '' : tag, page: 1 }))}
                >
                  #{tag} <span className="rc-count">{count}</span>
                </button>
              ))}
            </div>
          )}
          <div className="res-status-row">
            <p className="res-count" aria-live="polite">
              {data ? `${data.total} ${data.total === 1 ? 'recurso' : 'recursos'}` : error ? '' : 'Cargando…'}
            </p>
            {hasFilters && (
              <button type="button" className="rc-btn rc-btn-ghost rc-btn-sm" onClick={clearAll}>
                Limpiar filtros
              </button>
            )}
          </div>
        </section>

        {error && (
          <div className="rc-state rc-state-error" role="alert">
            <h3>No pudimos cargar la biblioteca</h3>
            <p>{error}</p>
            <button type="button" className="rc-btn" onClick={() => setReloadKey((k) => k + 1)}>
              Reintentar
            </button>
          </div>
        )}
        {!data && !error && <Skeletons />}
        {data && data.total === 0 && !error && (
          <div className="rc-state">
            <h3>{hasFilters ? 'Sin resultados con estos filtros' : 'Aún no hay recursos publicados'}</h3>
            <p>
              {hasFilters
                ? 'Prueba con otra búsqueda o limpia los filtros.'
                : 'Estamos preparando materiales. Vuelve pronto.'}
            </p>
            {hasFilters && (
              <button type="button" className="rc-btn rc-btn-ghost" onClick={clearAll}>
                Limpiar filtros
              </button>
            )}
          </div>
        )}
        {data && data.total > 0 && (
          <>
            <ul className="res-grid">
              {data.data.map((resource) => (
                <ResourceCard
                  key={resource.slug}
                  resource={resource}
                  onOpen={() => rememberResourcesSearch(resourceSearchFromFilters(filters))}
                />
              ))}
            </ul>
            {pages > 1 && (
              <nav className="rc-pager" aria-label="Paginación">
                <button
                  type="button"
                  className="rc-btn rc-btn-ghost rc-btn-sm"
                  disabled={filters.page <= 1}
                  onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
                >
                  ← Anterior
                </button>
                <span>
                  Página {data.page} de {pages}
                </span>
                <button
                  type="button"
                  className="rc-btn rc-btn-ghost rc-btn-sm"
                  disabled={filters.page >= pages}
                  onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
                >
                  Siguiente →
                </button>
              </nav>
            )}
          </>
        )}
      </main>
    </div>
  );
}
