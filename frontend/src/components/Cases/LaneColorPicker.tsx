/**
 * El color de un número en el trayecto (Benji, 02/12/2026: «que el usuario
 * pueda personalizar los colores… según el número»).
 *
 * El botón del color, con la cuenta del color actual, en el renglón del
 * número («Números del caso») o en su chip («Vista en globo»); al tocarlo se
 * abre, debajo, un panel con dos maneras de elegir (Benji, 03/12/2026: «muy
 * básicos, necesito muchos más… quizá un degradado»):
 *
 * - la rejilla (`laneSwatchRows`): once familias con cinco tonos cada una,
 *   botones con `aria-pressed`; tocar uno lo aplica y cierra;
 * - el libre: dos barras (`input type="range"`, van con flechas del
 *   teclado y con el dedo) de tono, en degradado arcoíris, y de luz, con la
 *   muestra y su código; «Usar este color» lo aplica.
 *
 * Todos los colores son mates (Benji, 04/12/2026: «no tan neones… más mate,
 * con algún efecto 3D») y cada uno se ve como una cuenta con relieve
 * (`.color-3d`, `styles/colores3d.css`): el botón, la rejilla y la muestra.
 * Todo color posible se lee en el globo de noche y de día: la luz está
 * acotada por tono (`ui/laneColorPalette.ts`). Se cierra al elegir, con Esc
 * o con un clic afuera.
 *
 * El panel va en un portal al `body`, fijo en la pantalla junto al botón
 * del color: la columna de números tiene su propia barra (`overflow`) y lo
 * recortaba. Abre debajo y hacia la izquierda; si no cabe, hacia la derecha
 * o arriba (se mide ya montado, antes de pintar). En el celular sube como
 * hoja al pie de la pantalla (`casos.css`).
 *
 * Lo usan `CaseNumbers` y `TrajectoryPlayer`. No hace: no guarda el color (avisa con `onPick`).
 */
import {
  type CSSProperties,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import {
  HUE_TURN,
  LANE_LIGHT_MAX,
  laneHex,
  laneMinLight,
  laneStart,
  laneSwatchRows,
} from '../../ui/laneColorPalette';
import { CASE_TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';

// Paradas del degradado de la barra de tono: una cada 60° basta para que el
// arcoíris se vea continuo.
const HUE_GRADIENT_STEP = 60;

interface FreePickerProps {
  color: string;
  onUse: (color: string) => void;
}

/** El selector libre: tono y luz con su muestra; «Usar este color» lo aplica. */
function FreePicker({ color, onUse }: FreePickerProps) {
  const id = useId();
  const [start] = useState(() => laneStart(color));
  const [hue, setHue] = useState(start.hue);
  const [light, setLight] = useState(start.light);
  const floor = laneMinLight(hue);
  const shown = Math.max(light, floor);
  const preview = laneHex(hue, shown);
  const hueGradient = useMemo(() => {
    const stops: string[] = [];
    for (let deg = 0; deg <= HUE_TURN; deg += HUE_GRADIENT_STEP) {
      stops.push(laneHex(deg, LANE_LIGHT_MAX - (LANE_LIGHT_MAX - laneMinLight(deg)) / 2));
    }
    return `linear-gradient(90deg, ${stops.join(', ')})`;
  }, []);
  const lightGradient = `linear-gradient(90deg, ${laneHex(hue, floor)}, ${laneHex(hue, LANE_LIGHT_MAX)})`;
  return (
    <span className="trayecto-paleta-libre">
      <span className="trayecto-paleta-subtitulo">{CASE_TEXTS.laneColorFree}</span>
      <label htmlFor={`${id}-tono`} className="trayecto-paleta-rotulo">
        {CASE_TEXTS.laneColorHue}
      </label>
      <input
        id={`${id}-tono`}
        type="range"
        min={0}
        max={HUE_TURN - 1}
        value={hue}
        className="trayecto-paleta-barra"
        style={{ '--barra': hueGradient } as CSSProperties}
        onChange={(event) => {
          setHue(Number(event.target.value));
        }}
      />
      <label htmlFor={`${id}-luz`} className="trayecto-paleta-rotulo">
        {CASE_TEXTS.laneColorLight}
      </label>
      <input
        id={`${id}-luz`}
        type="range"
        min={floor}
        max={LANE_LIGHT_MAX}
        value={shown}
        className="trayecto-paleta-barra"
        style={{ '--barra': lightGradient } as CSSProperties}
        onChange={(event) => {
          setLight(Number(event.target.value));
        }}
      />
      <span className="trayecto-paleta-uso">
        <span
          className="color-3d trayecto-paleta-muestra"
          style={{ '--color-3d': preview } as CSSProperties}
          aria-hidden="true"
        />
        <output className="trayecto-paleta-codigo" aria-label={CASE_TEXTS.laneColorPreview}>
          {preview}
        </output>
        <HudButton
          size="sm"
          variant="solid"
          onClick={() => {
            onUse(preview);
          }}
        >
          {CASE_TEXTS.laneColorUse}
        </HudButton>
      </span>
    </span>
  );
}

/** Aire mínimo, en px, entre la paleta y la orilla de la pantalla. */
const PALETTE_EDGE_GAP_PX = 8;
/** Separación, en px, entre el botón del color y la paleta (la de antes, en el chip). */
const PALETTE_ANCHOR_GAP_PX = 6;

/**
 * Pone la paleta junto al botón del color, dentro de la pantalla.
 *
 * Args:
 *   palette: El panel ya montado (se mide).
 *   anchor: El botón del color que lo abrió.
 */
function placePalette(palette: HTMLElement, anchor: HTMLElement) {
  const spot = anchor.getBoundingClientRect();
  const size = palette.getBoundingClientRect();
  const rightmost = window.innerWidth - size.width - PALETTE_EDGE_GAP_PX;
  // Debajo, con su orilla derecha en la del botón del color; si a la izquierda no
  // cabe, empieza en el botón del color y abre hacia la derecha.
  let left = spot.right - size.width;
  if (left < PALETTE_EDGE_GAP_PX)
    left = Math.max(PALETTE_EDGE_GAP_PX, Math.min(spot.left, rightmost));
  let top = spot.bottom + PALETTE_ANCHOR_GAP_PX;
  // Si abajo no cabe, arriba del botón del color (sin salirse por arriba).
  if (top + size.height > window.innerHeight - PALETTE_EDGE_GAP_PX) {
    top = Math.max(PALETTE_EDGE_GAP_PX, spot.top - PALETTE_ANCHOR_GAP_PX - size.height);
  }
  palette.style.setProperty('--paleta-x', `${String(left)}px`);
  palette.style.setProperty('--paleta-y', `${String(top)}px`);
}

interface LaneColorPickerProps {
  /** El nombre corto del número (para el lector de pantalla). */
  name: string;
  color: string;
  onPick: (color: string) => void;
}

export function LaneColorPicker({ name, color, onPick }: LaneColorPickerProps) {
  const [open, setOpen] = useState(false);
  const paletteId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const paletteRef = useRef<HTMLSpanElement>(null);
  const rows = useMemo(() => laneSwatchRows(), []);
  const pick = (option: string) => {
    onPick(option);
    setOpen(false);
    buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    // La paleta está en el portal, fuera del botón del color: tocarla no es «afuera».
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !paletteRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  // Se coloca antes de pintar (sin un render más) y se recoloca si la
  // ventana cambia o la lista se desplaza.
  useLayoutEffect(() => {
    const palette = paletteRef.current;
    const anchor = buttonRef.current;
    if (!open || !palette || !anchor) return undefined;
    const place = () => {
      placePalette(palette, anchor);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  return (
    <span
      ref={rootRef}
      className="trayecto-color"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        // Esc cierra la paleta, no la «Vista en globo» que la contiene.
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="trayecto-color-boton"
        aria-label={CASE_TEXTS.laneColorButton(name)}
        title={CASE_TEXTS.laneColorButton(name)}
        aria-expanded={open}
        aria-controls={paletteId}
        onClick={() => {
          setOpen((current) => !current);
        }}
      >
        <span
          className="color-3d"
          style={{ '--color-3d': color } as CSSProperties}
          aria-hidden="true"
        />
      </button>
      {open &&
        createPortal(
          <span
            id={paletteId}
            role="group"
            aria-label={CASE_TEXTS.laneColorButton(name)}
            ref={paletteRef}
            className="trayecto-paleta"
          >
            <span className="trayecto-paleta-subtitulo">{CASE_TEXTS.laneColorGrid}</span>
            <span className="trayecto-paleta-rejilla">
              {rows.map((row) => (
                <span key={row.family} className="trayecto-paleta-fila" title={row.family}>
                  {row.swatches.map((swatch) => (
                    <button
                      key={swatch.color}
                      type="button"
                      className="trayecto-paleta-color"
                      aria-label={CASE_TEXTS.laneColorOption(swatch.name)}
                      title={swatch.name}
                      aria-pressed={swatch.color === color}
                      onClick={() => {
                        pick(swatch.color);
                      }}
                    >
                      <span
                        className="color-3d"
                        style={{ '--color-3d': swatch.color } as CSSProperties}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </span>
              ))}
            </span>
            <FreePicker color={color} onUse={pick} />
          </span>,
          document.body,
        )}
    </span>
  );
}
