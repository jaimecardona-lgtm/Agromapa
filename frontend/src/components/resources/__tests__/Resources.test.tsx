import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, defaultAuthValue } from '@/auth/AuthContext';
import type { ResourceAdmin, ResourceListResponse, ResourcePublic } from '@/services/resources';
import { ResourceDetailPage } from '../ResourceDetailPage';
import { ResourcesAdminPage } from '../ResourcesAdminPage';
import { ResourcesPage } from '../ResourcesPage';

configure({ asyncUtilTimeout: 4000 });

const h = vi.hoisted(() => ({
  api: {
    list: vi.fn(),
    get: vi.fn(),
    fileLink: vi.fn(),
    admin: {
      me: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      publish: vi.fn(),
      unpublish: vi.fn(),
      archive: vi.fn(),
      uploadUrl: vi.fn(),
      uploadComplete: vi.fn(),
    },
  },
  upload: vi.fn(),
}));

vi.mock('@/services/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/resources')>();
  return { ...actual, resourcesApi: h.api, uploadToSignedUrl: h.upload };
});

function resource(over: Partial<ResourcePublic>): ResourcePublic {
  return {
    slug: 'guia-cafe', title: 'Guía del café', description: 'Cómo cultivar café.', category: 'guide', tags: ['café'],
    authors: [], publication_year: 2025, venue: null, doi: null, doi_url: null, external_url: null, thumbnail_url: null,
    has_file: true, file_kind: 'pdf', mime_type: 'application/pdf', file_size_bytes: 2_500_000, published_at: '2026-01-01T00:00:00Z',
    ...over,
  };
}

const ARTICLE = resource({
  slug: 'articulo-ia', title: 'Hybrid AI Architecture', category: 'scientific_article', authors: ['Simena Dinas', 'Jaime Andrés Cardona Montero'],
  doi: '10.1109/CONCAPAN66820.2025.11512437', doi_url: 'https://doi.org/10.1109/CONCAPAN66820.2025.11512437', has_file: false,
  file_kind: null, mime_type: null, file_size_bytes: null, venue: 'IEEE CONCAPAN XLIII, 2025', tags: ['ia'],
});
const VIDEO = resource({ slug: 'video-1', title: 'Tutorial Cosechas', category: 'video', file_kind: 'video', mime_type: 'video/mp4', tags: ['juego'] });

function listResponse(data: ResourcePublic[], over: Partial<ResourceListResponse> = {}): { data: ResourceListResponse } {
  return {
    data: {
      data, total: data.length, page: 1, page_size: 9,
      counts: { video: 1, document: 0, guide: 1, template: 0, scientific_article: 1 },
      tags: [{ tag: 'café', count: 1 }, { tag: 'ia', count: 1 }],
      ...over,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/recursos');
  window.sessionStorage.clear();
  h.api.list.mockResolvedValue(listResponse([resource({}), ARTICLE, VIDEO]));
  h.api.admin.me.mockResolvedValue({ data: { is_content_admin: false } });
});

describe('ResourcesPage (catálogo dinámico)', () => {
  it('lista el catálogo del servidor con contadores por categoría', async () => {
    render(<ResourcesPage />);
    expect(await screen.findByRole('heading', { name: 'Guía del café' })).toBeInTheDocument();
    expect(screen.getByText('3 recursos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Videos 1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Artículos científicos 1/ })).toBeInTheDocument();
    expect(screen.queryByText(/Próximamente|están siendo preparados/i)).not.toBeInTheDocument();
  });

  it('el filtro de categoría y el buscador se combinan y viajan al servidor', async () => {
    render(<ResourcesPage />);
    await screen.findByRole('heading', { name: 'Guía del café' });

    await userEvent.click(screen.getByRole('button', { name: /Artículos científicos/ }));
    await waitFor(() => expect(h.api.list).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'scientific_article' })));

    await userEvent.type(screen.getByRole('searchbox'), 'simena');
    await waitFor(() =>
      expect(h.api.list).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'scientific_article', q: 'simena' })),
    );
    expect(window.location.search).toContain('categoria=scientific_article');
    expect(window.location.search).toContain('q=simena');

    await userEvent.click(screen.getByRole('button', { name: '#ia 1' }));
    await waitFor(() => expect(h.api.list).toHaveBeenLastCalledWith(expect.objectContaining({ tag: 'ia' })));
  });

  it('Limpiar filtros restablece búsqueda, categoría y etiqueta', async () => {
    window.history.replaceState({}, '', '/recursos?q=cafe&categoria=guide');
    render(<ResourcesPage />);
    await screen.findByRole('heading', { name: 'Guía del café' });
    await userEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    await waitFor(() => expect(h.api.list).toHaveBeenLastCalledWith(expect.objectContaining({ q: '', category: '' })));
    expect(window.location.search).toBe('');
  });

  it('muestra skeletons, estado vacío (con y sin filtros) y error con reintento', async () => {
    h.api.list.mockReturnValueOnce(new Promise(() => undefined));
    const first = render(<ResourcesPage />);
    expect(first.container.querySelector('.rc-skeleton')).not.toBeNull();
    first.unmount();

    h.api.list.mockResolvedValue(listResponse([], { counts: {} as Record<string, number>, tags: [] }));
    const empty = render(<ResourcesPage />);
    expect(await screen.findByText('Aún no hay recursos publicados')).toBeInTheDocument();
    empty.unmount();

    window.history.replaceState({}, '', '/recursos?q=zzz');
    render(<ResourcesPage />);
    expect(await screen.findByText('Sin resultados con estos filtros')).toBeInTheDocument();
  });

  it('error de red: mensaje y botón Reintentar', async () => {
    h.api.list.mockRejectedValueOnce(new Error('network'));
    render(<ResourcesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar la biblioteca');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Guía del café' })).toBeInTheDocument();
  });

  it('paginación: anterior/siguiente piden la página correspondiente', async () => {
    h.api.list.mockResolvedValue(listResponse([resource({})], { total: 20, page_size: 9 }));
    render(<ResourcesPage />);
    await screen.findByText('Página 1 de 3');
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente →' }));
    await waitFor(() => expect(h.api.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
  });

  it('la tarjeta usa la miniatura real o un ícono (nunca una imagen inventada)', async () => {
    h.api.list.mockResolvedValue(listResponse([resource({ thumbnail_url: 'https://x.supabase.co/sign/t.png' }), ARTICLE]));
    const { container } = render(<ResourcesPage />);
    await screen.findByRole('heading', { name: 'Guía del café' });
    expect(container.querySelectorAll('img.res-thumb')).toHaveLength(1);
    expect(container.querySelectorAll('.res-thumb-fallback')).toHaveLength(1);
  });

  it('no ofrece enlaces de descarga ficticios en las tarjetas', async () => {
    const { container } = render(<ResourcesPage />);
    await screen.findByRole('heading', { name: 'Guía del café' });
    expect(container.querySelector('a[download]')).toBeNull();
    expect(container.querySelector('a[href="#"]')).toBeNull();
  });
});

describe('ResourceDetailPage', () => {
  it('artículo: autores, congreso, DOI y enlace al editor; sin descarga ficticia', async () => {
    h.api.get.mockResolvedValue({ data: ARTICLE });
    render(<ResourceDetailPage slug="articulo-ia" />);
    expect(await screen.findByRole('heading', { name: 'Hybrid AI Architecture' })).toBeInTheDocument();
    expect(screen.getByText('Simena Dinas · Jaime Andrés Cardona Montero')).toBeInTheDocument();
    expect(screen.getByText('IEEE CONCAPAN XLIII, 2025')).toBeInTheDocument();
    const doi = screen.getByRole('link', { name: 'Ver publicación (DOI)' });
    expect(doi).toHaveAttribute('href', 'https://doi.org/10.1109/CONCAPAN66820.2025.11512437');
    expect(doi).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(screen.queryByRole('button', { name: /Descargar/ })).not.toBeInTheDocument();
    expect(h.api.fileLink).not.toHaveBeenCalled();
  });

  it('video: reproduce desde la URL firmada sin descargar el archivo completo', async () => {
    h.api.get.mockResolvedValue({ data: VIDEO });
    h.api.fileLink.mockResolvedValue({ data: { url: 'https://x.supabase.co/sign/v.mp4?token=1', expires_in: 1800 } });
    const { container } = render(<ResourceDetailPage slug="video-1" />);
    await waitFor(() => expect(container.querySelector('video')).not.toBeNull());
    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video.getAttribute('src')).toBe('https://x.supabase.co/sign/v.mp4?token=1');
    expect(video.getAttribute('preload')).toBe('metadata');
  });

  it('PDF: vista previa y descarga mediante URL firmada', async () => {
    h.api.get.mockResolvedValue({ data: resource({}) });
    h.api.fileLink.mockResolvedValue({ data: { url: 'https://x.supabase.co/sign/g.pdf?token=1', expires_in: 1800 } });
    const { container } = render(<ResourceDetailPage slug="guia-cafe" />);
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    expect(h.api.fileLink).toHaveBeenCalledWith('guia-cafe');
    const original = window.location;
    Object.defineProperty(window, 'location', { value: { ...original, assign: vi.fn() }, configurable: true });
    try {
      await userEvent.click(screen.getByRole('button', { name: /Descargar/ }));
      await waitFor(() => expect(h.api.fileLink).toHaveBeenCalledWith('guia-cafe', true));
    } finally {
      Object.defineProperty(window, 'location', { value: original, configurable: true });
    }
  });

  it('borrador/archivado/inexistente: 404 sin revelar el contenido', async () => {
    h.api.get.mockRejectedValue({ response: { status: 404 } });
    render(<ResourceDetailPage slug="borrador" />);
    expect(await screen.findByText('Recurso no disponible')).toBeInTheDocument();
    expect(h.api.fileLink).not.toHaveBeenCalled();
  });

  it('el regreso conserva la búsqueda de la biblioteca y hay migas de pan', async () => {
    window.sessionStorage.setItem('raices-resources-search', '?q=cafe&categoria=guide');
    h.api.get.mockResolvedValue({ data: resource({}) });
    h.api.fileLink.mockResolvedValue({ data: { url: 'https://x/y.pdf', expires_in: 1 } });
    render(<ResourceDetailPage slug="guia-cafe" />);
    await screen.findByRole('heading', { name: 'Guía del café' });
    const crumbs = screen.getByRole('navigation', { name: 'Ruta de navegación' });
    expect(within(crumbs).getByRole('link', { name: 'Recursos' })).toHaveAttribute('href', '/recursos?q=cafe&categoria=guide');
    await userEvent.click(screen.getByRole('button', { name: '← Volver a la biblioteca' }));
    expect(window.location.pathname + window.location.search).toBe('/recursos?q=cafe&categoria=guide');
  });
});

function adminRow(over: Partial<ResourceAdmin> = {}): ResourceAdmin {
  return { ...resource({ has_file: false, file_kind: null }), id: 'r1', status: 'draft', has_thumbnail: false, original_filename: null,
    readiness: ['Sube el archivo o registra un enlace externo autorizado.'], created_at: null, updated_at: null, ...over };
}

function renderAdmin(status: 'authenticated' | 'anonymous' = 'authenticated') {
  render(
    <AuthContext.Provider value={{ ...defaultAuthValue, status, user: status === 'authenticated' ? { id: 'u1', email: 'a@b.co' } : null }}>
      <ResourcesAdminPage />
    </AuthContext.Provider>,
  );
}

describe('ResourcesAdminPage (protegida)', () => {
  it('anónimo y usuario sin permiso ven "Acceso restringido" y no se cargan datos de administración', async () => {
    renderAdmin('anonymous');
    expect(await screen.findByText('Acceso restringido')).toBeInTheDocument();
    expect(h.api.admin.list).not.toHaveBeenCalled();
  });

  it('cuenta autenticada sin permisos de contenido: acceso restringido', async () => {
    h.api.admin.me.mockResolvedValue({ data: { is_content_admin: false } });
    renderAdmin();
    expect(await screen.findByText(/no tiene permisos de administración/)).toBeInTheDocument();
    expect(h.api.admin.list).not.toHaveBeenCalled();
  });

  it('administrador: lista recursos con estado y crea un borrador', async () => {
    h.api.admin.me.mockResolvedValue({ data: { is_content_admin: true } });
    h.api.admin.list.mockResolvedValue({ data: { data: [adminRow()], total: 1, page: 1, page_size: 100, counts: { draft: 1 } } });
    h.api.admin.create.mockResolvedValue({ data: adminRow({ id: 'new', title: 'Nuevo' }) });
    renderAdmin();
    expect(await screen.findByText('Guía del café')).toBeInTheDocument();
    expect(screen.getByText('Borrador')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '+ Nuevo recurso' }));
    await userEvent.type(screen.getByLabelText('Título'), 'Nuevo recurso');
    await userEvent.click(screen.getByRole('button', { name: 'Crear borrador' }));
    await waitFor(() => expect(h.api.admin.create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Nuevo recurso', category: 'guide' })));
    expect(await screen.findByText(/creado como borrador/)).toBeInTheDocument();
    expect(screen.getByLabelText('Subir archivo')).toBeInTheDocument();
  });

  it('Publicar está bloqueado mientras falten requisitos y se habilita cuando el recurso está completo', async () => {
    h.api.admin.me.mockResolvedValue({ data: { is_content_admin: true } });
    h.api.admin.list.mockResolvedValue({ data: { data: [adminRow()], total: 1, page: 1, page_size: 100, counts: { draft: 1 } } });
    renderAdmin();
    await userEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(screen.getByRole('button', { name: 'Publicar' })).toBeDisabled();
    expect(screen.getByText(/Sube el archivo o registra un enlace/)).toBeInTheDocument();
  });

  it('subida con progreso real: pide URL, sube, verifica y registra', async () => {
    h.api.admin.me.mockResolvedValue({ data: { is_content_admin: true } });
    h.api.admin.list.mockResolvedValue({ data: { data: [adminRow()], total: 1, page: 1, page_size: 100, counts: { draft: 1 } } });
    h.api.admin.uploadUrl.mockResolvedValue({ data: { upload_url: 'https://x/up', path: 'documents/r1/a.pdf', token: 't', expires_in: 1, max_bytes: 1, content_type: 'application/pdf' } });
    h.upload.mockImplementation(async (_u: unknown, _f: unknown, onProgress: (n: number) => void) => {
      onProgress(0.5);
      onProgress(1);
    });
    h.api.admin.uploadComplete.mockResolvedValue({ data: adminRow({ has_file: true, original_filename: 'guia.pdf', readiness: [] }) });
    renderAdmin();
    await userEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    const file = new File(['%PDF-1.7'], 'guia.pdf', { type: 'application/pdf' });
    await userEvent.upload(screen.getByLabelText('Subir archivo'), file);

    await waitFor(() => expect(h.api.admin.uploadUrl).toHaveBeenCalledWith('r1', expect.objectContaining({ kind: 'file', filename: 'guia.pdf', content_type: 'application/pdf' })));
    expect(h.upload).toHaveBeenCalled();
    await waitFor(() => expect(h.api.admin.uploadComplete).toHaveBeenCalledWith('r1', expect.objectContaining({ path: 'documents/r1/a.pdf' })));
    expect(await screen.findByText(/Cargado: guia.pdf/)).toBeInTheDocument();
  });

  it('error de subida: muestra el motivo y no registra el archivo', async () => {
    h.api.admin.me.mockResolvedValue({ data: { is_content_admin: true } });
    h.api.admin.list.mockResolvedValue({ data: { data: [adminRow()], total: 1, page: 1, page_size: 100, counts: { draft: 1 } } });
    h.api.admin.uploadUrl.mockRejectedValue({ response: { data: { detail: 'Extensión no permitida para esta categoría.' } } });
    renderAdmin();
    await userEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    await userEvent.upload(screen.getByLabelText('Subir archivo'), new File(['x'], 'guia.pdf', { type: 'application/pdf' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Extensión no permitida');
    expect(h.api.admin.uploadComplete).not.toHaveBeenCalled();
  });
});
