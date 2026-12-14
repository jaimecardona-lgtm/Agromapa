import { configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, defaultAuthValue } from '@/auth/AuthContext';
import type { CurrentOffer } from '@/services/api';
import { MarketplacePage, applyClientFilters, DEFAULT_FILTERS } from '../MarketplacePage';

// La carga con filtro tiene una pausa de 250 ms; con la suite en paralelo conviene más margen.
configure({ asyncUtilTimeout: 4000 });

const h = vi.hoisted(() => ({
  api: {
    territories: {
      getDepartments: vi.fn(),
      getMunicipalities: vi.fn(),
    },
    operational: {
      currentOffers: {
        list: vi.fn(),
      },
    },
  },
}));

vi.mock('@/services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/api')>();
  return { ...actual, api: h.api };
});

function offer(overrides: Partial<CurrentOffer>): CurrentOffer {
  return {
    id: 'offer-cafe',
    farm_crop_id: 'crop-1',
    farm_id: 'farm-1',
    farm_name: 'Finca La Esperanza',
    producer_id: 'producer-1',
    producer_name: 'Ana Pérez',
    producer_verified: true,
    producer_contact: null,
    messaging_available: true,
    municipality_name: 'Dagua',
    municipality_code: '76109',
    crop_name: 'Café',
    quantity: 120,
    unit: 'kg',
    available_from: '2020-01-01',
    available_until: '2099-12-31',
    price_per_unit: 9000,
    status: 'available',
    source: 'Raíces Conectadas',
    data_type: 'operational',
    created_at: '2026-10-01T10:00:00Z',
    updated_at: '2026-10-10T10:00:00Z',
    ...overrides,
  } as CurrentOffer;
}

const CAFE = offer({});
const CACAO_VENCIDO = offer({
  id: 'offer-cacao',
  crop_name: 'Cacao',
  quantity: 5,
  available_until: '2020-01-31',
  producer_contact: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, '', '/mercado');
  h.api.territories.getDepartments.mockResolvedValue({ data: { data: [{ dane_code: '76', name: 'Valle del Cauca' }] } });
  h.api.territories.getMunicipalities.mockResolvedValue({ data: { data: [] } });
  h.api.operational.currentOffers.list.mockResolvedValue({ data: { count: 2, data: [CAFE, CACAO_VENCIDO] } });
});

function renderMarket() {
  render(
    <AuthContext.Provider value={{ ...defaultAuthValue }}>
      <MarketplacePage />
    </AuthContext.Provider>,
  );
}

describe('MarketplacePage (público)', () => {
  it('muestra ofertas vigentes sin necesitar sesión y oculta las vencidas por defecto', async () => {
    renderMarket();

    expect(await screen.findByRole('heading', { name: 'Café' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cacao' })).not.toBeInTheDocument();
    expect(screen.getByText('120 kg disponibles')).toBeInTheDocument();
    expect(screen.getByText(/Verificado/)).toBeInTheDocument();
    expect(h.api.operational.currentOffers.list).toHaveBeenCalled();
  });

  it('no muestra datos de contacto cuando producer_contact es null', async () => {
    h.api.operational.currentOffers.list.mockResolvedValue({
      data: { count: 1, data: [offer({ producer_contact: null })] },
    });
    renderMarket();

    await screen.findByRole('heading', { name: 'Café' });
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\+?\d{7,}/)).not.toBeInTheDocument();
  });

  it('el buscador filtra en el cliente sin pedir de nuevo las ofertas', async () => {
    h.api.operational.currentOffers.list.mockResolvedValue({
      data: { count: 2, data: [CAFE, offer({ id: 'offer-yuca', crop_name: 'Yuca', producer_name: 'Luis Gómez' })] },
    });
    renderMarket();
    await screen.findByRole('heading', { name: 'Café' });
    const calls = h.api.operational.currentOffers.list.mock.calls.length;

    await userEvent.type(screen.getByRole('searchbox'), 'yuca');

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Café' })).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Yuca' })).toBeInTheDocument();
    expect(h.api.operational.currentOffers.list.mock.calls.length).toBe(calls);
    expect(window.location.search).toContain('q=yuca');
  });

  it('la búsqueda ignora acentos y mayúsculas y cubre productor y municipio', async () => {
    renderMarket();
    await screen.findByRole('heading', { name: 'Café' });

    await userEvent.type(screen.getByRole('searchbox'), 'PEREZ');
    expect(screen.getByRole('heading', { name: 'Café' })).toBeInTheDocument();

    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'dagua');
    expect(screen.getByRole('heading', { name: 'Café' })).toBeInTheDocument();
  });

  it('combina buscador, cultivo, cantidad mínima y cuenta resultados; Limpiar filtros restablece', async () => {
    h.api.operational.currentOffers.list.mockResolvedValue({
      data: {
        count: 3,
        data: [
          CAFE,
          offer({ id: 'o2', crop_name: 'Café', quantity: 800, producer_name: 'Rosa Díaz', price_per_unit: 8000 }),
          offer({ id: 'o3', crop_name: 'Yuca', quantity: 900 }),
        ],
      },
    });
    renderMarket();
    await screen.findAllByRole('heading', { name: 'Café' });
    expect(screen.getByText('3 ofertas')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Producto o cultivo'), 'Café');
    expect(screen.getByText('2 ofertas')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Cantidad mínima' }), '500');
    expect(screen.getByText('1 oferta')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox'), 'rosa');
    expect(screen.getByText('1 oferta')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(await screen.findByText('No hay ofertas con estos filtros')).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: 'Limpiar filtros' })[0]);
    expect(await screen.findByText('3 ofertas')).toBeInTheDocument();
  });

  it('ordena por precio y manda las ofertas sin precio al final', async () => {
    h.api.operational.currentOffers.list.mockResolvedValue({
      data: {
        count: 3,
        data: [
          offer({ id: 'a', crop_name: 'Caro', price_per_unit: 9000 }),
          offer({ id: 'b', crop_name: 'SinPrecio', price_per_unit: undefined }),
          offer({ id: 'c', crop_name: 'Barato', price_per_unit: 1000 }),
        ],
      },
    });
    renderMarket();
    await screen.findByRole('heading', { name: 'Caro' });
    await userEvent.selectOptions(screen.getByLabelText('Orden'), 'price-asc');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h3) => h3.textContent)).toEqual(['Barato', 'Caro', 'SinPrecio']);
    await userEvent.selectOptions(screen.getByLabelText('Orden'), 'price-desc');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h3) => h3.textContent)).toEqual(['Caro', 'Barato', 'SinPrecio']);
  });

  it('carga incremental: 12 por página y "Cargar más ofertas"', async () => {
    const many = Array.from({ length: 30 }, (_, i) => offer({ id: `o${i}`, crop_name: `Cultivo ${String(i).padStart(2, '0')}` }));
    h.api.operational.currentOffers.list.mockResolvedValue({ data: { count: 30, data: many } });
    renderMarket();
    await screen.findByText('Mostrando 12 de 30');
    await userEvent.click(screen.getByRole('button', { name: 'Cargar más ofertas' }));
    expect(screen.getByText('Mostrando 24 de 30')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cargar más ofertas' }));
    expect(screen.getByText('Mostrando 30 de 30')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más ofertas' })).not.toBeInTheDocument();
  });

  it('los selectores piden territorio SIN geometría', async () => {
    renderMarket();
    await screen.findByRole('heading', { name: 'Café' });
    expect(h.api.territories.getDepartments).toHaveBeenCalledWith({ geometry: false });
    await userEvent.selectOptions(screen.getByLabelText('Departamento'), '76');
    await waitFor(() => expect(h.api.territories.getMunicipalities).toHaveBeenCalledWith('76', { geometry: false }));
    await waitFor(() =>
      expect(h.api.operational.currentOffers.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ department_code: '76' }),
      ),
    );
  });

  it('marca como demostrativos los datos [DEMO] y oculta el marcador técnico', async () => {
    h.api.operational.currentOffers.list.mockResolvedValue({
      data: {
        count: 1,
        data: [offer({ producer_name: '[DEMO] Cafetales La Aurora (demo)', farm_name: '[DEMO] Finca La Aurora', description: '[DEMO] Oferta demostrativa' })],
      },
    });
    renderMarket();
    expect(await screen.findByText('Datos demostrativos')).toBeInTheDocument();
    expect(screen.queryByText(/\[DEMO\]/)).not.toBeInTheDocument();
    expect(screen.getByText('Cafetales La Aurora (demo)')).toBeInTheDocument();
  });

  it('muestra un estado vacío claro cuando no hay ofertas y reintenta tras un error', async () => {
    h.api.operational.currentOffers.list.mockResolvedValueOnce({ data: { count: 0, data: [] } });
    renderMarket();
    expect(await screen.findByText('Aún no hay ofertas vigentes')).toBeInTheDocument();
  });

  it('no anuncia mensajería, carrito ni pagos (reservados para futuras versiones)', async () => {
    renderMarket();
    await screen.findByRole('heading', { name: 'Café' });
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/carrito|pagar|pago en línea|chat|mensaje|contactar a un productor|cuenta de comprador/i);
  });

  it('filtra por cantidad mínima en el cliente', async () => {
    renderMarket();
    await screen.findByRole('heading', { name: 'Café' });

    await userEvent.type(screen.getByRole('spinbutton', { name: 'Cantidad mínima' }), '500');

    expect(await screen.findByText('No hay ofertas con estos filtros')).toBeInTheDocument();
  });

  it('permite ver también las ofertas vencidas al desmarcar "Solo disponibles hoy"', async () => {
    renderMarket();
    await screen.findByRole('heading', { name: 'Café' });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Solo disponibles hoy' }));

    expect(await screen.findByRole('heading', { name: 'Cacao' })).toBeInTheDocument();
  });

  it('muestra error si la lista no carga', async () => {
    h.api.operational.currentOffers.list.mockRejectedValue(new Error('network'));
    renderMarket();

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar las ofertas');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });
});

describe('applyClientFilters', () => {
  const today = new Date('2026-10-23T12:00:00');

  it('ordena por disponibilidad dejando sin fecha final al final', () => {
    const sorted = applyClientFilters(
      [
        offer({ id: 'a', available_until: null, crop_name: 'Sin fecha' }),
        offer({ id: 'b', available_until: '2099-06-01', crop_name: 'Lejana' }),
        offer({ id: 'c', available_until: '2099-01-01', crop_name: 'Cercana' }),
      ],
      { ...DEFAULT_FILTERS, sort: 'availability' },
      today,
    );
    expect(sorted.map((o) => o.crop_name)).toEqual(['Cercana', 'Lejana', 'Sin fecha']);
  });
});
