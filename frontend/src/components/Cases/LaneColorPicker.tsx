/**
 * El color de un número en el trayecto (Benji, 02/12/2026: «que el usuario
 * pueda personalizar los colores… según el número»).
 *
 * Un cuadrito del color actual dentro del chip del número; al tocarlo se
 * abre, debajo, un panel con dos maneras de elegir (Benji, 03/12/2026: «muy
 * básicos, necesito muchos más… quizá un degradado»):
 *
 * - la rejilla (`laneSwatchRows`): once familias con cinco tonos cada una,
 *   cuadros con `aria-pressed`; tocar uno lo aplica y cierra;
 * - el libre: dos barras (`input type="range"`, van con flechas del
 *   teclado y con el dedo) de tono, en degradado arcoíris, y de luz, con la
 *   muestra y su código; «Usar este color» lo aplica.
 *
 * Todo color posible se lee en el globo de noche y de día: la luz está
 * acotada por tono (`ui/laneColorPalette.ts`). Se cierra al elegir, con Esc
 * o con un clic afuera.
 *
 * Lo usa `TrajectoryPlayer`. No hace: no guarda el color (avisa con `onPick`).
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
          className="trayecto-paleta-muestra"
          style={{ '--carril-color': preview } as CSSProperties}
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

/** Aire mínimo, en px, entre la paleta y la orilla de la carpeta o la pantalla. */
const PALETTE_EDGE_GAP_PX = 8;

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
  // La paleta abre hacia la izquierda del cuadrito; en el primer chip se
  // salía por la orilla y quedaba bajo la barra lateral (Benji, 03/12/2026).
  // Si no cabe, abre hacia la derecha: se mide ya montada y se corrige la
  // clase antes de pintar (sin un render más).
  const rows = useMemo(() => laneSwatchRows(), []);
  const pick = (option: string) => {
    onPick(option);
    setOpen(false);
    buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    const palette = paletteRef.current;
    if (!open || !palette) return;
    const folder = rootRef.current?.closest('.caso-cuerpo');
    const edge = folder ? folder.getBoundingClientRect().left : 0;
    palette.classList.toggle(
      'trayecto-paleta--derecha',
      palette.getBoundingClientRect().left < edge + PALETTE_EDGE_GAP_PX,
    );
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
        style={{ '--carril-color': color } as CSSProperties}
        onClick={() => {
          setOpen((current) => !current);
        }}
      />
      {open && (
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
                    style={{ '--carril-color': swatch.color } as CSSProperties}
                    onClick={() => {
                      pick(swatch.color);
                    }}
                  />
                ))}
              </span>
            ))}
          </span>
          <FreePicker color={color} onUse={pick} />
        </span>
      )}
    </span>
  );
}
