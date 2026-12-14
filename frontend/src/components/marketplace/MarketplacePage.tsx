import { useEffect, useMemo, useState } from 'react';
import { api, type CurrentOffer, type GeoUnit } from '@/services/api';
import { errorDetail } from '@/services/identity';
import { navigateTo } from '@/components/public/publicRoutes';
import { PublicShell } from './PublicShell';
import { marketFiltersFromSearch, marketSearchFromFilters, offerPath, rememberMarketSearch } from './marketplaceRoutes';
import { formatDateOnly, formatPrice, isAvailableToday } from './formatters';
import { formatQuantity } from '@/utils/units';
import { CropImage } from '../operational/CropImage';
import { producerPath } from './producerRoutes';
import { DemoBadge, cleanDemo, isDemoText } from './demo';
import '../../styles/Brand.css';

export type SortOrder = 'recent' | 'availability' | 'price-asc' | 'price-desc' | 'quantity';

export interface MarketFilters {
  /** Texto libre: cultivo, productor, finca o municipio. Se aplica en el cliente. */
  q: string;
  /** Cultivo exacto elegido en la lista. */
  crop: string;
  departmentCode: string;
  municipalityCode: string;
  farmId: string;
  producerId: string;
  minQuantity: string;
  onlyAvailableToday: boolean;
  sort: SortOrder;
}

export const DEFAULT_FILTERS: MarketFilters = {
  q: '',
  crop: '',
  departmentCode: '',
  municipalityCode: '',
  farmId: '',
  producerId: '',
  minQuantity: '',
  onlyAvailableToday: true,
  sort: 'recent',
};

export const PAGE_SIZE = 12;

const SORT_LABELS: Record<SortOrder, string> = {
  recent: 'Más recientes',
  availability: 'Vencen antes',
  'price-asc': 'Precio: menor a mayor',
  'price-desc': 'Precio: mayor a menor',
  quantity: 'Mayor cantidad',
};

function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Filtros y orden que se aplican en el cliente sobre la lista ya cargada. */
export function applyClientFilters(offers: CurrentOffer[], filters: MarketFilters, today = new Date()): CurrentOffer[] {
  const minimum = Number(filters.minQuantity);
  const hasMinimum = filters.minQuantity.trim() !== '' && Number.isFinite(minimum);
  const tokens = fold(filters.q).split(/\s+/).filter(Boolean);
  const crop = fold(filters.crop.trim());

  const filtered = offers.filter((offer) => {
    if (hasMinimum && offer.quantity < minimum) return false;
    if (filters.onlyAvailableToday && !isAvailableToday(offer.available_until, today)) return false;
    if (filters.farmId && offer.farm_id !== filters.farmId) return false;
    if (filters.producerId && offer.producer_id !== filters.producerId) return false;
    if (crop && !fold(offer.crop_name).includes(crop)) return false;
    if (tokens.length > 0) {
      const haystack = fold(
        [offer.crop_name, cleanDemo(offer.producer_name), cleanDemo(offer.farm_name), offer.municipality_name].join(' '),
      );
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });

  const byPrice = (a: CurrentOffer, b: CurrentOffer, direction: 1 | -1) => {
    // Sin precio al final en ambos sentidos.
    if (a.price_per_unit == null && b.price_per_unit == null) return 0;
    if (a.price_per_unit == null) return 1;
    if (b.price_per_unit == null) return -1;
    return (a.price_per_unit - b.price_per_unit) * direction;
  };

  switch (filters.sort) {
    case 'availability':
      // Primero las que vencen antes; sin fecha final al final.
      return [...filtered].sort((a, b) => {
        if (!a.available_until && !b.available_until) return 0;
        if (!a.available_until) return 1;
        if (!b.available_until) return -1;
        return a.available_until.localeCompare(b.available_until);
      });
    case 'price-asc':
      return [...filtered].sort((a, b) => byPrice(a, b, 1));
    case 'price-desc':
      return [...filtered].sort((a, b) => byPrice(a, b, -1));
    case 'quantity':
      return [...filtered].sort((a, b) => b.quantity - a.quantity);
    default:
      return filtered;
  }
}

/** Días hasta el vencimiento (0 = hoy); null si no tiene fecha final. */
function daysLeft(until: string | null | undefined, today = new Date()): number | null {
  if (!until) return null;
  const end = new Date(`${until.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(end.getTime())) return null;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

function Availability({ offer }: { offer: CurrentOffer }) {
  const left = daysLeft(offer.available_until);
  const until = formatDateOnly(offer.available_until);
  if (left !== null && left <= 14) {
    return <span className="rc-badge mk-soon">Vence {left <= 0 ? 'hoy' : `en ${left} ${left === 1 ? 'día' : 'días'}`}</span>;
  }
  return <span className="rc-badge">{until ? `Disponible hasta ${until}` : 'Disponible'}</span>;
}

/** Tarjeta pública. El contacto no aparece aquí: solo en el detalle, y solo si el backend lo entrega. */
function OfferCard({ offer }: { offer: CurrentOffer }) {
  const price = formatPrice(offer.price_per_unit, offer.unit);
  const demo = isDemoText(offer.description) || isDemoText(offer.producer_name);
  const farm = cleanDemo(offer.farm_name);
  const producer = cleanDemo(offer.producer_name);

  return (
    <li className="mk-card rc-card">
      <article aria-label={`${offer.crop_name} en ${farm}`}>
        <div className="mk-card-media" onClick={() => navigateTo(offerPath(offer.id))}>
          <CropImage src={offer.crop_image_url} cropName={offer.crop_name} variant="thumb" />
        </div>
        <div className="mk-card-body">
          <div className="mk-card-badges">
            {demo && <DemoBadge />}
            {offer.producer_verified && <span className="rc-badge">✔ Verificado</span>}
            <Availability offer={offer} />
          </div>
          <h3>{offer.crop_name}</h3>
          <p className="mk-price">
            {price ? <strong>{price}</strong> : <span className="mk-noprice">Precio a convenir</span>}
          </p>
          <p className="market-quantity mk-qty">{formatQuantity(offer.quantity, offer.unit)} disponibles</p>
          <p className="mk-place">📍 {offer.municipality_name}</p>
          <p className="mk-producer">
            {offer.producer_id ? (
              <a
                href={producerPath(offer.producer_id)}
                onClick={(event) => {
                  event.preventDefault();
                  navigateTo(producerPath(offer.producer_id as string));
                }}
              >
                {producer}
              </a>
            ) : (
              producer
            )}
            <span className="mk-farm"> · {farm}</span>
          </p>
          <button type="button" className="rc-btn mk-open" onClick={() => navigateTo(offerPath(offer.id))}>
            Ver oferta
          </button>
        </div>
      </article>
    </li>
  );
}

function CardSkeletons() {
  return (
    <ul className="market-grid" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => (
        <li key={index} className="mk-card rc-card">
          <div className="rc-skeleton" style={{ height: 150, borderRadius: 0 }} />
          <div className="mk-card-body">
            <div className="rc-skeleton" style={{ height: 14, width: '45%' }} />
            <div className="rc-skeleton" style={{ height: 22, width: '70%' }} />
            <div className="rc-skeleton" style={{ height: 16, width: '55%' }} />
            <div className="rc-skeleton" style={{ height: 44, width: '100%', borderRadius: 999 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MarketplacePage() {
  // Los filtros viven en la URL: sobreviven a F5, se comparten y se restauran al volver del detalle.
  const [filters, setFilters] = useState<MarketFilters>(() => ({
    ...DEFAULT_FILTERS,
    ...(marketFiltersFromSearch(window.location.search) as Partial<MarketFilters>),
  }));
  const [departments, setDepartments] = useState<GeoUnit[]>([]);
  const [municipalities, setMunicipalities] = useState<GeoUnit[]>([]);
  const [offers, setOffers] = useState<CurrentOffer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [panelOpen, setPanelOpen] = useState(false);

  // Los selectores solo necesitan nombres y códigos: sin geometría (geometry=false), no 17 MB.
  useEffect(() => {
    let cancelled = false;
    api.territories
      .getDepartments({ geometry: false })
      .then((res) => {
        if (!cancelled) setDepartments(res.data.data ?? []);
      })
      .catch(() => {
        if (!cancelled) setDepartments([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!filters.departmentCode) {
      setMunicipalities([]);
      return undefined;
    }
    api.territories
      .getMunicipalities(filters.departmentCode, { geometry: false })
      .then((res) => {
        if (!cancelled) setMunicipalities(res.data.data ?? []);
      })
      .catch(() => {
        if (!cancelled) setMunicipalities([]);
      });
    return () => {
      cancelled = true;
    };
  }, [filters.departmentCode]);

  // Las ofertas NO se cachean (la vigencia cambia): cada visita las pide al servidor. Solo el territorio
  // se filtra en el servidor; buscador, cultivo, cantidad y orden se aplican al instante en el cliente.
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setOffers(null);
    api.operational.currentOffers
      .list({
        department_code: filters.departmentCode || undefined,
        municipality_code: filters.municipalityCode || undefined,
      })
      .then((res) => {
        if (!cancelled) setOffers(res.data.data ?? []);
      })
      .catch((err) => {
        if (!cancelled) {
          setOffers([]);
          setError(errorDetail(err, 'No pudimos cargar las ofertas. Intenta de nuevo.'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [filters.departmentCode, filters.municipalityCode, reloadKey]);

  const filtered = useMemo(() => (offers ? applyClientFilters(offers, filters) : []), [offers, filters]);
  const visible = filtered.slice(0, visibleCount);

  // Cultivos disponibles para el selector (de las ofertas cargadas).
  const cropOptions = useMemo(
    () => [...new Set((offers ?? []).map((offer) => offer.crop_name))].sort((a, b) => a.localeCompare(b, 'es')),
    [offers],
  );
  const stats = useMemo(() => {
    const list = offers ?? [];
    return {
      offers: list.length,
      producers: new Set(list.map((o) => o.producer_id ?? o.producer_name)).size,
      crops: new Set(list.map((o) => o.crop_name)).size,
    };
  }, [offers]);

  useEffect(() => {
    const search = marketSearchFromFilters(filters);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${search}`);
    rememberMarketSearch(search);
    setVisibleCount(PAGE_SIZE);
  }, [filters]);

  function update<K extends keyof MarketFilters>(key: K, value: MarketFilters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  const activeCount = [
    filters.q.trim(),
    filters.crop,
    filters.departmentCode,
    filters.municipalityCode,
    filters.minQuantity,
    filters.farmId,
    filters.producerId,
    filters.sort !== 'recent' ? 'sort' : '',
    filters.onlyAvailableToday ? '' : 'all',
  ].filter(Boolean).length;

  const departmentName = departments.find((d) => d.dane_code === filters.departmentCode)?.name;

  return (
    <PublicShell tag="Mercado agrícola" active="market" crumbs={[{ label: 'Inicio', href: '/' }, { label: 'Mercado' }]}>
      <section className="rc-hero market-intro" aria-labelledby="market-title">
        <h1 id="market-title">Mercado agrícola</h1>
        <p>
          Ofertas vigentes de fincas y productores de Raíces Conectadas. Explora por producto y territorio, compara
          precios y revisa el perfil de cada productor.
        </p>
        {offers && offers.length > 0 && (
          <ul className="mk-stats" aria-label="Resumen del mercado">
            <li><strong>{stats.offers}</strong> ofertas</li>
            <li><strong>{stats.producers}</strong> productores</li>
            <li><strong>{stats.crops}</strong> productos</li>
          </ul>
        )}
      </section>

      {(filters.farmId || filters.producerId) && (
        <p className="market-scope" role="status">
          Mostrando ofertas de {filters.farmId ? 'una finca' : 'un productor'}.{' '}
          <button
            type="button"
            className="rc-btn rc-btn-ghost rc-btn-sm"
            onClick={() => setFilters((current) => ({ ...current, farmId: '', producerId: '' }))}
          >
            Quitar filtro
          </button>
        </p>
      )}

      <form className="mk-filters rc-card" aria-label="Buscar y filtrar ofertas" onSubmit={(event) => event.preventDefault()}>
        <label className="rc-field mk-search">
          <span className="rc-visually-hidden">Buscar ofertas</span>
          <input
            className="rc-input"
            type="search"
            placeholder="Buscar cultivo, productor, finca o municipio"
            value={filters.q}
            onChange={(event) => update('q', event.target.value)}
          />
        </label>
        <button
          type="button"
          className="rc-btn rc-btn-ghost mk-panel-toggle"
          aria-expanded={panelOpen}
          aria-controls="mk-filter-panel"
          onClick={() => setPanelOpen((open) => !open)}
        >
          ⚙ Filtros{activeCount > 0 ? ` (${activeCount})` : ''}
        </button>
        <div id="mk-filter-panel" className={`mk-panel ${panelOpen ? 'is-open' : ''}`}>
          <label className="rc-field">
            <span>Producto o cultivo</span>
            <select className="rc-select" value={filters.crop} onChange={(event) => update('crop', event.target.value)}>
              <option value="">Todos</option>
              {cropOptions.map((crop) => (
                <option key={crop} value={crop}>
                  {crop}
                </option>
              ))}
            </select>
          </label>
          <label className="rc-field">
            <span>Departamento</span>
            <select
              className="rc-select"
              value={filters.departmentCode}
              onChange={(event) =>
                setFilters((current) => ({ ...current, departmentCode: event.target.value, municipalityCode: '' }))
              }
            >
              <option value="">Todos</option>
              {departments.map((dept) => (
                <option key={dept.dane_code} value={dept.dane_code}>
                  {dept.name}
                </option>
              ))}
            </select>
          </label>
          <label className="rc-field">
            <span>Municipio</span>
            <select
              className="rc-select"
              value={filters.municipalityCode}
              disabled={!filters.departmentCode}
              onChange={(event) => update('municipalityCode', event.target.value)}
            >
              <option value="">Todos</option>
              {municipalities.map((mun) => (
                <option key={mun.dane_code} value={mun.dane_code}>
                  {mun.name}
                </option>
              ))}
            </select>
          </label>
          <label className="rc-field">
            <span>Cantidad mínima</span>
            <input
              className="rc-input"
              type="number"
              min="0"
              inputMode="decimal"
              value={filters.minQuantity}
              onChange={(event) => update('minQuantity', event.target.value)}
            />
          </label>
          <label className="rc-field">
            <span>Orden</span>
            <select className="rc-select" value={filters.sort} onChange={(event) => update('sort', event.target.value as SortOrder)}>
              {(Object.keys(SORT_LABELS) as SortOrder[]).map((key) => (
                <option key={key} value={key}>
                  {SORT_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="rc-field mk-check">
            <input
              type="checkbox"
              checked={filters.onlyAvailableToday}
              onChange={(event) => update('onlyAvailableToday', event.target.checked)}
            />
            <span>Solo disponibles hoy</span>
          </label>
          <button
            type="button"
            className="rc-btn rc-btn-ghost mk-clear"
            disabled={activeCount === 0}
            onClick={() => setFilters({ ...DEFAULT_FILTERS })}
          >
            Limpiar filtros
          </button>
        </div>
      </form>

      <div className="mk-result-bar">
        <p className="market-count" aria-live="polite">
          {offers === null && !error
            ? 'Buscando ofertas…'
            : `${filtered.length} ${filtered.length === 1 ? 'oferta' : 'ofertas'}${departmentName ? ` en ${departmentName}` : ''}`}
        </p>
      </div>

      {error && (
        <div className="rc-state rc-state-error" role="alert">
          <h3>No pudimos cargar las ofertas</h3>
          <p>{error}</p>
          <button type="button" className="rc-btn" onClick={() => setReloadKey((key) => key + 1)}>
            Reintentar
          </button>
        </div>
      )}
      {offers === null && !error && <CardSkeletons />}
      {offers !== null && filtered.length === 0 && !error && (
        <div className="rc-state">
          <h3>{offers.length === 0 ? 'Aún no hay ofertas vigentes' : 'No hay ofertas con estos filtros'}</h3>
          <p>
            {offers.length === 0
              ? 'Cuando los productores publiquen ofertas aparecerán aquí.'
              : 'Prueba con otra búsqueda o limpia los filtros.'}
          </p>
          {activeCount > 0 && (
            <button type="button" className="rc-btn rc-btn-ghost" onClick={() => setFilters({ ...DEFAULT_FILTERS })}>
              Limpiar filtros
            </button>
          )}
        </div>
      )}
      {visible.length > 0 && (
        <>
          <ul className="market-grid">
            {visible.map((offer) => (
              <OfferCard key={offer.id} offer={offer} />
            ))}
          </ul>
          <div className="rc-pager">
            <span>
              Mostrando {visible.length} de {filtered.length}
            </span>
            {visible.length < filtered.length && (
              <button type="button" className="rc-btn rc-btn-ghost" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
                Cargar más ofertas
              </button>
            )}
          </div>
        </>
      )}
    </PublicShell>
  );
}
