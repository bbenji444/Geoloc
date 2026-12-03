/**
 * El color de un número en el trayecto (Benji, 02/12/2026: «que el usuario
 * pueda personalizar los colores… según el número»).
 *
 * Un círculo del color actual dentro del chip del número; al tocarlo se
 * abre, debajo, la paleta fija (`LANE_COLORS`): círculos con `aria-pressed`,
 * el mismo trato que la paleta de «Color en el mapa» de los conceptos del
 * monitor (`Concepts/ConceptForm.tsx`), sin el «Otro» libre: solo colores
 * que se leen en el globo de noche y de día. Se cierra al elegir, con Esc o
 * con un clic afuera.
 *
 * Lo usa `TrajectoryPlayer`. No hace: no guarda el color (avisa con `onPick`).
 */
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';

import { CASE_TEXTS } from '../../ui/texts';
import { LANE_COLOR_NAMES, LANE_COLORS } from '../../ui/trajectoryLanes';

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
          className="trayecto-paleta"
        >
          {LANE_COLORS.map((option) => (
            <button
              key={option}
              type="button"
              className="trayecto-paleta-color"
              aria-label={CASE_TEXTS.laneColorOption(LANE_COLOR_NAMES[option])}
              title={LANE_COLOR_NAMES[option]}
              aria-pressed={option === color}
              style={{ '--carril-color': option } as CSSProperties}
              onClick={() => {
                onPick(option);
                setOpen(false);
                buttonRef.current?.focus();
              }}
            />
          ))}
        </span>
      )}
    </span>
  );
}
