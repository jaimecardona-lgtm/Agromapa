import { useEffect, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { resourcesApi } from '@/services/resources';

/** ¿La cuenta actual administra contenido? Solo para MOSTRAR el acceso; la API vuelve a verificarlo siempre. */
export function useContentAdmin(): boolean {
  const { status, user } = useAuth();
  const [isAdmin, setIsAdmin] = useState(false);
  const userId = user?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    if (status !== 'authenticated' || !userId) {
      setIsAdmin(false);
      return undefined;
    }
    resourcesApi.admin
      .me()
      .then((res) => {
        if (!cancelled) setIsAdmin(res.data.is_content_admin === true);
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [status, userId]);

  return isAdmin;
}
