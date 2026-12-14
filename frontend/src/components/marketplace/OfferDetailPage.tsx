import { useEffect, useState } from 'react';
import { api, type CurrentOffer } from '@/services/api';
import { errorDetail } from '@/services/identity';
import { navigateTo } from '@/components/public/publicRoutes';
import { PublicShell } from './PublicShell';
import { DemoBadge, cleanDemo, isDemoText } from './demo';
import { lastMarketPath } from './marketplaceRoutes';
import { formatDateOnly, formatPrice } from './formatters';
import { formatQuantity, unitLabel } from '@/utils/units';
import { producerPath } from './producerRoutes';
import { CropImage, IllustrationDisclaimer } from '../operational/CropImage';

// OPS02: la mensajería comprador-productor está reservada. Solo se muestra el contacto público
// que el productor autorizó; si no existe, se explica sin botones rotos.
export const NO_PUBLIC_CONTACT_MESSAGE =
  'Este productor no ha publicado datos de contacto. Puedes ver su perfil público para más información.';

interface OfferDetailPageProps {
  offerId: string;
}

export function OfferDetailPage({ offerId }: OfferDetailPageProps) {
  const [offer, setOffer] = useState<CurrentOffer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setOffer(null);
    setLoadError(null);
    api.operational.currentOffers
      .get(offerId)
      .then((res) => {
        if (!cancelled) setOffer(res.data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorDetail(err, 'Esta oferta ya no está disponible.'));
      });
    return () => {
      cancelled = true;
    };
  }, [offerId]);

  return (
    <PublicShell
      tag="Oferta"
      crumbs={[
        { label: 'Inicio', href: '/' },
        { label: 'Mercado', href: lastMarketPath() },
        { label: offer ? cleanDemo(offer.crop_name) : 'Oferta' },
      ]}
    >
      <nav className="market-back">
        <button type="button" className="rc-btn rc-btn-ghost rc-btn-sm" onClick={() => navigateTo(lastMarketPath())}>
          ← Volver al mercado
        </button>
        <button type="button" className="rc-btn rc-btn-ghost rc-btn-sm" onClick={() => navigateTo('/')}>
          🗺️ Ir al mapa
        </button>
      </nav>

      {loadError && (
        <p className="auth-error" role="alert">
          {loadError}
        </p>
      )}
      {!offer && !loadError && <p className="auth-muted">Cargando oferta…</p>}
      {offer && <OfferDetail offer={offer} />}
    </PublicShell>
  );
}

function OfferDetail({ offer }: { offer: CurrentOffer }) {
  const price = formatPrice(offer.price_per_unit, offer.unit);
  const from = formatDateOnly(offer.available_from);
  const until = formatDateOnly(offer.available_until);
  const contact = offer.producer_contact;

  return (
    <article className="offer-detail" aria-labelledby="offer-title">
      <CropImage src={offer.crop_image_url} cropName={offer.crop_name} variant="hero" />
      {offer.crop_image_url && <IllustrationDisclaimer />}
      <header>
        {(isDemoText(offer.description) || isDemoText(offer.producer_name)) && <DemoBadge />}
        <h1 id="offer-title">{offer.crop_name}</h1>
        <p className="market-quantity">
          {formatQuantity(offer.quantity, offer.unit)}
          {price && <span className="offer-price"> · {price}</span>}
        </p>
      </header>

      <section className="account-section" aria-labelledby="offer-data-title">
        <h2 id="offer-data-title">Oferta</h2>
        <dl className="market-meta">
          <div>
            <dt>Cantidad disponible</dt>
            <dd>{formatQuantity(offer.quantity, offer.unit)}</dd>
          </div>
          <div>
            <dt>Precio por unidad</dt>
            <dd>{price ?? 'No indicado'}</dd>
          </div>
          <div>
            <dt>Unidad de venta</dt>
            <dd>{unitLabel(offer.unit)}</dd>
          </div>
          <div>
            <dt>Disponibilidad</dt>
            <dd>{from || until ? `${from ?? 'Desde hoy'} – ${until ?? 'sin fecha final'}` : 'Vigente'}</dd>
          </div>
          {offer.description && (
            <div>
              <dt>Descripción</dt>
              <dd>{cleanDemo(offer.description)}</dd>
            </div>
          )}
          {offer.notes && (
            <div>
              <dt>Notas</dt>
              <dd>{cleanDemo(offer.notes)}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="account-section" aria-labelledby="offer-place-title">
        <h2 id="offer-place-title">Finca y territorio</h2>
        <dl className="market-meta">
          <div>
            <dt>Finca</dt>
            <dd>{cleanDemo(offer.farm_name)}</dd>
          </div>
          <div>
            <dt>Municipio</dt>
            <dd>{offer.municipality_name}</dd>
          </div>
        </dl>
      </section>

      <section className="account-section" aria-labelledby="offer-producer-title">
        <h2 id="offer-producer-title">Productor</h2>
        <p>
          <strong>{cleanDemo(offer.producer_name)}</strong>
          {offer.producer_verified && <span className="market-badge">Verificado</span>}
        </p>
        {offer.producer_id && (
          <button type="button" className="market-action" onClick={() => navigateTo(producerPath(offer.producer_id!))}>
            Ver perfil del productor
          </button>
        )}
        {contact && (
          <ul className="offer-contact" aria-label="Contacto público del productor">
            {contact.public_phone && <li>Teléfono: {contact.public_phone}</li>}
            {contact.whatsapp && <li>WhatsApp: {contact.whatsapp}</li>}
            {contact.public_email && <li>Correo: {contact.public_email}</li>}
          </ul>
        )}
      </section>

      {!contact && (
        <section className="account-section offer-cta" aria-labelledby="offer-cta-title">
          <h2 id="offer-cta-title">Contacto</h2>
          <p role="status" className="auth-notice">
            {NO_PUBLIC_CONTACT_MESSAGE}
          </p>
        </section>
      )}
    </article>
  );
}
