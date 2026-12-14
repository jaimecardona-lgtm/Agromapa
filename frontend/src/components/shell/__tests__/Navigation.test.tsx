import type { ReactNode } from 'react';
import { configure, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, defaultAuthValue } from '@/auth/AuthContext';
import type { CurrentOffer } from '@/services/api';
import { AppRoot } from '../../AppRoot';
import { MarketplacePage } from '../../marketplace/MarketplacePage';
import { OfferDetailPage } from '../../marketplace/OfferDetailPage';
import { SiteHeader } from '../SiteHeader';

configure({ asyncUtilTimeout: 4000 });

const h = vi.hoisted(() => ({
  api: {
    territories: { getDepartments: vi.fn(), getMunicipalities: vi.fn() },
    operational: { currentOffers: { list: vi.fn(), get: vi.fn() } },
  },
  resources: { admin: { me: vi.fn() }, list: vi.fn() },
}));

vi.mock('@/services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/api')>();
  return { ...actual, api: h.api };
});
vi.mock('@/services/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/resources')>();
  return { ...actual, resourcesApi: h.resources };
});
// La app del mapa (Leaflet) no se necesita para probar rutas públicas.
vi.mock('../../../App', () => ({ default: () => <div>mapa</div> }));

const OFFER = {
  id: 'o1', farm_crop_id: 'c1', farm_id: 'f1', farm_name: 'Finca A', producer_id: 'p1', producer_name: 'Prod A',
  producer_verified: false, producer_contact: null, messaging_available: false, municipality_name: 'Dagua',
  crop_name: 'Café', quantity: 10, unit: 'kg', available_until: '2099-01-01', price_per_unit: 100, status: 'available',
  source: 's', data_type: 'operational', created_at: '', updated_at: '',
} as unknown as CurrentOffer;

function Wrapper({ children }: { children: ReactNode }) {
  return <AuthContext.Provider value={{ ...defaultAuthValue }}>{children}</AuthContext.Provider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  h.api.territories.getDepartments.mockResolvedValue({ data: { data: [] } });
  h.api.territories.getMunicipalities.mockResolvedValue({ data: { data: [] } });
  h.api.operational.currentOffers.list.mockResolvedValue({ data: { count: 1, data: [OFFER] } });
  h.api.operational.currentOffers.get.mockResolvedValue({ data: OFFER });
  h.resources.admin.me.mockResolvedValue({ data: { is_content_admin: false } });
  h.resources.list.mockResolvedValue({ data: { data: [], total: 0, page: 1, page_size: 9, counts: {}, tags: [] } });
});

describe('cabecera y navegación entre módulos', () => {
  it('ofrece logo, enlace de regreso al mapa y los módulos de OPS02, sin módulos reservados', () => {
    render(<Wrapper><SiteHeader active="market" /></Wrapper>);
    const nav = screen.getAllByRole('navigation', { name: 'Módulos' })[0];
    for (const name of ['Mapa', 'Mercado', 'Recursos', 'Aprende jugando']) {
      expect(within(nav).getByRole('link', { name: new RegExp(name, 'i') })).toBeInTheDocument();
    }
    expect(within(nav).getByRole('link', { name: /Mercado/ })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: /Mapa/ })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: /ir al inicio/ })).toHaveAttribute('href', '/');
    expect(document.querySelector('img[src="/brand/raices-conectadas-logo.png"]')).not.toBeNull();
    expect(screen.queryByText(/Agente|Mensajes|Administrar/)).not.toBeInTheDocument();
  });

  it('el menú móvil se abre y se cierra', async () => {
    render(<Wrapper><SiteHeader active="map" /></Wrapper>);
    const toggle = screen.getByRole('button', { name: 'Abrir menú' });
    await userEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Cerrar menú' })).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('rc-mobile-nav')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar menú' }));
    expect(document.getElementById('rc-mobile-nav')).toBeNull();
  });

  it('"Administrar" solo aparece para administradores de contenido', async () => {
    h.resources.admin.me.mockResolvedValue({ data: { is_content_admin: true } });
    render(
      <AuthContext.Provider value={{ ...defaultAuthValue, status: 'authenticated', user: { id: 'u', email: 'a@b.co' } }}>
        <SiteHeader active="market" />
      </AuthContext.Provider>,
    );
    expect(await screen.findAllByRole('link', { name: /Administrar/ })).not.toHaveLength(0);
  });
});

describe('acceso directo por URL', () => {
  it.each([
    ['/mercado', 'Mercado agrícola'],
    ['/recursos', 'Recursos educativos'],
  ])('%s abre su módulo con migas de pan', async (path, heading) => {
    window.history.replaceState({}, '', path);
    render(<Wrapper><AppRoot /></Wrapper>);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Ruta de navegación' });
    expect(within(crumbs).getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', '/');
  });

  it('/mercado/oferta/{id} abre el detalle con regreso al mercado', async () => {
    window.history.replaceState({}, '', '/mercado/oferta/o1');
    render(<Wrapper><AppRoot /></Wrapper>);
    expect(await screen.findByRole('heading', { name: 'Café' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '← Volver al mercado' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ir al mapa/ })).toBeInTheDocument();
  });

  it('/admin/recursos sin permiso muestra acceso restringido (no la administración)', async () => {
    window.history.replaceState({}, '', '/admin/recursos');
    render(<Wrapper><AppRoot /></Wrapper>);
    expect(await screen.findByText('Acceso restringido')).toBeInTheDocument();
  });
});

describe('regreso al mercado conservando filtros', () => {
  it('ida al detalle y regreso restauran búsqueda y filtros', async () => {
    window.history.replaceState({}, '', '/mercado');
    const { unmount } = render(<Wrapper><MarketplacePage /></Wrapper>);
    await screen.findByRole('heading', { name: 'Café' });
    await userEvent.type(screen.getByRole('searchbox'), 'cafe');
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Cantidad mínima' }), '5');
    expect(window.location.search).toContain('q=cafe');
    unmount();

    window.history.replaceState({}, '', '/mercado/oferta/o1');
    render(<Wrapper><OfferDetailPage offerId="o1" /></Wrapper>);
    await screen.findByRole('heading', { name: 'Café' });
    const crumbs = screen.getByRole('navigation', { name: 'Ruta de navegación' });
    expect(within(crumbs).getByRole('link', { name: 'Mercado' }).getAttribute('href')).toMatch(/q=cafe.*min=5|min=5.*q=cafe/);
    await userEvent.click(screen.getByRole('button', { name: '← Volver al mercado' }));
    expect(window.location.pathname).toBe('/mercado');
    expect(window.location.search).toContain('q=cafe');
    expect(window.location.search).toContain('min=5');
  });
});
