import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LearnGames } from '../LearnGames';

describe('LearnGames', () => {
  it('renders landing page with game header', () => {
    render(<LearnGames />);
    expect(screen.getByText('🎮 Aprende Jugando')).toBeInTheDocument();
  });

  it('OPS02: renders only the Cosechas card', () => {
    render(<LearnGames />);
    expect(screen.getByText('Cosechas')).toBeInTheDocument();
    expect(screen.queryByText('Eco-Puzzle de Conexiones')).not.toBeInTheDocument();
    expect(screen.queryByText('Cazadores de Residuos')).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/juegos/eco-puzzle"]')).toBeNull();
  });

  it('shows one play button (Cosechas)', () => {
    render(<LearnGames />);
    const playButtons = screen.getAllByRole('button', { name: 'Jugar' });
    expect(playButtons).toHaveLength(1);
  });

  it('navigates to Cosechas game when clicking first play button', async () => {
    const user = userEvent.setup();
    render(<LearnGames />);
    const playButtons = screen.getAllByRole('button', { name: 'Jugar' });
    await user.click(playButtons[0]);

    // Cosechas doesn't have difficulty selector, should show game directly
    expect(screen.queryByText('🎮 Aprende Jugando')).not.toBeInTheDocument();
  });
});
