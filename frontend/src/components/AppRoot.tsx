import { lazy, Suspense } from 'react';
import { isAccountPath } from '@/auth/authRoutes';
import { AccountPage } from './account/AccountPage';
import { PublicGamesApp } from './public/PublicGamesApp';
import { isPublicGamesPath, usePathname } from './public/publicRoutes';
import { isMarketplacePath, isMessagesPath, parseOfferIdFromPath } from './marketplace/marketplaceRoutes';
import { MarketplacePage } from './marketplace/MarketplacePage';
import { OfferDetailPage } from './marketplace/OfferDetailPage';
import { ProducerProfilePage } from './marketplace/ProducerProfilePage';
import { isProducerPath, parseProducerIdFromPath } from './marketplace/producerRoutes';
import { ReservedFeaturePage } from './ReservedFeaturePage';
import { ResourceDetailPage } from './resources/ResourceDetailPage';
import { ResourcesAdminPage } from './resources/ResourcesAdminPage';
import { ResourcesPage } from './resources/ResourcesPage';
import { isAdminResourcesPath, isResourcesPath, parseResourceSlug } from './resources/resourceRoutes';

// La app principal (mapa, gestión productiva) se carga solo cuando hace falta:
// las rutas públicas /juegos no descargan Leaflet ni el resto de la plataforma.
const App = lazy(() => import('../App'));

/** Elige la vista por pathname. Ninguna ruta exige sesión para navegar. */
export function AppRoot() {
  const pathname = usePathname();

  if (isPublicGamesPath(pathname)) return <PublicGamesApp />;
  if (isAccountPath(pathname)) return <AccountPage />;
  if (isAdminResourcesPath(pathname)) return <ResourcesAdminPage />;
  if (isResourcesPath(pathname)) {
    const slug = parseResourceSlug(pathname);
    return slug ? <ResourceDetailPage slug={slug} /> : <ResourcesPage />;
  }
  // OPS02: la mensajería comprador-productor está reservada; la ruta directa muestra un aviso útil.
  if (isMessagesPath(pathname)) return <ReservedFeaturePage title="Mensajería" />;
  if (isProducerPath(pathname)) {
    const producerId = parseProducerIdFromPath(pathname);
    return producerId ? <ProducerProfilePage producerId={producerId} /> : <MarketplacePage />;
  }
  if (isMarketplacePath(pathname)) {
    const offerId = parseOfferIdFromPath(pathname);
    return offerId ? <OfferDetailPage offerId={offerId} /> : <MarketplacePage />;
  }

  return (
    <Suspense fallback={<div className="app-loading">Cargando Raíces Conectadas...</div>}>
      <App />
    </Suspense>
  );
}
