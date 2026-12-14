import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatStatValue, GameResult } from '../GameResult';

vi.mock('../ScoreReport', () => ({ ScoreReport: () => <div role="status">✅ Resultado guardado</div> }));
vi.mock('../RankingSnapshot', () => ({ RankingSnapshot: () => null }));

const PAYLOAD = { game_slug: 'cosechas', score: 10, duration_seconds: 1, metadata: {} } as never;

function renderResult(values: number[], extra: Partial<Parameters<typeof GameResult>[0]> = {}) {
  const props = { onRestart: vi.fn(), onQuit: vi.fn() };
  render(
    <GameResult
      title="¡Tiempo!"
      score={values[0]}
      rating={{ icon: '🥇', label: 'Campeón' }}
      stats={[
        { icon: '🌾', label: 'Cultivos Recolectados', value: values[0] },
        { icon: '💥', label: 'Obstáculos Golpeados', value: values[1] },
        { icon: '🛡️', label: 'Escudos Usados', value: values[2] },
        { icon: '🔥', label: 'Mejor Combo', value: `x${values[3]}` },
      ]}
      scoreReport={PAYLOAD}
      {...props}
      {...extra}
    />,
  );
  return props;
}

describe('formatStatValue (es-CO)', () => {
  it.each([
    [0, '0'], [9, '9'], [32, '32'], [128, '128'], [999, '999'], [1250, '1.250'], [1234567, '1.234.567'],
  ])('%s → %s', (value, expected) => {
    expect(formatStatValue(value)).toBe(expected);
  });
  it('deja intactos los textos y valores no finitos', () => {
    expect(formatStatValue('x4')).toBe('x4');
    expect(formatStatValue(Number.NaN)).toBe('NaN');
  });
});

describe('resultados: tarjetas de estadísticas', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([[[0, 0, 0, 0]], [[9, 1, 2, 3]], [[32, 4, 5, 6]], [[128, 10, 7, 20]], [[999, 99, 9, 99]], [[1250, 1000, 100, 1500]], [[1234567, 7654321, 999999, 123456]]])(
    'muestra cuatro tarjetas verticales (icono, valor, etiqueta) con %j',
    (values) => {
      renderResult(values);
      const cards = within(screen.getByRole('list')).getAllByRole('listitem');
      expect(cards).toHaveLength(4);
      for (const card of cards) {
        const kids = Array.from(card.children).map((c) => c.className);
        expect(kids).toEqual(['stat-icon', 'stat-value', 'stat-label']);
      }
      expect(cards[0]).toHaveTextContent(values[0].toLocaleString('es-CO'));
      expect(cards[1]).toHaveTextContent(values[1].toLocaleString('es-CO'));
      expect(cards[3]).toHaveTextContent(`x${values[3]}`);
    },
  );

  it('conserva puntaje, insignia, estado de guardado, y los tres accesos', async () => {
    const props = renderResult([32, 4, 5, 6]);
    expect(screen.getByText('Campeón')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Resultado guardado');
    expect(screen.getByText('Cultivos Recolectados')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Jugar otra vez/ }));
    expect(props.onRestart).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Volver a Aprende Jugando/ }));
    expect(props.onQuit).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /Ver clasificación/ }));
    expect(window.location.pathname).toBe('/juegos/ranking');
  });

  it('sin partida guardable no ofrece el acceso a la clasificación', () => {
    renderResult([1, 1, 1, 1], { scoreReport: undefined });
    expect(screen.queryByRole('button', { name: /Ver clasificación/ })).not.toBeInTheDocument();
  });
});
