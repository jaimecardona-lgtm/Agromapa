// Rutas de la biblioteca. Sin router: se distingue por pathname (igual que el resto de la app).
export const RESOURCES_PATH = '/recursos';
export const ADMIN_RESOURCES_PATH = '/admin/recursos';
const DETAIL_PREFIX = `${RESOURCES_PATH}/`;
const LAST_SEARCH_KEY = 'raices-resources-search';

function normalize(pathname: string): string {
  return pathname.replace(/\/+$/, '');
}

export function isResourcesPath(pathname: string): boolean {
  const p = normalize(pathname);
  return p === RESOURCES_PATH || p.startsWith(DETAIL_PREFIX);
}

export function isAdminResourcesPath(pathname: string): boolean {
  return normalize(pathname) === ADMIN_RESOURCES_PATH;
}

export function parseResourceSlug(pathname: string): string | null {
  const p = normalize(pathname);
  if (!p.startsWith(DETAIL_PREFIX)) return null;
  const slug = decodeURIComponent(p.slice(DETAIL_PREFIX.length));
  return slug.length > 0 ? slug : null;
}

export function resourcePath(slug: string): string {
  return `${DETAIL_PREFIX}${encodeURIComponent(slug)}`;
}

export interface ResourceFilters {
  q: string;
  category: string;
  tag: string;
  page: number;
}

export function resourceFiltersFromSearch(search: string): ResourceFilters {
  const params = new URLSearchParams(search);
  const page = Number(params.get('pagina'));
  return {
    q: (params.get('q') ?? '').trim(),
    category: (params.get('categoria') ?? '').trim(),
    tag: (params.get('etiqueta') ?? '').trim(),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function resourceSearchFromFilters(filters: ResourceFilters): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.category) params.set('categoria', filters.category);
  if (filters.tag) params.set('etiqueta', filters.tag);
  if (filters.page > 1) params.set('pagina', String(filters.page));
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** Recuerda la búsqueda para volver desde el detalle con los mismos filtros. */
export function rememberResourcesSearch(search: string): void {
  try {
    window.sessionStorage.setItem(LAST_SEARCH_KEY, search);
  } catch {
    // sin sessionStorage el regreso muestra la biblioteca sin filtros
  }
}

export function lastResourcesPath(): string {
  try {
    const stored = window.sessionStorage.getItem(LAST_SEARCH_KEY) ?? '';
    return stored.startsWith('?') ? `${RESOURCES_PATH}${stored}` : RESOURCES_PATH;
  } catch {
    return RESOURCES_PATH;
  }
}
