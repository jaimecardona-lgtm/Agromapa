import { useEffect } from 'react';
import { findGame } from '../games/catalog';
import type { GameSlug } from '@/services/gameScores';
import { SiteHeader } from '../shell/SiteHeader';
import { PortalPage } from './PortalPage';
import { RankingPage } from '../ranking/RankingPage';
import { PORTAL_PATH, navigateTo, parsePublicRoute, usePathname } from './publicRoutes';
import '../styles/PublicGames.css';

/** Entrada de las rutas públicas /juegos... Sin mapa ni gestión productiva. */
export function PublicGamesApp() {
  const pathname = usePathname();
  const route = parsePublicRoute(pathname);

  useEffect(() => {
    // Rutas /juegos/... desconocidas vuelven al portal sin dejar historial extra.
    if (route.kind === 'unknown') {
      window.history.replaceState({}, '', PORTAL_PATH);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [route.kind]);

  return (
    <div className="public-games">
      <SiteHeader active="games" tag="Aprende jugando" />

      {route.kind === 'game' ? <GameStage slug={route.slug} /> : route.kind === 'ranking' ? <RankingPage /> : <PortalPage />}
    </div>
  );
}

function GameStage({ slug }: { slug: GameSlug }) {
  const game = findGame(slug);
  if (!game) return null;
  const { Component, title } = game;

  return (
    <main className="public-stage" aria-label={title}>
      <nav className="public-stage-nav">
        <a
          href={PORTAL_PATH}
          onClick={(event) => {
            event.preventDefault();
            navigateTo(PORTAL_PATH);
          }}
        >
          ← Portal de juegos
        </a>
      </nav>
      <div className="public-stage-body">
        <Component onQuit={() => navigateTo(PORTAL_PATH)} />
      </div>
    </main>
  );
}
