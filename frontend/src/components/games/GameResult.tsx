import { ReactNode } from 'react';
import { GameScorePayload } from '@/services/gameScores';
import { useAuth } from '@/auth/AuthContext';
import { AuthPrompt } from '../auth/AuthPrompt';
import { RANKING_PATH, navigateTo } from '../public/publicRoutes';
import { RankingSnapshot } from './RankingSnapshot';
import { ScoreReport } from './ScoreReport';
import '../styles/GameResult.css';

export interface StatItem {
  label: string;
  value: string | number;
  /** Emoji opcional que se muestra sobre el valor. */
  icon?: string;
}

/** Números con separadores es-CO (1.250); los textos (p. ej. "x4") se muestran tal cual. */
export function formatStatValue(value: string | number): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('es-CO') : String(value);
}

export interface RatingBadge {
  icon: string;
  label: string;
}

interface GameResultProps {
  title: string;
  score: number;
  maxScore?: number;
  message?: string;
  icon?: string;
  rating?: RatingBadge;
  stats?: StatItem[];
  children?: ReactNode;
  onRestart: () => void;
  onChangeDifficulty?: () => void;
  onQuit: () => void;
  /** Si se envía, la partida se guarda en el backend y se muestra la clasificación. */
  scoreReport?: GameScorePayload;
}

export function GameResult({
  title,
  score,
  maxScore,
  message,
  icon,
  rating,
  stats,
  children,
  onRestart,
  onChangeDifficulty,
  onQuit,
  scoreReport,
}: GameResultProps) {
  const percentage = maxScore ? Math.round((score / maxScore) * 100) : 0;
  const { configured, status } = useAuth();
  // Invitados con partida guardada: se ofrece la cuenta sin bloquear el juego.
  const showAccountCta = Boolean(scoreReport) && configured && status === 'anonymous';

  return (
    <div className="game-result">
      {icon && <div className="result-icon">{icon}</div>}
      <h2>{title}</h2>
      {message && <p className="result-message">{message}</p>}

      <div className="result-score">
        <div className="score-display">
          <span className="score-number">{formatStatValue(score)}</span>
          {maxScore && <span className="score-max">/ {formatStatValue(maxScore)}</span>}
        </div>
        {maxScore && (
          <div className="score-percentage">
            <div className="percentage-bar">
              <div className="percentage-fill" style={{ width: `${percentage}%` }}></div>
            </div>
            <span className="percentage-text">{percentage}%</span>
          </div>
        )}
      </div>

      {rating && (
        <div className="result-rating">
          <div className="rating-icon">{rating.icon}</div>
          <div className="rating-label">{rating.label}</div>
        </div>
      )}

      {stats && stats.length > 0 && (
        <div className="result-stats" role="list">
          {stats.map((stat, idx) => (
            <div key={idx} className="stat-item" role="listitem">
              {stat.icon && (
                <span className="stat-icon" aria-hidden="true">
                  {stat.icon}
                </span>
              )}
              <div className="stat-value">{formatStatValue(stat.value)}</div>
              <div className="stat-label">{stat.label}</div>
            </div>
          ))}
        </div>
      )}

      {scoreReport && <ScoreReport payload={scoreReport} />}
      {scoreReport && <RankingSnapshot gameSlug={scoreReport.game_slug} score={score} />}

      {showAccountCta && (
        <AuthPrompt
          message="¿Quieres guardar tu puntaje y competir con otros jugadores? Regístrate."
          defaultChoice="buyer"
        />
      )}

      {children}

      <div className="result-buttons">
        <button className="btn-restart" onClick={onRestart}>
          🔄 Jugar otra vez
        </button>
        {onChangeDifficulty && (
          <button className="btn-restart" onClick={onChangeDifficulty}>
            🎚️ Cambiar dificultad
          </button>
        )}
        {scoreReport && (
          <button type="button" className="btn-ranking" onClick={() => navigateTo(RANKING_PATH)}>
            🏆 Ver clasificación
          </button>
        )}
        <button className="btn-quit" onClick={onQuit}>
          ← Volver a Aprende Jugando
        </button>
      </div>
    </div>
  );
}
