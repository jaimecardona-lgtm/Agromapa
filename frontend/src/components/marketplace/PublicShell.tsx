import type { ReactNode } from 'react';
import { Breadcrumbs, type Crumb } from '@/components/shell/Breadcrumbs';
import { SiteHeader, type SiteSection } from '@/components/shell/SiteHeader';
import '../../styles/Brand.css';
import '../styles/Marketplace.css';

interface PublicShellProps {
  /** Texto secundario bajo el nombre (sección actual). */
  tag: string;
  children: ReactNode;
  active?: SiteSection;
  /** Migas de pan; la última (sin href) es la página actual. */
  crumbs?: Crumb[];
}

/** Cabecera + migas comunes de /mercado, /mercado/oferta/{id}, /productores/{id} y /cuenta. */
export function PublicShell({ tag, children, active = 'market', crumbs }: PublicShellProps) {
  return (
    <div className="rc-page market-page">
      <SiteHeader active={active} tag={tag} />
      {crumbs && <Breadcrumbs items={crumbs} />}
      <main className="rc-main market-main">{children}</main>
    </div>
  );
}
