/**
 * La ventana de la ficha de un resultado (F7), como la ficha de una nota en
 * el monitor (`ExploreGlobe.tsx` y `NewsCard.tsx` de monitor-noticias): un
 * panel de vidrio con esquinas de mira que flota junto a su número en el
 * globo, unido a él por una línea guía, y que se puede arrastrar.
 *
 * Adentro va la misma ficha de siempre (`LookupCard`: compañía, tiempo,
 * «Compartir», la antena, el radio con su
 * barrita, «Más datos», copiar, «Copiar ficha» y
 * «Automatizar»). Arriba, la barra de la ventana: de dónde agarrarla, «N.º 4
 * · 2 de 5», «‹ anterior» y «siguiente ›» (el orden de la lista,
 * `ui/selection.ts`) y cerrar. Si otros de los que se ven dieron el mismo
 * punto, sus números van debajo y se tocan.
 *
 * - **Computadora y tableta** (`layout="float"`): pegada a la orilla
 *   derecha, debajo del encabezado, a la izquierda de los botones de acercar
 *   y arriba de «Girar el globo», sin encimarse con nada (Benji, 02/12/2026).
 *   Es de vidrio, como los paneles (`styles/vidrio.css`): se ve el mapa
 *   detrás. El globo se corre al hueco entre los paneles y ella
 *   (`insetRight` de `useLocateLayout`) y la línea guía une su número con
 *   la orilla izquierda de la ventana. Si ese hueco queda muy angosto
 *   (~900 px con el panel abierto; `ui/popupDock.ts`), va encima de los
 *   paneles, en el lugar del de más a la izquierda, firme (de vidrio se
 *   leerían las dos cosas a la vez). Se puede arrastrar por su barra.
 * - **Celular** (`layout="sheet"`): sube desde abajo, encima de la hoja de
 *   la consulta, de vidrio con más desenfoque para que el globo luzca y la
 *   hoja de abajo no se lea a través (Benji, 02/12/2026), y avisa cuánto
 *   tapa para que el globo centre arriba de ella.
 *
 * Teclado: Esc la cierra; ← y → van al anterior y al siguiente (salvo
 * escribiendo en un campo o moviendo la barrita del radio). Al cambiar de
 * número, la ficha entra desde el lado hacia donde se va. Con «Reducir
 * movimiento» del sistema, nada se anima (`styles/fichas.css`).
 *
 * El IMEI (en «Más datos») abre la ficha de su equipo si hay quien la dibuje:
 * ver `deviceSheetSlot.tsx`.
 *
 * No hace: no decide cuál está abierta (`openId` de `store/session.ts`) ni
 * mueve la cámara por su cuenta (`hooks/arrivals.ts`).
 */
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';

import { userOpened } from '../../hooks/arrivals';
import { useViewport } from '../../hooks/useViewport';
import { CALLOUT_MARGIN } from '../../map/callout';
import { hasCoordinates, type LookupResult } from '../../services/lookups';
import { useGlobeStore } from '../../store/globe';
import { useMarkerAnchors } from '../../store/markerAnchors';
import { selectedLookups, useSessionStore } from '../../store/session';
import { prefersReducedMotion } from '../../ui/motion';
import { DOCK_WIDTH_PX } from '../../ui/panelCover';
import { MAP_CONTROLS_BOTTOM_PX, MAP_CONTROLS_RIGHT_PX, POPUP_WIDTH_PX } from '../../ui/popupDock';
import { formatPhone } from '../../ui/phone';
import { groupSelection, neighborOf, samePointPeers, selectionOrder } from '../../ui/selection';
import { TEXTS } from '../../ui/texts';
import { GLASS } from '../Explore/ui';
import { Icon } from '../ui/Icon';
import { type DeviceSheetRenderer, renderDeviceSheet as slotRenderer } from './deviceSheetSlot';
import { LookupCard } from './LookupCard';
import { useLocateLayout } from './useLocateLayout';

// La línea guía no llega a las esquinas de mira de la ventana.
const LINE_EDGE_PX = 24;
// Lo que tarda en irse (`ventana-ficha--sale` en styles/fichas.css).
const EXIT_MS = 180;
// La línea guía sale del número y no de su centro (el punto mide ~11 px).
const ANCHOR_DOT_R = 3;
// Teclas que no cuentan como «ir al anterior/siguiente»: se está escribiendo
// o moviendo un control.
const TYPING = 'input, textarea, select, [contenteditable="true"], .maplibregl-map';
// Una ventana encima de todo («Confirmar búsqueda», «Agregar a caso», la ficha
// del equipo…): mientras está abierta, el teclado es de ella.
const MODAL = '[aria-modal="true"]';

type Direction = 'none' | 'next' | 'prev';

interface LookupPopupProps {
  /** Junto a su número (computadora, tableta) o desde abajo (celular). */
  layout: 'float' | 'sheet';
  /** Celular: cuánto tapa la ventana abajo, en pixeles (0 al cerrarse). */
  onCoverChange?: (px: number) => void;
  /**
   * Quién dibuja la ficha del equipo de un IMEI. Si no se da, el del hueco
   * (`deviceSheetSlot.tsx`); con `null`, el IMEI no se toca.
   */
  renderDeviceSheet?: DeviceSheetRenderer | null;
  /**
   * Si «Localizar» está a la vista. La ventana se dibuja en `<body>`, así
   * que el `hidden` de la sección no la esconde: fuera de «Localizar» no se
   * dibuja (y vuelve igual al regresar).
   */
  active?: boolean;
}

/** El alto del encabezado (`--header-h`), en pixeles; 0 si no se puede leer. */
function headerHeight(): number {
  const header = document.querySelector('header');
  return header ? header.getBoundingClientRect().bottom : 0;
}

/** La barra de la ventana: de dónde agarrarla, en qué número va y sus botones. */
function PopupBar({
  result,
  position,
  previous,
  next,
  onClose,
  onPointerDown,
}: {
  result: LookupResult;
  position: { index: number; total: number };
  previous: LookupResult | null;
  next: LookupResult | null;
  onClose: () => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const seq = result.seq === undefined ? '·' : String(result.seq);
  return (
    <div
      className={`ventana-ficha__barra ${onPointerDown ? 'ventana-ficha__barra--arrastre' : ''}`}
      title={onPointerDown ? TEXTS.dragCard : undefined}
      onPointerDown={onPointerDown}
    >
      {/* Seis puntitos dibujados en CSS: el ícono de «agarrar» no viene en
          la lista cerrada de `ui/Icon.tsx` (copiada del monitor). */}
      {onPointerDown && <span aria-hidden="true" className="ventana-ficha__agarre" />}
      <span className="hud-kicker min-w-0 flex-1 truncate text-[9.5px]">
        {TEXTS.cardWindow(seq)}
        {position.total > 1 && (
          <span className="ml-2 font-mono text-slate-400">
            {TEXTS.cardPosition(position.index, position.total)}
          </span>
        )}
      </span>
      {position.total > 1 && (
        <>
          <button
            type="button"
            disabled={!previous}
            onClick={() => {
              if (previous) userOpened(previous);
            }}
            aria-label={TEXTS.previousCard}
            title={`${TEXTS.previousCard} (←)`}
            className="ventana-ficha__boton"
          >
            <Icon name="chevron_left" />
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => {
              if (next) userOpened(next);
            }}
            aria-label={TEXTS.nextCard}
            title={`${TEXTS.nextCard} (→)`}
            className="ventana-ficha__boton"
          >
            <Icon name="chevron_right" />
          </button>
        </>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label={TEXTS.closeCard}
        title={`${TEXTS.closeCard} (Esc)`}
        className="ventana-ficha__boton"
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** «Mismo punto que N.º 11 · N.º 13»: los otros que se ven y dieron la misma antena. */
function SamePoint({ peers }: { peers: readonly LookupResult[] }) {
  if (peers.length === 0) return null;
  return (
    <p className="ventana-ficha__mismo" title={TEXTS.samePointHint}>
      <Icon name="my_location" className="text-sky-300" />
      <span>{TEXTS.samePointAs}</span>
      {peers.map((peer) => (
        <button
          key={peer.lookupId}
          type="button"
          onClick={() => {
            userOpened(peer);
          }}
          aria-label={`${TEXTS.openCard} ${formatPhone(peer.query)}`}
          className="ventana-ficha__chip"
        >
          N.º {peer.seq ?? '·'}
        </button>
      ))}
    </p>
  );
}

export function LookupPopup({
  layout,
  onCoverChange,
  renderDeviceSheet = slotRenderer,
  active = true,
}: LookupPopupProps) {
  const openId = useSessionStore((s) => s.openId);
  const expandedId = useSessionStore((s) => s.expandedId);
  const shown = useSessionStore(useShallow(selectedLookups));
  const result = openId === null ? null : (shown.find((item) => item.lookupId === openId) ?? null);

  // Al cerrarse se queda un momento para irse con su animación.
  const [last, setLast] = useState<LookupResult | null>(null);
  if (result && result !== last) setLast(result);
  const leaving = result === null && last !== null;
  useEffect(() => {
    if (!leaving) return undefined;
    const timer = window.setTimeout(
      () => {
        setLast(null);
      },
      prefersReducedMotion() ? 0 : EXIT_MS,
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [leaving]);
  const current = result ?? last;

  const groups = groupSelection(shown);
  const order = selectionOrder(groups);
  const index = current ? order.findIndex((item) => item.lookupId === current.lookupId) : -1;
  const previous = current ? neighborOf(order, current.lookupId, -1) : null;
  const next = current ? neighborOf(order, current.lookupId, 1) : null;
  const peers = current ? samePointPeers(groups, current.lookupId) : [];

  // Hacia dónde se fue: la ficha nueva entra desde ese lado. Al cambiar de
  // número también se cierra la ficha del equipo y se olvida el arrastre.
  const [view, setView] = useState<{ id: number | null; index: number; direction: Direction }>({
    id: null,
    index: -1,
    direction: 'none',
  });
  const [deviceImei, setDeviceImei] = useState<string | null>(null);
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  if (current && current.lookupId !== view.id) {
    setView({
      id: current.lookupId,
      index,
      direction: view.id === null ? 'none' : index >= view.index ? 'next' : 'prev',
    });
    setDeviceImei(null);
  }
  if (!current && view.id !== null) {
    setView({ id: null, index: -1, direction: 'none' });
    setDrag({ dx: 0, dy: 0 });
  }

  const close = () => {
    useSessionStore.getState().openCard(null);
  };

  // Teclado: Esc cierra; ← y → recorren la lista.
  const windowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openId === null) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (deviceImei !== null || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      // Esc en «Confirmar búsqueda» cerraba esa ventana y también esta ficha
      // detrás (QA, 03/12/2026); las flechas la cambiaban sin verla. Se mira
      // también de dónde salió la tecla: el Esc de esa ventana llega primero
      // y, para cuando llega aquí, React ya la quitó de la página.
      if (document.querySelector(MODAL) !== null || target?.closest(MODAL)) return;
      const typing = target !== null && target.closest(TYPING) !== null;
      const inside = target !== null && windowRef.current?.contains(target) === true;
      if (event.key === 'Escape') {
        // Esc en el buscador o el historial es de ellos (borran lo escrito).
        if (typing && !inside) return;
        useSessionStore.getState().openCard(null);
        return;
      }
      if (typing) return;
      if (event.key === 'ArrowLeft' && previous) userOpened(previous);
      if (event.key === 'ArrowRight' && next) userOpened(next);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [openId, deviceImei, previous, next]);

  // Su número late en el globo mientras el ratón está sobre la ventana.
  const onHover = (hovering: boolean) => {
    if (current) useSessionStore.getState().hover(hovering ? current.lookupId : null);
  };

  // --- Medidas y lugar -------------------------------------------------------
  const viewport = useViewport();
  const { popupDock: dock } = useLocateLayout();
  const earth = useGlobeStore((s) => s.earth);
  const anchor = useMarkerAnchors((s) => (openId === null ? undefined : s.anchors[openId]));
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const node = windowRef.current;
    if (!node) return undefined;
    const measure = () => {
      setHeight(node.offsetHeight);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [current?.lookupId, layout]);

  // Celular: cuánto tapa abajo.
  const shownHeight = current ? height : 0;
  useEffect(() => {
    if (layout === 'sheet') onCoverChange?.(leaving ? 0 : shownHeight);
  }, [layout, shownHeight, leaving, onCoverChange]);
  useEffect(
    () => () => {
      onCoverChange?.(0);
    },
    [onCoverChange],
  );

  // Arrastrar la ventana por su barra (como la ficha del monitor).
  const dragStart = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    if (event.target.closest('a, button, input, select, textarea')) return;
    dragStart.current = { x: event.clientX, y: event.clientY, ...drag };
    event.currentTarget.setPointerCapture(event.pointerId);
    // Sin esto, arrastrar seleccionaba el texto de la ficha.
    event.preventDefault();
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStart.current;
    if (!start) return;
    setDrag({ dx: start.dx + event.clientX - start.x, dy: start.dy + event.clientY - start.y });
  };
  const endDrag = () => {
    dragStart.current = null;
  };

  if (!current || !active) return null;

  const card = (
    <LookupCard
      key={current.lookupId}
      result={current}
      bare
      expanded={current.lookupId === expandedId}
      onHover={onHover}
      onImeiClick={
        renderDeviceSheet
          ? (imei) => {
              setDeviceImei(imei);
            }
          : undefined
      }
      seqAction={(seq) => {
        const target = shown.find((item) => item.seq === seq);
        return target
          ? () => {
              userOpened(target);
            }
          : undefined;
      }}
    />
  );
  const motion = leaving ? 'ventana-ficha--sale' : 'ventana-ficha--entra';
  const body = (
    <>
      <SamePoint peers={peers} />
      <div
        key={current.lookupId}
        className={`ventana-ficha__cuerpo ficha-cambio--${view.direction}`}
      >
        {card}
      </div>
    </>
  );
  const bar = (withDrag: boolean) => (
    <PopupBar
      result={current}
      position={{ index: index + 1, total: order.length }}
      previous={previous}
      next={next}
      onClose={close}
      onPointerDown={withDrag ? startDrag : undefined}
    />
  );
  const device =
    deviceImei !== null && renderDeviceSheet
      ? renderDeviceSheet({
          imei: deviceImei,
          onClose: () => {
            setDeviceImei(null);
          },
        })
      : null;
  const label = TEXTS.cardWindow(current.seq === undefined ? '·' : String(current.seq));

  if (layout === 'sheet') {
    return createPortal(
      <>
        <div
          ref={windowRef}
          role="dialog"
          aria-label={label}
          className={`ventana-ficha ventana-ficha--hoja panel-vidrio ${GLASS} ${motion}`}
        >
          {bar(false)}
          <div className="ventana-ficha__desliza">{body}</div>
        </div>
        {device}
      </>,
      document.body,
    );
  }

  // --- Computadora y tableta: a la derecha (o encima de los paneles) ----------
  const top = headerHeight();
  const onRight = dock === 'right';
  const width = Math.min(POPUP_WIDTH_PX, viewport.width - 2 * CALLOUT_MARGIN);
  // A la derecha termina arriba de «Girar el globo»; encima de los paneles,
  // a la izquierda, no hay botones abajo.
  const bottom = onRight
    ? viewport.height - MAP_CONTROLS_BOTTOM_PX - CALLOUT_MARGIN
    : viewport.height - CALLOUT_MARGIN;
  const docked = {
    left: onRight
      ? viewport.width - MAP_CONTROLS_RIGHT_PX - CALLOUT_MARGIN - width
      : DOCK_WIDTH_PX + CALLOUT_MARGIN,
    top: top + CALLOUT_MARGIN,
  };
  const maxHeight = Math.max(0, bottom - docked.top);
  const boxHeight = Math.min(height, maxHeight);
  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(min, max), Math.max(min, value));
  const visible = anchor?.visible === true && hasCoordinates(current);
  // La línea llega a la orilla de la ventana que mira al globo, a la altura
  // del número (sin pasar de las esquinas de mira).
  const edgeX = onRight ? docked.left : docked.left + width;
  const edgeY = clamp(
    anchor?.y ?? 0,
    docked.top + LINE_EDGE_PX,
    docked.top + boxHeight - LINE_EDGE_PX,
  );
  // Arrastrada: se suma lo que se movió, sin salirse de la pantalla.
  const placedLeft = clamp(
    docked.left + drag.dx,
    CALLOUT_MARGIN,
    viewport.width - width - CALLOUT_MARGIN,
  );
  const placedTop = clamp(
    docked.top + drag.dy,
    top + CALLOUT_MARGIN,
    viewport.height - boxHeight - CALLOUT_MARGIN,
  );
  const lineX = edgeX + (placedLeft - docked.left);
  const lineY = edgeY + (placedTop - docked.top);
  // La línea solo si el número queda del lado del globo (no detrás de la ventana).
  const pinned = visible && (onRight ? anchor.x < lineX : anchor.x > lineX);
  // De vidrio a la derecha, sobre el globo; firme encima de los paneles.
  const surface = onRight ? 'panel-vidrio' : 'ventana-ficha--firme';

  return createPortal(
    <>
      {pinned && !leaving && (
        <svg aria-hidden="true" className="ventana-ficha__guia">
          <line
            key={current.lookupId}
            x1={anchor.x}
            y1={anchor.y}
            x2={lineX}
            y2={lineY}
            pathLength={1}
            className="ventana-ficha__linea"
          />
          <circle cx={anchor.x} cy={anchor.y} r={ANCHOR_DOT_R} className="ventana-ficha__punto" />
        </svg>
      )}
      {/* data-earth: de día el vidrio se oscurece (styles/vidrio.css); la
          ventana vive en <body>, fuera de la pantalla que lo lleva. */}
      <div
        data-earth={earth}
        className="ventana-ficha__lugar"
        style={{ left: placedLeft, top: placedTop, width }}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          ref={windowRef}
          role="dialog"
          aria-label={label}
          style={{ maxHeight }}
          className={`ventana-ficha ventana-ficha--flota ${GLASS} ${surface} ${motion}`}
        >
          {bar(true)}
          <div className="ventana-ficha__desliza">{body}</div>
        </div>
      </div>
      {device}
    </>,
    document.body,
  );
}
