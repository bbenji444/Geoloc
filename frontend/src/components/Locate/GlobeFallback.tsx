/**
 * Lo que sale en lugar del globo 3D cuando no hay gráficos 3D: el globo de
 * respaldo (`FlatGlobe`), un letrero chico que dice qué pasa y los reintentos
 * para volver solo al 3D.
 *
 * Reintenta cada {@link RETRY_EVERY_MS} unas veces y siempre al volver a la
 * pestaña o a la ventana: si el navegador ya deja crear gráficos 3D
 * (`webglAvailable`), pide el globo 3D (`onRestore`). Si Chrome los bloqueó
 * (no deja crear ni uno), el letrero dice que hay que cerrar Chrome entero:
 * recargar no sirve (Benji, 18/12/2026).
 *
 * Lo usa `LocatePage`. No hace: no dibuja en 3D ni recarga la página.
 */
import { useEffect, useState } from 'react';

import { webglAvailable } from '../../map/gpu';
import { TEXTS } from '../../ui/texts';
import { FlatGlobe } from './FlatGlobe';

// Cada 3 s durante un minuto; después, solo al volver a la pestaña o ventana.
const RETRY_EVERY_MS = 3000;
const MAX_TIMED_RETRIES = 20;

interface GlobeFallbackProps {
  /** Pide volver al globo 3D (ya hay gráficos). */
  onRestore: () => void;
  insetLeft: number;
  insetBottom: number;
  insetRight: number;
}

export function GlobeFallback({
  onRestore,
  insetLeft,
  insetBottom,
  insetRight,
}: GlobeFallbackProps) {
  const [blocked, setBlocked] = useState(() => !webglAvailable());

  useEffect(() => {
    const check = () => {
      if (document.hidden) return;
      const available = webglAvailable();
      setBlocked(!available);
      if (available) onRestore();
    };
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries >= MAX_TIMED_RETRIES) window.clearInterval(timer);
      check();
    }, RETRY_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [onRestore]);

  return (
    <>
      <FlatGlobe insetLeft={insetLeft} insetBottom={insetBottom} insetRight={insetRight} />
      <div className="pointer-events-none absolute inset-x-0 bottom-16 flex justify-center px-4">
        <div role="status" className="hud-panel max-w-md px-4 py-2 text-center">
          <p className="text-xs font-semibold text-slate-100">{TEXTS.flatGlobeTitle}</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            {blocked ? TEXTS.flatGlobeBlocked : TEXTS.flatGlobeRetrying}
          </p>
        </div>
      </div>
    </>
  );
}
