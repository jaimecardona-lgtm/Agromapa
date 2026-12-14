import { useState } from 'react';
import { RANKING_PATH, navigateTo } from '../public/publicRoutes';
import { CosechasGame } from './games/CosechasGame';
import '../styles/LearnGames.css';

type GameType = 'landing' | 'cosechas';

export function LearnGames() {
  const [currentGame, setCurrentGame] = useState<GameType>('landing');

  const handleGameStart = (game: GameType) => {
    setCurrentGame(game);
  };

  const handleQuit = () => {
    setCurrentGame('landing');
  };

  if (currentGame === 'cosechas') {
    return <CosechasGame onQuit={handleQuit} />;
  }

  return (
    <div className="learn-games">
      <div className="learn-header">
        <h1>🎮 Aprende Jugando</h1>
        <p>Descubre la biodiversidad, territorio y bioeconomía a través de juegos educativos</p>
        <button type="button" className="learn-ranking-link" onClick={() => navigateTo(RANKING_PATH)}>
          🏆 Ranking
        </button>
      </div>

      <div className="games-grid">
        <div className="game-card" onClick={() => handleGameStart('cosechas')}>
          <div className="card-icon">🌾</div>
          <h3>Cosechas</h3>
          <p className="card-description">
            Recolecta los cultivos correctos en tu canasta agrícola.
          </p>
          <p className="card-objective">
            Objetivo: Reconocer cultivos principales y comprender la producción agrícola
          </p>
          <button className="play-btn">Jugar</button>
          <a className="standalone-link" href="/juegos/cosechas" onClick={(event) => event.stopPropagation()}>Abrir como juego independiente</a>
        </div>

      </div>
    </div>
  );
}
