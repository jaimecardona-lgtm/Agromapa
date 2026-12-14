import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, defaultAuthValue, type AuthContextValue } from '@/auth/AuthContext';
import type { CurrentOffer } from '@/services/api';
import { OfferDetailPage, NO_PUBLIC_CONTACT_MESSAGE } from '../OfferDetailPage';

const h = vi.hoisted(() => ({
  api: {
    operational: {
      currentOffers: { get: vi.fn() },
    },
  },
}));

vi.mock('@/services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/api')>();
  return { ...actual, api: h.api };
});

const BASE_OFFER: CurrentOffer = {
  id: 'offer-1',
  farm_crop_id: 'crop-1',
  farm_id: 'farm-1',
  farm_name: 'Finca La Esperanza',
  producer_id: 'producer-1',
  producer_name: 'Ana Pérez',
  producer_verified: false,
  producer_contact: { public_phone: '3001112233', public_email: 'ventas@finca.example', whatsapp: null },
  messaging_available: true,
  municipality_name: 'Dagua',
  municipality_code: '76109',
  crop_name: 'Café',
  quantity: 120,
  unit: 'kg',
  available_from: null,
  available_until: null,
  price_per_unit: 9000,
  status: 'available',
  source: 'Raíces Conectadas',
  data_type: 'operational',
  created_at: '2026-10-01T10:00:00Z',
  updated_at: '2026-10-10T10:00:00Z',
} as CurrentOffer;

function renderOffer(offer: CurrentOffer, overrides: Partial<AuthContextValue>) {
  h.api.operational.currentOffers.get.mockResolvedValue({ data: offer });
  const value: AuthContextValue = {
    ...defaultAuthValue,
    configured: true,
    setRoleActive: vi.fn(async () => ({ ok: true as const })),
    ...overrides,
  };
  render(
    <AuthContext.Provider value={value}>
      <OfferDetailPage offerId={offer.id} />
    </AuthContext.Provider>,
  );
  return value;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, '', '/mercado/oferta/offer-1');
});

describe('OfferDetailPage (OPS02: sin mensajería)', () => {
  const buyer = { status: 'authenticated' as const, roles: ['buyer' as const], user: { id: 'u', email: 'x@example.com' } };

  it.each([
    ['anónimo', { status: 'anonymous' as const }],
    ['comprador', buyer],
    ['productor', { ...buyer, roles: ['producer' as const] }],
  ])('%s: no hay botón para contactar por mensajería ni llamadas a conversaciones', async (_label, overrides) => {
    renderOffer(BASE_OFFER, overrides);

    await screen.findByText('Ana Pérez');
    expect(screen.queryByRole('button', { name: 'Contactar productor' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activar rol comprador' })).not.toBeInTheDocument();
    expect(screen.queryByText(/mensajería/i)).not.toBeInTheDocument();
  });

  it('muestra el contacto público autorizado y el acceso al perfil del productor', async () => {
    renderOffer(BASE_OFFER, { status: 'anonymous' });

    expect(await screen.findByText('Teléfono: 3001112233')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver perfil del productor' })).toBeInTheDocument();
    expect(screen.queryByText(NO_PUBLIC_CONTACT_MESSAGE)).not.toBeInTheDocument();
  });

  it('no renderiza email ni teléfono cuando el productor no hizo visible su contacto', async () => {
    renderOffer({ ...BASE_OFFER, producer_contact: null }, { status: 'anonymous' });

    expect(await screen.findByText(NO_PUBLIC_CONTACT_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(/ventas@finca\.example/)).not.toBeInTheDocument();
    expect(screen.queryByText(/3001112233/)).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Contacto público del productor' })).not.toBeInTheDocument();
  });
});

describe('Detalle de oferta: cantidad, precio y unidad explícitos', () => {
  it('sección Oferta: cantidad, precio con moneda, unidad de venta, disponibilidad y descripción', async () => {
    renderOffer(
      {
        ...BASE_OFFER,
        quantity: 800,
        unit: 'kg',
        price_per_unit: 8000,
        available_from: '2026-10-24',
        available_until: '2026-10-28',
        description: 'cafe con alta calidad, ganador al premio de la taza',
      },
      {},
    );

    const section = (await screen.findByRole('heading', { name: 'Oferta' })).closest('section') as HTMLElement;
    expect(within(section).getByText('Cantidad disponible').nextElementSibling).toHaveTextContent('800 kg');
    expect(within(section).getByText('Precio por unidad').nextElementSibling).toHaveTextContent('COP $8.000/kg');
    expect(within(section).getByText('Unidad de venta').nextElementSibling).toHaveTextContent('Kilogramo (kg)');
    expect(within(section).getByText('Disponibilidad').nextElementSibling).toHaveTextContent(/24\/10\/2026/);
    expect(within(section).getByText('cafe con alta calidad, ganador al premio de la taza')).toBeInTheDocument();
  });

  it('la cabecera conserva "800 kg · COP $8.000/kg"', async () => {
    renderOffer({ ...BASE_OFFER, quantity: 800, unit: 'kg', price_per_unit: 8000 }, {});

    const header = (await screen.findByRole('heading', { name: 'Café' })).closest('article') as HTMLElement;
    expect(header.querySelector('.market-quantity')).toHaveTextContent('800 kg · COP $8.000/kg');
  });

  it('unidad desconocida "caja" se muestra tal cual, sin inventar etiqueta', async () => {
    renderOffer({ ...BASE_OFFER, quantity: 3, unit: 'caja', price_per_unit: 500 }, {});

    const section = (await screen.findByRole('heading', { name: 'Oferta' })).closest('section') as HTMLElement;
    expect(within(section).getByText('Cantidad disponible').nextElementSibling).toHaveTextContent('3 caja');
    expect(within(section).getByText('Unidad de venta').nextElementSibling).toHaveTextContent('caja');
    expect(within(section).getByText('Precio por unidad').nextElementSibling).toHaveTextContent('COP $500/caja');
  });

  it('sin precio publicado: "No indicado", sin inventar un monto', async () => {
    renderOffer({ ...BASE_OFFER, price_per_unit: null }, {});

    const section = (await screen.findByRole('heading', { name: 'Oferta' })).closest('section') as HTMLElement;
    expect(within(section).getByText('Precio por unidad').nextElementSibling).toHaveTextContent('No indicado');
  });
});

describe('Detalle de oferta: perfil público del productor', () => {
  it('"Ver perfil del productor" lleva a /productores/{producer_id}', async () => {
    renderOffer({ ...BASE_OFFER }, {});

    await userEvent.click(await screen.findByRole('button', { name: 'Ver perfil del productor' }));

    expect(window.location.pathname).toBe('/productores/producer-1');
  });
});
