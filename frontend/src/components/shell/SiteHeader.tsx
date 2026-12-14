import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { AccountMenu } from '@/components/auth/AccountMenu';
import { navigateTo } from '@/components/public/publicRoutes';
import { useContentAdmin } from '@/auth/useContentAdmin';
import '../../styles/Brand.css';

export type SiteSection = 'map' | 'market' | 'resources' | 'games' | 'admin' | 'account' | 'other';

interface NavItem {
  key: SiteSection;
  label: string;
  href: string;
}

const NAV: NavItem[] = [
  { key: 'map', label: '🗺️ Mapa', href: '/' },
  { key: 'market', label: '🛒 Mercado', href: '/mercado' },
  { key: 'resources', label: '📚 Recursos', href: '/recursos' },
  { key: 'games', label: '🎮 Aprende jugando', href: '/juegos' },
];

/** Cabecera común de Raíces Conectadas: logo, navegación entre módulos y cuenta. Responsive (menú en móvil). */
export function SiteHeader({ active, tag }: { active: SiteSection; tag?: string }) {
  const [open, setOpen] = useState(false);
  const isAdmin = useContentAdmin();
  const items = isAdmin ? [...NAV, { key: 'admin' as const, label: '⚙️ Administrar', href: '/admin/recursos' }] : NAV;

  function go(event: ReactMouseEvent, href: string) {
    event.preventDefault();
    setOpen(false);
    navigateTo(href);
  }

  return (
    <header className="rc-header">
      <div className="rc-header-inner">
        <a className="rc-brand" href="/" onClick={(event) => go(event, '/')} aria-label="Raíces Conectadas, ir al inicio">
          <img src="/brand/raices-conectadas-logo.png" alt="" width={44} height={44} />
          <span className="rc-brand-text">
            <span className="rc-brand-name">Raíces Conectadas</span>
            <span className="rc-brand-tag">{tag ?? 'Biodiversidad · Territorio · Bioeconomía'}</span>
          </span>
        </a>
        <nav className="rc-nav" aria-label="Módulos">
          {items.map((item) => (
            <a
              key={item.key}
              href={item.href}
              aria-current={active === item.key ? 'page' : undefined}
              onClick={(event) => go(event, item.href)}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <div className="rc-header-account">
          <AccountMenu />
          <button
            type="button"
            className="rc-menu-toggle"
            aria-expanded={open}
            aria-controls="rc-mobile-nav"
            aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? '✕' : '☰'}
          </button>
        </div>
      </div>
      {open && (
        <nav id="rc-mobile-nav" className="rc-mobile-nav" aria-label="Módulos">
          {items.map((item) => (
            <a
              key={item.key}
              href={item.href}
              aria-current={active === item.key ? 'page' : undefined}
              onClick={(event) => go(event, item.href)}
            >
              {item.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
