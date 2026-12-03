/**
 * El «calor» del mapa de calor del trayecto (Benji, 02/12/2026: «mide el
 * calor equivalente al tiempo que estuvo ahí… desde algo tenue hasta algo
 * más cálido… sin exagerar»).
 *
 * Copia exacta de la fórmula de los reportes (ADR-0005, punto 9;
 * `backend/app/adapters/reports/dwell.py`), para que «Casos» y el reporte
 * pinten lo mismo:
 *
 * - **Permanencia de una consulta:** horas hasta la siguiente consulta del
 *   mismo número (con o sin coordenadas), entre un piso de 5 min y un tope
 *   de 3 h (una noche sin consultas no lo domina todo). La última consulta
 *   lleva el piso. Una consulta sin coordenadas no pesa en ningún lugar.
 * - **Sitio:** número + coordenadas redondeadas a 4 decimales; las horas de
 *   las consultas del mismo sitio se suman.
 * - **Peso absoluto:** `min(horas_del_sitio / 3, 1)`: 45 min pintan igual en
 *   cualquier trayecto (no se compara con el sitio de más tiempo).
 *
 * Con varios números, cada uno da sus sitios y la capa `heatmap` los suma
 * donde se enciman.
 *
 * Lo usa `components/Cases/TrajectoryMap.tsx`. No hace: no dibuja (la capa
 * y su rampa están en `map/trajectoryLayer.ts`).
 */
import type { Position } from './trajectory';

/** Tope de permanencia de una consulta, en horas (ADR-0005, `MAX_DWELL_HOURS`). */
export const MAX_DWELL_HOURS = 3;
/** Piso de permanencia: 5 minutos (ADR-0005, `MIN_DWELL_HOURS`). */
export const MIN_DWELL_HOURS = 5 / 60;
/** Horas con que un sitio llega al peso 1, el más cálido (ADR-0005, `HEAT_FULL_HOURS`). */
export const HEAT_FULL_HOURS = 3;
// Las coordenadas se redondean a 4 decimales (unos 11 m) para juntar un sitio.
const SITE_DECIMALS = 4;
const MS_PER_HOUR = 3_600_000;

/** Una consulta para el calor: cuándo fue y dónde (sin coordenadas no calienta). */
export interface HeatStop {
  at: number;
  position: Position | null;
}

/** Un sitio del mapa de calor. */
export interface HeatPoint {
  position: Position;
  /** Horas sumadas de permanencia en el sitio. */
  hours: number;
  /** De 0 a 1 (`heatWeight`). */
  weight: number;
}

/**
 * Las horas que cuenta una consulta: hasta la siguiente, entre el piso y el tope.
 *
 * @param gapHours Horas hasta la siguiente consulta, o `null` si es la última.
 * @example dwellHours(10) // 3
 * @example dwellHours(null) // 5 min (el piso)
 */
export function dwellHours(gapHours: number | null): number {
  if (gapHours === null || !Number.isFinite(gapHours)) return MIN_DWELL_HOURS;
  return Math.min(Math.max(gapHours, MIN_DWELL_HOURS), MAX_DWELL_HOURS);
}

/**
 * El peso de un sitio: sus horas entre `HEAT_FULL_HOURS`, recortado entre 0 y 1.
 *
 * @example heatWeight(1.5) // 0.5
 * @example heatWeight(7) // 1
 */
export function heatWeight(hours: number): number {
  if (!Number.isFinite(hours)) return 0;
  return Math.min(Math.max(hours / HEAT_FULL_HOURS, 0), 1);
}

/**
 * Los sitios de calor de las consultas de **un** número.
 *
 * @param stops Sus consultas, de la más vieja a la más nueva.
 * @returns Un punto por sitio (coordenadas a 4 decimales), con sus horas y su peso.
 */
export function heatPoints(stops: readonly HeatStop[]): HeatPoint[] {
  const sites = new Map<string, { position: Position; hours: number }>();
  stops.forEach((stop, index) => {
    if (!stop.position) return;
    const next = stops[index + 1];
    const hours = dwellHours(next ? (next.at - stop.at) / MS_PER_HOUR : null);
    const position: Position = [
      Number(stop.position[0].toFixed(SITE_DECIMALS)),
      Number(stop.position[1].toFixed(SITE_DECIMALS)),
    ];
    const key = String(position);
    const site = sites.get(key);
    if (site) site.hours += hours;
    else sites.set(key, { position, hours });
  });
  return [...sites.values()].map((site) => ({ ...site, weight: heatWeight(site.hours) }));
}

/** La leyenda (ADR-0005): los extremos y las marcas con tiempos reales. */
export const HEAT_LEGEND = {
  from: 'Menos tiempo',
  to: 'Más tiempo',
  marks: ['15 min', '1 h', '2 h', '3 h o más'],
} as const;
