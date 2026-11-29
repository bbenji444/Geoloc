/**
 * Hoja que sube desde abajo en el celular (Benji, 11/11/2026 en el monitor;
 * 27/11/2026 en «Localizar»: «tiene que estar pensado como si fuera para
 * teléfono»).
 *
 * Adaptada del monitor, donde era una hoja que se abría y se cerraba. Aquí
 * siempre está, como en las aplicaciones de mapas, con tres alturas:
 * - **baja** (`peek`): solo lo de arriba (`header`, la barra de búsqueda); el
 *   globo queda a la vista;
 * - **media** (`half`): la mitad de la pantalla; arriba se ve el globo volar;
 * - **alta** (`full`): casi toda la pantalla, para leer la ficha.
 *
 * Se cambia de altura:
 * - arrastrando el asa, o el contenido cuando ya está hasta arriba (hacia
 *   abajo baja; hacia arriba sube antes de desplazarse);
 * - tocando el asa (baja → media → alta → media), también con el teclado;
 * - desde fuera (`snap`), por ejemplo al buscar o al llegar un resultado.
 *
 * Es un poco transparente, para que se adivine el globo detrás, y sube junto
 * con el teclado del teléfono (`visualViewport`). Respeta la barra de abajo
 * del teléfono (`safe-area-inset-bottom`). Avisa cuánto tapa
 * (`onCoverChange`) para que el globo centre sus vuelos en lo que queda
 * libre.
 *
 * Se dibuja en `document.body` (portal): así queda encima de todo, aunque el
 * globo o los paneles tengan su propio apilamiento.
 *
 * No hace: no decide qué se muestra; muestra lo que le pasan.
 */
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type SheetSnap = 'peek' | 'half' | 'full';

// La altura media: la mitad de la pantalla.
const HALF_SHARE = 0.5;
// Lo que queda libre arriba de la hoja alta, bajo el encabezado (px).
const FULL_TOP_GAP_PX = 12;
// Un arrastre más rápido que esto (px por ms) se toma como «lanzar» la hoja.
const FLING_SPEED = 0.5;
// Lo que hay que mover el dedo (px) para que cuente como arrastre y no toque.
const DRAG_SLOP_PX = 6;
const ORDER: readonly SheetSnap[] = ['peek', 'half', 'full'];

interface PhoneSheetProps {
  /** Nombre de la hoja para el lector de pantalla. */
  label: string;
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  /** Lo que siempre se ve, arriba (la barra de búsqueda). */
  header: ReactNode;
  children: ReactNode;
  /** Cuántos píxeles de pantalla tapa la hoja (sin contar el teclado). */
  onCoverChange?: (px: number) => void;
}

/** Cuánto tapa el teclado del teléfono (0 si no hay o si ya se encoge la página). */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const update = () => {
      setInset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}

/** Las tres alturas, en píxeles, para la pantalla de ahora. */
function snapHeights(peek: number): Record<SheetSnap, number> {
  const screen = window.innerHeight;
  const headerBottom = document.querySelector('.encabezado')?.getBoundingClientRect().bottom ?? 0;
  const full = Math.max(peek, screen - headerBottom - FULL_TOP_GAP_PX);
  const half = Math.min(full, Math.max(peek, Math.round(screen * HALF_SHARE)));
  return { peek, half, full };
}

/** La altura más cercana a donde se soltó, o la siguiente si se lanzó. */
function settleSnap(height: number, speed: number, heights: Record<SheetSnap, number>): SheetSnap {
  if (Math.abs(speed) > FLING_SPEED) {
    const sorted = ORDER.filter((snap) =>
      speed > 0 ? heights[snap] > height : heights[snap] < height,
    );
    const next = speed > 0 ? sorted[0] : sorted.at(-1);
    if (next) return next;
  }
  return ORDER.reduce((best, snap) =>
    Math.abs(heights[snap] - height) < Math.abs(heights[best] - height) ? snap : best,
  );
}

export function PhoneSheet({
  label,
  snap,
  onSnapChange,
  header,
  children,
  onCoverChange,
}: PhoneSheetProps) {
  const headerRef = useRef<HTMLDivElement>(null);
  const safeRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState(0);
  const [, setScreenTick] = useState(0);
  // Altura mientras se arrastra (null = la de `snap`).
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const keyboard = useKeyboardInset();
  const onSnapRef = useRef(onSnapChange);
  useEffect(() => {
    onSnapRef.current = onSnapChange;
  }, [onSnapChange]);

  // Lo de arriba cambia de alto (una lista pegada, un aviso): la altura baja lo sigue.
  useLayoutEffect(() => {
    const element = headerRef.current;
    if (!element) return undefined;
    // La altura baja deja también el espacio de la barra de abajo del teléfono.
    const measure = () => {
      const safe = safeRef.current?.getBoundingClientRect().height ?? 0;
      setPeek(Math.ceil(element.getBoundingClientRect().height + safe));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  // Al girar el teléfono o cambiar el tamaño, se recalculan las alturas.
  useEffect(() => {
    const onResize = () => {
      setScreenTick((tick) => tick + 1);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const heights = snapHeights(peek);
  const height = dragHeight ?? heights[snap];
  const cover = heights[snap];
  // Lo que leen los gestos (siempre la versión vigente).
  const heightsRef = useRef(heights);
  const snapRef = useRef(snap);
  useLayoutEffect(() => {
    heightsRef.current = heights;
    snapRef.current = snap;
  });

  useEffect(() => {
    onCoverChange?.(cover);
  }, [onCoverChange, cover]);

  // Con la hoja baja el contenido no se ve: tampoco se alcanza con el teclado
  // ni con el lector de pantalla. (React 18 no conoce el atributo `inert`.)
  const hidden = snap === 'peek' && dragHeight === null;
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.inert = hidden;
  }, [hidden]);

  /**
   * Arrastre con eventos táctiles no pasivos, como en el monitor: así se
   * frena el desplazamiento del navegador solo cuando la hoja se mueve; en los
   * demás casos el contenido se desplaza normal.
   */
  const followFinger = useCallback((element: HTMLElement, fromContent: boolean) => {
    let startY: number | null = null;
    let startHeight = 0;
    let lastY = 0;
    let lastTime = 0;
    let speed = 0;
    let dragging = false;
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      startY = touch.clientY;
      lastY = touch.clientY;
      lastTime = event.timeStamp;
      startHeight = heightsRef.current[snapRef.current];
      speed = 0;
      dragging = false;
    };
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (startY === null || !touch) return;
      const dy = touch.clientY - startY;
      if (!dragging) {
        if (Math.abs(dy) < DRAG_SLOP_PX) return;
        // Desde el contenido: hacia abajo solo si ya está hasta arriba; hacia
        // arriba solo si la hoja todavía puede crecer.
        const atTop = element.scrollTop <= 0;
        const canGrow = snapRef.current !== 'full';
        if (fromContent && !((dy > 0 && atTop) || (dy < 0 && canGrow))) {
          startY = null;
          return;
        }
        dragging = true;
      }
      event.preventDefault();
      const { peek: min, full: max } = heightsRef.current;
      setDragHeight(Math.min(max, Math.max(min, startHeight - dy)));
      const elapsed = Math.max(1, event.timeStamp - lastTime);
      speed = (lastY - touch.clientY) / elapsed;
      lastY = touch.clientY;
      lastTime = event.timeStamp;
    };
    const onEnd = () => {
      if (dragging && startY !== null) {
        const finalHeight = startHeight - (lastY - startY);
        onSnapRef.current(settleSnap(finalHeight, speed, heightsRef.current));
      }
      setDragHeight(null);
      startY = null;
      dragging = false;
    };
    element.addEventListener('touchstart', onStart, { passive: true });
    element.addEventListener('touchmove', onMove, { passive: false });
    element.addEventListener('touchend', onEnd);
    element.addEventListener('touchcancel', onEnd);
    return () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
      element.removeEventListener('touchend', onEnd);
      element.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  const handleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const handle = handleRef.current;
    const body = bodyRef.current;
    if (!handle || !body) return undefined;
    const stopHandle = followFinger(handle, false);
    const stopBody = followFinger(body, true);
    return () => {
      stopHandle();
      stopBody();
    };
  }, [followFinger]);

  const nextSnap: SheetSnap = snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half';

  return createPortal(
    <div
      role="region"
      aria-label={label}
      data-snap={snap}
      data-dragging={dragHeight !== null ? '' : undefined}
      className="hoja-localizar fixed right-0 left-[var(--dock-w)] z-[40] flex flex-col"
      style={{ height, bottom: keyboard }}
    >
      <button
        ref={handleRef}
        type="button"
        aria-label={snap === 'full' ? 'Mostrar menos' : 'Mostrar más'}
        aria-expanded={snap !== 'peek'}
        onClick={() => {
          onSnapChange(nextSnap);
        }}
        className="hoja-localizar__asa"
      >
        <span aria-hidden="true" />
      </button>
      <div ref={safeRef} aria-hidden="true" className="hoja-localizar__seguro" />
      <div ref={headerRef} className="shrink-0 px-4 pt-6 pb-3">
        {header}
      </div>
      <div
        ref={bodyRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
