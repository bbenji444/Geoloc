/**
 * Anillo de espera de una consulta: se llena en los 4 minutos que puede
 * tardar (Benji, 26/11/2026) y un brillo gira encima mientras espera.
 * Pasado ese tiempo se pone en ámbar: está tardando más de lo normal.
 *
 * Es decorativo: el tiempo lo lee el lector de pantalla en el cronómetro de
 * al lado. Los colores y el giro están en `styles/localizador.css`.
 *
 * No hace: no lleva el reloj (le pasan cuánto lleva).
 */
import { SLOW_LOOKUP_MS, waitProgress } from '../../ui/waiting';

// Un círculo de radio 15.9155 mide 100 de contorno: el avance va en porcentaje.
const RADIUS = 15.9155;
const VIEW_BOX = 36;
const CIRCUMFERENCE = 100;
// Lo que mide el brillo que gira, sobre ese mismo contorno de 100.
const GLINT = 12;

interface WaitRingProps {
  elapsedMs: number;
  /** Lado en píxeles. */
  size?: number;
}

export function WaitRing({ elapsedMs, size = 24 }: WaitRingProps) {
  const filled = waitProgress(elapsedMs) * CIRCUMFERENCE;
  const center = VIEW_BOX / 2;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`0 0 ${String(VIEW_BOX)} ${String(VIEW_BOX)}`}
      data-late={elapsedMs >= SLOW_LOOKUP_MS ? '' : undefined}
      className="anillo-espera shrink-0 -rotate-90"
    >
      <circle
        cx={center}
        cy={center}
        r={RADIUS}
        fill="none"
        strokeWidth="3.5"
        className="anillo-espera__pista"
      />
      <circle
        cx={center}
        cy={center}
        r={RADIUS}
        fill="none"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${String(CIRCUMFERENCE)} ${String(CIRCUMFERENCE)}`}
        strokeDashoffset={CIRCUMFERENCE - filled}
        className="anillo-espera__avance"
      />
      <circle
        cx={center}
        cy={center}
        r={RADIUS}
        fill="none"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${String(GLINT)} ${String(CIRCUMFERENCE - GLINT)}`}
        stroke="rgb(255 255 255 / 0.55)"
        className="anillo-espera__giro"
      />
    </svg>
  );
}
