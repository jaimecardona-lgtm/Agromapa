import { apiClient } from '@/services/api';

export type ResourceCategory = 'video' | 'document' | 'guide' | 'template' | 'scientific_article';
export type ResourceStatus = 'draft' | 'published' | 'archived';

export const CATEGORY_LABELS: Record<ResourceCategory, string> = {
  video: 'Videos',
  document: 'Documentos',
  guide: 'Guías',
  template: 'Plantillas',
  scientific_article: 'Artículos científicos',
};

export const CATEGORY_SINGULAR: Record<ResourceCategory, string> = {
  video: 'Video',
  document: 'Documento',
  guide: 'Guía',
  template: 'Plantilla',
  scientific_article: 'Artículo científico',
};

export const CATEGORY_ICONS: Record<ResourceCategory, string> = {
  video: '🎬',
  document: '📄',
  guide: '📖',
  template: '🧾',
  scientific_article: '🔬',
};

export const CATEGORY_ORDER: ResourceCategory[] = ['video', 'document', 'guide', 'template', 'scientific_article'];

export interface ResourcePublic {
  slug: string;
  title: string;
  description: string;
  category: ResourceCategory;
  tags: string[];
  authors: string[];
  publication_year: number | null;
  venue: string | null;
  doi: string | null;
  doi_url: string | null;
  external_url: string | null;
  thumbnail_url: string | null;
  has_file: boolean;
  file_kind: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  published_at: string | null;
}

export interface ResourceListResponse {
  data: ResourcePublic[];
  total: number;
  page: number;
  page_size: number;
  counts: Record<string, number>;
  tags: { tag: string; count: number }[];
}

export interface ResourceListParams {
  q?: string;
  category?: string;
  tag?: string;
  year?: number;
  page?: number;
  page_size?: number;
}

export interface ResourceAdmin extends ResourcePublic {
  id: string;
  status: ResourceStatus;
  has_thumbnail: boolean;
  original_filename: string | null;
  readiness: string[];
  created_at: string | null;
  updated_at: string | null;
}

export interface ResourceAdminList {
  data: ResourceAdmin[];
  total: number;
  page: number;
  page_size: number;
  counts: Record<string, number>;
}

export interface ResourceInput {
  title: string;
  description: string;
  category: ResourceCategory;
  tags: string[];
  authors: string[];
  publication_year: number | null;
  venue: string | null;
  doi: string | null;
  external_url: string | null;
}

export interface UploadUrl {
  upload_url: string;
  path: string;
  token: string;
  expires_in: number;
  max_bytes: number;
  content_type: string;
}

function clean(params: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
}

export const resourcesApi = {
  list: (params: ResourceListParams) =>
    apiClient.get<ResourceListResponse>('/api/resources', { params: clean({ ...params }) }),
  get: (slug: string) => apiClient.get<ResourcePublic>(`/api/resources/${encodeURIComponent(slug)}`),
  fileLink: (slug: string, download = false) =>
    apiClient.get<{ url: string; expires_in: number; filename: string | null; mime_type: string | null }>(
      `/api/resources/${encodeURIComponent(slug)}/file`,
      { params: download ? { download: true } : undefined },
    ),
  admin: {
    me: () => apiClient.get<{ is_content_admin: boolean }>('/api/admin/me'),
    list: (params: { status?: string; category?: string; q?: string; page?: number; page_size?: number }) =>
      apiClient.get<ResourceAdminList>('/api/admin/resources', { params: clean({ ...params }) }),
    get: (id: string) => apiClient.get<ResourceAdmin>(`/api/admin/resources/${id}`),
    create: (input: ResourceInput) => apiClient.post<ResourceAdmin>('/api/admin/resources', input),
    update: (id: string, input: Partial<ResourceInput>) => apiClient.patch<ResourceAdmin>(`/api/admin/resources/${id}`, input),
    publish: (id: string) => apiClient.post<ResourceAdmin>(`/api/admin/resources/${id}/publish`),
    unpublish: (id: string) => apiClient.post<ResourceAdmin>(`/api/admin/resources/${id}/unpublish`),
    archive: (id: string) => apiClient.post<ResourceAdmin>(`/api/admin/resources/${id}/archive`),
    uploadUrl: (id: string, body: { kind: 'file' | 'thumbnail'; filename: string; content_type: string; size: number }) =>
      apiClient.post<UploadUrl>(`/api/admin/resources/${id}/upload-url`, body),
    uploadComplete: (id: string, body: { kind: 'file' | 'thumbnail'; path: string; original_filename?: string }) =>
      apiClient.post<ResourceAdmin>(`/api/admin/resources/${id}/upload-complete`, body),
  },
};

/**
 * Sube un archivo DIRECTO a Supabase Storage por la URL firmada (no pasa por FastAPI) y reporta el progreso real.
 * Usa XHR porque fetch no expone el progreso de subida.
 */
export function uploadToSignedUrl(
  upload: Pick<UploadUrl, 'upload_url' | 'content_type'>,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', upload.upload_url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`La subida falló (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error('Error de red durante la subida.'));
    xhr.onabort = () => reject(new Error('Subida cancelada.'));
    signal?.addEventListener('abort', () => xhr.abort());
    // Mismo formato que supabase-js uploadToSignedUrl: multipart con el archivo en el campo vacío.
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('', new File([file], file.name, { type: upload.content_type }));
    xhr.send(form);
  });
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1).replace('.', ',')} ${units[unit]}`;
}
