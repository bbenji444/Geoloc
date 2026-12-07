/**
 * Una zona del mapa de calor abierta en abanico (Benji, 07/12/2026: «al
 * clicar ese punto de calor, en vez de darnos una ficha técnica, nos
 * muestra una tipo ramificación… líneas que salen del círculo principal a
 * otras bolitas, y esas bolitas son las geos desglosadas»).
 *
 * - En el centro, una bolita con cuántas geos hay en la zona.
 * - De ella salen líneas a una bolita por geo, del color de su número y con
 *   su orden en el tiempo (1 = la más vieja). Se acomodan como el abanico
 *   del globo (`map/markerClusters.ts`, `spiderOffsets`): hasta 8 en círculo
 *   y, con más, en espiral; las patas miden lo mismo a cualquier zoom.
 * - Tocar una bolita abre la ficha técnica de esa geo (`onPick`). Con más
 *   de `MAX_ZONE_LEGS` geos salen las primeras y el centro dice «+N».
 *
 * Va dentro de un `Marker` de MapLibre anclado en la zona (`TrajectoryMap`),
 * con un portal de React. No hace: no vuela ni abre la ficha (eso lo hace
 * el mapa).
 */
import type { CSSProperties } from 'react';

import { spiderOffsets } from '../../map/markerClusters';
import { MAX_ZONE_LEGS } from '../../ui/trajectoryHeat';
import { CASE_TEXTS } from '../../ui/texts';

/** Una geo del abanico, ya con lo que se dice de ella. */
export interface FanGeo {
  /** Única en la zona (número y consulta). */
  key: string;
  color: string;
  /** «55 5000 6666 · 07/12/2026, 12:00». */
  label: string;
}

interface HeatZoneFanProps {
  geos: readonly FanGeo[];
  onPick: (index: number) => void;
  /** La geo con la ficha abierta (se marca), o `null`. */
  active: number | null;
}

export function HeatZoneFan({ geos, onPick, active }: HeatZoneFanProps) {
  const shown = geos.slice(0, MAX_ZONE_LEGS);
  const offsets = spiderOffsets(shown.length);
  const more = geos.length - shown.length;
  return (
    <div className="calor-abanico" role="group" aria-label={CASE_TEXTS.heatFanLabel(geos.length)}>
      <svg className="calor-abanico-patas" aria-hidden="true">
        {offsets.map((offset, index) => (
          <line
            key={shown[index]?.key}
            x1={0}
            y1={0}
            x2={offset.x}
            y2={offset.y}
            stroke={shown[index]?.color}
          />
        ))}
      </svg>
      {shown.map((geo, index) => {
        const offset = offsets[index] ?? { x: 0, y: 0 };
        return (
          <button
            key={geo.key}
            type="button"
            className="calor-abanico-geo"
            data-activa={active === index || undefined}
            aria-label={CASE_TEXTS.heatFanGeo(index + 1, geo.label)}
            title={geo.label}
            style={
              {
                '--x': `${String(offset.x)}px`,
                '--y': `${String(offset.y)}px`,
                '--i': index,
                background: geo.color,
              } as CSSProperties
            }
            onClick={() => {
              onPick(index);
            }}
          >
            {index + 1}
          </button>
        );
      })}
      <span className="calor-abanico-centro" aria-hidden="true">
        {geos.length}
        {more > 0 && <small>+{more}</small>}
      </span>
    </div>
  );
}
