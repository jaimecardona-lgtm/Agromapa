// Rutas del mercado y de mensajes. Mismo patrón que publicRoutes.ts: sin router, por pathname.
export const MARKETPLACE_PATH = '/mercado';
export const MESSAGES_PATH = '/mensajes';

const OFFER_PREFIX = `${MARKETPLACE_PATH}/oferta/`;

function normalize(pathname: string): string {
  return pathname.replace(/\/+$/, '');
}

export function isMarketplacePath(pathname: string): boolean {
  const normalized = normalize(pathname);
  return normalized === MARKETPLACE_PATH || normalized.startsWith(OFFER_PREFIX);
}

/** Id de la oferta en /mercado/oferta/{id}, o null si la ruta es la lista. */
export function parseOfferIdFromPath(pathname: string): string | null {
  const normalized = normalize(pathname);
  if (!normalized.startsWith(OFFER_PREFIX)) return null;
  const id = normalized.slice(OFFER_PREFIX.length);
  return id.length > 0 ? id : null;
}

export function offerPath(offerId: string): string {
  return `${OFFER_PREFIX}${offerId}`;
}

const LAST_SEARCH_KEY = 'raices-market-search';

/** Recuerda los filtros del mercado para volver desde el detalle con la misma búsqueda. */
export function rememberMarketSearch(search: string): void {
  try {
    window.sessionStorage.setItem(LAST_SEARCH_KEY, search);
  } catch {
    // sin sessionStorage el regreso muestra el mercado sin filtros
  }
}

/** /mercado con los últimos filtros usados (solo query interna que empiece por "?"). */
export function lastMarketPath(): string {
  try {
    const stored = window.sessionStorage.getItem(LAST_SEARCH_KEY) ?? '';
    return stored.startsWith('?') ? `${MARKETPLACE_PATH}${stored}` : MARKETPLACE_PATH;
  } catch {
    return MARKETPLACE_PATH;
  }
}

export interface MarketUrlFilters {
  crop: string;
  departmentCode: string;
  municipalityCode: string;
  farmId: string;
  producerId: string;
  /** Buscador de texto libre (opcional en la URL). */
  q?: string;
  minQuantity?: string;
  sort?: string;
  onlyAvailableToday?: boolean;
}

const SORTS = ['recent', 'availability', 'price-asc', 'price-desc', 'quantity'];

/** Filtros del mercado desde la URL: /mercado?crop=&department=&municipality=&farm=&producer= */
export function marketFiltersFromSearch(search: string): Partial<MarketUrlFilters> {
  const params = new URLSearchParams(search);
  const read = (key: string) => (params.get(key) ?? '').trim();
  const filters: Partial<MarketUrlFilters> = {
    crop: read('crop'),
    departmentCode: read('department'),
    municipalityCode: read('municipality'),
    farmId: read('farm'),
    producerId: read('producer'),
  };
  // Los filtros nuevos solo aparecen si vienen en la URL (los enlaces antiguos siguen igual).
  if (read('q')) filters.q = read('q').slice(0, 100);
  const minimum = read('min');
  if (minimum !== '' && Number.isFinite(Number(minimum))) filters.minQuantity = minimum;
  if (SORTS.includes(read('sort'))) filters.sort = read('sort');
  if (read('todas') === '1') filters.onlyAvailableToday = false;
  return filters;
}

/** Query string con solo los filtros activos; cadena vacía si no hay ninguno. */
export function marketSearchFromFilters(filters: MarketUrlFilters): string {
  const params = new URLSearchParams();
  if (filters.crop.trim()) params.set('crop', filters.crop.trim());
  if (filters.departmentCode) params.set('department', filters.departmentCode);
  if (filters.municipalityCode) params.set('municipality', filters.municipalityCode);
  if (filters.farmId) params.set('farm', filters.farmId);
  if (filters.producerId) params.set('producer', filters.producerId);
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.minQuantity?.trim()) params.set('min', filters.minQuantity.trim());
  if (filters.sort && filters.sort !== 'recent') params.set('sort', filters.sort);
  if (filters.onlyAvailableToday === false) params.set('todas', '1');
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function isMessagesPath(pathname: string): boolean {
  return normalize(pathname) === MESSAGES_PATH;
}

/** /mensajes?c={conversationId} abre directamente una conversación. */
export function messagesPath(conversationId?: string): string {
  return conversationId ? `${MESSAGES_PATH}?c=${encodeURIComponent(conversationId)}` : MESSAGES_PATH;
}
