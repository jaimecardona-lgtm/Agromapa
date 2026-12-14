/* global process */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ENABLED_GAME_SLUGS, isGameEnabled } from '@/scope';
import { GAMES, findGame } from '@/components/games/catalog';
import { AppRoot } from '@/components/AppRoot';
import { parsePublicRoute } from '@/components/public/publicRoutes';
import { MainNavigation } from '@/components/MainNavigation';
import { AuthContext, defaultAuthValue } from '@/auth/AuthContext';

const SRC = join(process.cwd(), 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

afterEach(() => window.history.pushState({}, '', '/'));

describe('OPS02: alcance centralizado', () => {
  it('solo Cosechas está habilitado', () => {
    expect([...ENABLED_GAME_SLUGS]).toEqual(['cosechas']);
    expect(isGameEnabled('cosechas')).toBe(true);
    expect(isGameEnabled('eco-puzzle')).toBe(false);
    expect(isGameEnabled('cazadores-residuos')).toBe(false);
  });

  it('el catálogo y las rutas de juegos no incluyen juegos reservados', () => {
    expect(GAMES.map((game) => game.slug)).toEqual(['cosechas']);
    expect(findGame('eco-puzzle')).toBeUndefined();
    expect(parsePublicRoute('/juegos/cosechas')).toEqual({ kind: 'game', slug: 'cosechas' });
    expect(parsePublicRoute('/juegos/cazadores-residuos')).toEqual({ kind: 'unknown' });
  });

  it('el alcance no depende de variables de entorno del build', () => {
    const scopeSource = readFileSync(join(SRC, 'scope.ts'), 'utf-8');
    expect(scopeSource).not.toMatch(/import\.meta\.env|process\.env/);
  });

  it('ningún módulo de la aplicación importa los componentes reservados (quedan fuera del bundle)', () => {
    const reserved = [
      /components\/AgentPanel/,
      /games\/EcoPuzzleGame/,
      /games\/ResidueHuntersGame/,
      /messages\/MessagesPage/,
      /services\/conversations/,
      /services\/agent/,
    ];
    const importers: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, 'utf-8');
      const imports = text.split('\n').filter((line) => /^\s*(import|export)\b.*from|import\(/.test(line));
      if (imports.some((line) => reserved.some((pattern) => pattern.test(line)))) {
        const rel = relative(SRC, file).replace(/\\/g, '/');
        // Los propios módulos reservados pueden importarse entre sí; la aplicación no.
        if (!/^components\/(AgentPanel|messages\/|games\/games\/(EcoPuzzle|ResidueHunters))/.test(rel) && !/^services\/(conversations|agent)\.ts$/.test(rel)) {
          importers.push(rel);
        }
      }
    }
    expect(importers).toEqual([]);
  });

  it('ningún código usa geolocalización del navegador ni el endpoint de imágenes IA', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => /navigator\.geolocation|farm-crops\/\$\{[^}]+\}\/illustration|api\/conversations|api\/agent/.test(readFileSync(file, 'utf-8')))
      .map((file) => relative(SRC, file).replace(/\\/g, '/'))
      // Los servicios/componentes reservados permanecen en disco pero sin importadores (test anterior).
      .filter((rel) => !/^(components\/AgentPanel|services\/(agent|conversations)|components\/messages\/)/.test(rel));
    expect(offenders).toEqual([]);
  });
});

describe('OPS02: experiencia sin módulos rotos', () => {
  it('la navegación principal no ofrece Agente ni Mensajes', () => {
    render(<MainNavigation viewMode="map" onChange={() => undefined} />);
    expect(screen.queryByText(/Agente/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mensajes/i)).not.toBeInTheDocument();
    for (const label of [/Mapa/, /Mercado/, /Gestión Productiva/, /Aprende Jugando/, /Recursos/]) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('/mensajes muestra un aviso claro con salida, no una página rota', () => {
    window.history.pushState({}, '', '/mensajes');
    render(
      <AuthContext.Provider value={defaultAuthValue}>
        <AppRoot />
      </AuthContext.Provider>,
    );
    expect(screen.getByRole('heading', { name: 'Mensajería' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('próxima publicación');
    expect(screen.getByRole('button', { name: 'Volver al inicio' })).toBeInTheDocument();
  });
});
