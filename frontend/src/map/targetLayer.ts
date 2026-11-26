/**
 * La ubicación elegida en el globo: su fuente GeoJSON, sus capas y cómo
 * conservarlas al cambiar entre día y noche.
 *
 * Es el punto de conexión con el resultado de la consulta (F4): el globo
 * recibe un `GlobeTarget` (`store/globe.ts`) y lo dibuja aquí. El aspecto
 * (punto con borde claro) es el de los puntos precisos del monitor
 * (`news-point` en su `map/newsLayers.ts`), en el cian de Oráculo.
 *
 * No hace: no mueve la cámara (eso lo hace el globo).
 */
import type { CircleLayerSpecification, StyleSpecification } from 'maplibre-gl';

import type { GlobeTarget } from '../store/globe';

export const TARGET_SOURCE = 'target';
// Cian de Oráculo (--hud-cyan) y el borde claro de los puntos del monitor.
const TARGET_COLOR = '#00d2ff';
const TARGET_STROKE = '#F8FAFC';

/** La ubicación como GeoJSON, con la misma forma que los puntos del monitor. */
export interface TargetFeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: { label: string };
  }[];
}

/** La ubicación como GeoJSON (vacío si no hay). */
export function targetFeatures(target: GlobeTarget | null): TargetFeatureCollection {
  if (!target) return { type: 'FeatureCollection', features: [] };
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [target.lng, target.lat] },
        properties: { label: target.label },
      },
    ],
  };
}

/** Un halo tenue y el punto encima. */
export function targetLayers(): CircleLayerSpecification[] {
  return [
    {
      id: 'target-halo',
      type: 'circle',
      source: TARGET_SOURCE,
      paint: {
        'circle-color': TARGET_COLOR,
        'circle-radius': 16,
        'circle-opacity': 0.18,
        'circle-blur': 0.6,
      },
    },
    {
      id: 'target-point',
      type: 'circle',
      source: TARGET_SOURCE,
      paint: {
        'circle-color': TARGET_COLOR,
        'circle-radius': 6.5,
        'circle-stroke-color': TARGET_STROKE,
        'circle-stroke-width': 1.2,
      },
    },
  ];
}

/**
 * Pasa la ubicación del estilo anterior al nuevo al cambiar día/noche, igual
 * que `keepNewsLayers` del monitor: el estilo nuevo no sabe de ella.
 *
 * @param previous Estilo actual (serializado por MapLibre), si hay.
 * @param next Estilo nuevo de `buildMapStyle`.
 * @returns El estilo nuevo con la fuente y las capas de la ubicación al final.
 */
export function keepTargetLayers(
  previous: StyleSpecification | undefined,
  next: StyleSpecification,
): StyleSpecification {
  const source = previous?.sources[TARGET_SOURCE];
  if (!previous || !source) return next;
  return {
    ...next,
    sources: { ...next.sources, [TARGET_SOURCE]: source },
    layers: [
      ...next.layers,
      ...previous.layers.filter((layer) => 'source' in layer && layer.source === TARGET_SOURCE),
    ],
  };
}
