import { describe, expect, it, vi } from 'vitest';
import { apiClient, api } from '@/services/api';

describe('contrato de rendimiento del cliente HTTP', () => {
  it('toda petición tiene un timeout (sin spinners infinitos)', () => {
    expect(apiClient.defaults.timeout).toBeGreaterThan(0);
  });

  it('los listados sin mapa piden territorios sin geometría', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [] } });
    await api.territories.getDepartments({ geometry: false });
    await api.territories.getMunicipalities('76', { geometry: false });
    await api.territories.getDepartments();
    expect(get.mock.calls[0][1]?.params).toEqual({ geometry: false });
    expect(get.mock.calls[1][1]?.params).toEqual({ geometry: false });
    expect(get.mock.calls[2][1]?.params).toBeUndefined();
    get.mockRestore();
  });
});
