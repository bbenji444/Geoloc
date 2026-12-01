/**
 * La sesión de la persona con TanStack Query (ADR-0042 y ADR-0043).
 *
 * `useMe` dice quién entró: `null` si no hay sesión (la pantalla muestra
 * «Entrar»). Al entrar, salir o vencerse la sesión se **vacía toda la caché**:
 * en un equipo compartido, la siguiente persona no debe ver ni un dato de la
 * anterior.
 */
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { type Me, type Section, changePassword, getMe, logout } from '../services/auth';
import { ApiError, isSessionHeld, SESSION_EXPIRED_EVENT } from '../services/http';
import { useGlobeStore } from '../store/globe';
import { useSessionStore } from '../store/session';

const ME_KEY = ['auth', 'me'] as const;

/**
 * Cambia de persona (o a nadie) y borra todo lo demás de la caché.
 *
 * Primero se cambia `me` (la pantalla deja de mostrar el módulo) y después se
 * borra lo demás; `me` no se borra, solo se reemplaza, para que la pantalla
 * que lo observa se entere.
 */
function switchPerson(client: QueryClient, me: Me | null): void {
  client.setQueryData(ME_KEY, me);
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_KEY[0] });
  // La ubicación abierta en el globo y el historial eran de la persona anterior.
  useGlobeStore.getState().setTarget(null);
  useSessionStore.getState().clear();
}

async function meOrNull(signal?: AbortSignal): Promise<Me | null> {
  try {
    return await getMe(signal);
  } catch (error) {
    // Mientras copia su propia llave nueva, se queda quien estaba (holdSession).
    if (error instanceof ApiError && error.code === 'auth_required' && !isSessionHeld()) {
      return null;
    }
    throw error;
  }
}

/** Quién soy (`null` sin sesión). Escucha cuando la API dice que la sesión terminó. */
export function useMe() {
  const client = useQueryClient();
  useEffect(() => {
    const onExpired = () => {
      // Un 401 de /auth/me sin sesión es lo normal: solo cuenta si había alguien.
      if (client.getQueryData(ME_KEY)) switchPerson(client, null);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    };
  }, [client]);
  return useQuery({
    queryKey: ME_KEY,
    queryFn: ({ signal }) => meOrNull(signal),
    retry: false,
    staleTime: Infinity,
    // Al volver a la pestaña se pregunta otra vez quién es: si ya se salió de
    // Oráculo en otra pestaña, la pantalla se cierra en ese momento (ADR-0123).
    refetchOnWindowFocus: 'always',
  });
}

/**
 * Para el último paso del ingreso: deja entrar a la persona que respondió la
 * API (y olvida todo lo de la anterior).
 */
/**
 * Usuario de quien usa la pantalla, leído de lo ya cargado (sin pedirlo).
 *
 * Returns:
 *   El `username`, o `null` si todavía no se sabe quién entró.
 */
export function useSignedInUsername(): string | null {
  return useQueryClient().getQueryData<Me>(ME_KEY)?.username ?? null;
}

/**
 * Si el rol de quien usa la pantalla tiene una sección, leído de lo ya
 * cargado (sin pedirlo). Al cambiar de persona se monta todo de nuevo
 * (`App.tsx`), así que no hace falta escuchar cambios.
 *
 * Returns:
 *   `false` también si todavía no se sabe quién entró.
 */
export function useHasSection(section: Section): boolean {
  return useQueryClient().getQueryData<Me>(ME_KEY)?.sections.includes(section) ?? false;
}

export function useOpenSession(): (me: Me) => void {
  const client = useQueryClient();
  return (me) => {
    switchPerson(client, me);
  };
}

/** Cambiar mi contraseña (las demás sesiones de la persona se cierran). */
export function useChangePassword() {
  return useMutation({
    mutationFn: ({ current, next }: { current: string; next: string }) =>
      changePassword(current, next),
  });
}

/** Salir: cierra la sesión y olvida todo lo cargado. */
export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSettled: () => {
      switchPerson(client, null);
    },
  });
}
