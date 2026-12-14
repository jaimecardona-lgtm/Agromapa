import type { ComponentType } from 'react';
import type { GameSlug } from '@/services/gameScores';
import type { GameKey } from '@/utils/bestScores';
import { CosechasGame } from './games/CosechasGame';

export interface GameDefinition {
  slug: GameSlug;
  path: string;
  title: string;
  icon: string;
  description: string;
  bestScoreKey: GameKey;
  Component: ComponentType<{ onQuit: () => void }>;
}

// OPS02: solo Cosechas. Eco-Puzzle y Cazadores de Residuos no se importan (fuera del bundle).
// Un solo componente por juego: la app principal y la ruta pública lo reutilizan.
export const GAMES: GameDefinition[] = [
  {
    slug: 'cosechas',
    path: '/juegos/cosechas',
    title: 'Cosechas',
    icon: '🌾',
    description: 'Recolecta cultivos con tu canasta y evita las plagas y el viento.',
    bestScoreKey: 'cosechas',
    Component: CosechasGame,
  },
];

export function findGame(slug: GameSlug): GameDefinition | undefined {
  return GAMES.find((game) => game.slug === slug);
}
