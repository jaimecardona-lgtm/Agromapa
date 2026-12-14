import { RESERVED_FEATURE_MESSAGE } from '@/scope';
import { MARKETPLACE_PATH } from './marketplace/marketplaceRoutes';
import { navigateTo } from './public/publicRoutes';

/** Aviso para rutas directas de módulos reservados para publicaciones posteriores. */
export function ReservedFeaturePage({ title }: { title: string }) {
  return (
    <main className="app-loading" style={{ padding: '2rem', textAlign: 'center' }}>
      <h1>{title}</h1>
      <p role="status">{RESERVED_FEATURE_MESSAGE}</p>
      <p>
        <button type="button" onClick={() => navigateTo('/')}>
          Volver al inicio
        </button>{' '}
        <button type="button" onClick={() => navigateTo(MARKETPLACE_PATH)}>
          Ir al Mercado
        </button>
      </p>
    </main>
  );
}
