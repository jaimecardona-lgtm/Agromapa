import { MARKETPLACE_PATH } from './marketplace/marketplaceRoutes';
import { navigateTo } from './public/publicRoutes';
import { RESOURCES_PATH } from './resources/resourceRoutes';
import '../styles/Brand.css';

export type ViewMode = 'map' | 'operational' | 'games';

interface MainNavigationProps {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
}

/**
 * Navegación principal del explorador. Mercado y Recursos son rutas públicas propias (explorar no exige sesión);
 * Mapa, Gestión productiva y Aprende jugando cambian la vista dentro de la misma página.
 */
export function MainNavigation({ viewMode, onChange }: MainNavigationProps) {
  return (
    <nav className="view-mode-toggle" aria-label="Módulos de la plataforma">
      <button
        type="button"
        className={`view-btn ${viewMode === 'map' ? 'active' : ''}`}
        aria-pressed={viewMode === 'map'}
        onClick={() => onChange('map')}
        title="Ver mapa territorial"
      >
        🗺️ Mapa
      </button>
      <button
        type="button"
        className="view-btn"
        onClick={() => navigateTo(MARKETPLACE_PATH)}
        title="Explorar ofertas productivas vigentes"
      >
        🛒 Mercado
      </button>
      <button
        type="button"
        className={`view-btn ${viewMode === 'operational' ? 'active' : ''}`}
        aria-pressed={viewMode === 'operational'}
        onClick={() => onChange('operational')}
        title="Gestionar productores, fincas y ofertas"
      >
        🌾 Gestión Productiva
      </button>
      <button
        type="button"
        className={`view-btn ${viewMode === 'games' ? 'active' : ''}`}
        aria-pressed={viewMode === 'games'}
        onClick={() => onChange('games')}
        title="Aprende jugando con minijuegos educativos"
      >
        🎮 Aprende Jugando
      </button>
      <button
        type="button"
        className="view-btn"
        onClick={() => navigateTo(RESOURCES_PATH)}
        title="Biblioteca de recursos educativos"
      >
        📚 Recursos
      </button>
    </nav>
  );
}
