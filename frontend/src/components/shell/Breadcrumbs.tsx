import { navigateTo } from '@/components/public/publicRoutes';

export interface Crumb {
  label: string;
  /** Sin href: es la página actual. */
  href?: string;
}

/** Migas de pan accesibles. La última (sin href) es la página actual. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav className="rc-crumbs" aria-label="Ruta de navegación">
      <ol>
        {items.map((item, index) => (
          <li key={`${item.label}-${index}`}>
            {item.href ? (
              <a
                href={item.href}
                onClick={(event) => {
                  event.preventDefault();
                  navigateTo(item.href as string);
                }}
              >
                {item.label}
              </a>
            ) : (
              <span aria-current="page">{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
