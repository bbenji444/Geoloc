/**
 * Mantiene la pantalla al día sola: abre **una** conexión de avisos en vivo
 * por pestaña (`hooks/liveUpdates.ts`, ADR-0007) y, con cada aviso, vuelve a
 * pedir lo que cambió (historial, «Automáticas», «Casos») con TanStack Query.
 *
 * Además sube el globito del historial cuando llega el resultado de una
 * búsqueda automática propia y, a un superusuario, le avisa en «Accesos» que
 * hay búsquedas nuevas del equipo (`store/live.ts`).
 *
 * Va dentro de `Localizador` (App.tsx), que se monta de nuevo al cambiar de
 * persona: la conexión de la anterior se cierra al desmontarse.
 *
 * No hace: no dibuja nada ni pide datos por su cuenta.
 */
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';

import { LiveUpdates } from '../hooks/liveUpdates';
import { type OpenEvents, openEvents } from '../services/events';
import { useLiveStore } from '../store/live';
import { useSessionStore } from '../store/session';

interface LiveUpdatesProviderProps {
  /** Si la persona es superusuario (recibe las búsquedas de todos). */
  superuser: boolean;
  /** Cómo abrir el flujo (las pruebas pasan uno de mentira). */
  open?: OpenEvents;
  children: ReactNode;
}

/** La conexión de avisos de la pestaña, mientras haya sesión. */
export function LiveUpdatesProvider({
  superuser,
  open = openEvents,
  children,
}: LiveUpdatesProviderProps) {
  const client = useQueryClient();
  useEffect(() => {
    const live = new LiveUpdates(
      {
        invalidate: (keys) => {
          for (const key of keys) void client.invalidateQueries({ queryKey: [key] });
        },
        automaticArrived: () => {
          useSessionStore.getState().noteAutomaticArrival();
        },
        teamChanged: () => {
          useLiveStore.getState().teamChanged();
        },
      },
      superuser,
      open,
    );
    live.start();
    const onVisibility = () => {
      live.setVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      live.stop();
    };
  }, [client, superuser, open]);
  return children;
}
