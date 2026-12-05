/**
 * Varios números en una sola reproducción: la línea de tiempo común (cada
 * marcador llega a su antena a la hora de su consulta), los colores y las
 * coincidencias cerca en lugar y hora.
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import { contrastRatio, hexToHsl, ROUTE_CASING } from './laneColorPalette';
import { buildTimeline, DWELL_MS, frameAt, markerSpot, STEP_MS } from './trajectory';
import {
  buildLanes,
  buildLanesFor,
  cameraTarget,
  chosenLaneColors,
  clampCoincidenceM,
  COINCIDENCE_M,
  COINCIDENCE_MAX_M,
  COINCIDENCE_MIN_M,
  COINCIDENCE_MS,
  COINCIDENCE_STEP_M,
  coincidencesAt,
  followedIndex,
  followStatus,
  LANE_COLOR_NAMES,
  LANE_COLORS,
  laneColor,
  laneColorKey,
  laneName,
  laneShortName,
  tintLanes,
  toggleShown,
} from './trajectoryLanes';

// Puntos ficticios alrededor del Zócalo (no son datos de nadie).
const ZOCALO: [number, number] = [-99.1332, 19.4326];
const BELLAS_ARTES: [number, number] = [-99.1412, 19.4352];
// A unos 110 m del Zócalo: «cerca».
const CATEDRAL: [number, number] = [-99.1332, 19.4336];
const T0 = Date.parse('2026-12-01T16:00:00Z');
const MINUTE = 60_000;

function point(minutes: number, at: [number, number] | null, lookupId: number): TrackPoint {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source: 'fuente_a',
    status: at ? 'found' : 'found_without_coordinates',
    lng: at ? at[0] : null,
    lat: at ? at[1] : null,
    radiusM: 900,
    cellId: '2001',
    automatic: false,
  };
}

const A = [point(0, ZOCALO, 1), point(20, BELLAS_ARTES, 2)];
const B = [point(10, BELLAS_ARTES, 3), point(30, ZOCALO, 4)];

function lanes(...points: TrackPoint[][]) {
  return buildLanes(
    points.map((items, index) => ({
      query: `555000000${String(index + 1)}`,
      label: '',
      color: laneColor(index, points.length),
      points: items,
    })),
  );
}

describe('buildLanes', () => {
  it('con un solo número es la línea de tiempo de siempre', () => {
    const single = lanes(A);
    expect(single.master).toEqual(buildTimeline(A));
    expect(single.lanes[0]?.timeline).toBe(single.master);
    expect(single.stopLane).toEqual([0, 0]);
  });

  it('todas las consultas en orden de hora son los turnos de la línea común', () => {
    const set = lanes(A, B);
    expect(set.master.stops.map((stop) => stop.point.lookupId)).toEqual([1, 3, 2, 4]);
    expect(set.stopLane).toEqual([0, 1, 0, 1]);
    // Todos duran lo mismo: la línea común.
    expect(set.master.durationMs).toBe(3 * STEP_MS + DWELL_MS);
    expect(set.lanes.map((lane) => lane.timeline.durationMs)).toEqual([
      set.master.durationMs,
      set.master.durationMs,
    ]);
    expect(set.lanes[0]?.timeline.stops.map((stop) => stop.slot)).toEqual([0, 2]);
    expect(set.lanes[1]?.timeline.stops.map((stop) => stop.slot)).toEqual([1, 3]);
    // La línea común no dibuja tramos entre números distintos.
    expect(set.master.legs).toEqual([]);
    expect(set.master.totalDistanceM).toBeCloseTo(
      (set.lanes[0]?.timeline.totalDistanceM ?? 0) + (set.lanes[1]?.timeline.totalDistanceM ?? 0),
    );
  });

  it('cada marcador llega a su antena a la hora de su consulta', () => {
    const set = lanes(A, B);
    const [a, b] = set.lanes;
    if (!a || !b) throw new Error('faltan los números');
    // En el turno 1 (la primera de B): A sigue de camino, B apenas llega.
    const t1 = STEP_MS;
    expect(frameAt(b.timeline, t1).position).toEqual(BELLAS_ARTES);
    expect(frameAt(a.timeline, 0).position).toEqual(ZOCALO);
    expect(frameAt(b.timeline, 0).position).toBeNull();
    // En el turno 2, A llega a Bellas Artes.
    expect(frameAt(a.timeline, 2 * STEP_MS).position).toEqual(BELLAS_ARTES);
    // El reloj común pasa por la hora de cada consulta.
    expect(frameAt(set.master, t1).clock).toBe(T0 + 10 * MINUTE);
  });
});

describe('buildLanesFor', () => {
  it('usa el color de su orden de alta y la etiqueta de la carpeta, y descarta un trayecto ajeno', () => {
    // La lista pone arriba el más reciente: el de abajo entró primero.
    const entries = [
      { query: '5550000001', label: 'Sospechoso' },
      { query: '5550000002', label: '' },
    ];
    const set = buildLanesFor(
      entries,
      ['5550000002', '5550000001'],
      // El segundo todavía trae el trayecto de otro número (la caché).
      [
        { query: '5550000002', points: B },
        { query: '5550000009', points: A },
      ],
    );
    expect(set.lanes.map((lane) => lane.color)).toEqual([LANE_COLORS[0], LANE_COLORS[1]]);
    expect(set.lanes[1]?.label).toBe('Sospechoso');
    expect(set.lanes[1]?.timeline.stops).toEqual([]);
    expect(laneName(set.lanes[0])).toBe('55 5000 0002');
    expect(laneName(set.lanes[1])).toBe('Sospechoso');
  });
});

describe('el color de fábrica sale del orden de alta (laneColor)', () => {
  it('el de abajo de la lista entró primero y lleva el primer color', () => {
    expect([0, 1, 2].map((index) => laneColor(index, 3))).toEqual([
      LANE_COLORS[2],
      LANE_COLORS[1],
      LANE_COLORS[0],
    ]);
  });

  it('al agregar un número, los que ya estaban conservan su color', () => {
    // Revisión del 05/12/2026: el nuevo entra arriba de la lista y antes
    // todos cambiaban de color (mapa, lista, «Cámara:» y reporte).
    const colors = (list: readonly string[]) =>
      Object.fromEntries(list.map((query, index) => [query, laneColor(index, list.length)]));
    const before = ['5550000004', '5550000001'];

    expect(colors(['5550006666', ...before])).toEqual({
      ...colors(before),
      '5550006666': LANE_COLORS[2],
    });
  });

  it('los colores se repiten al acabarse', () => {
    const count = LANE_COLORS.length + 1;
    // El primero que entró (abajo) y el último (arriba) comparten el primero.
    expect(laneColor(count - 1, count)).toBe(LANE_COLORS[0]);
    expect(laneColor(0, count)).toBe(LANE_COLORS[0]);
  });
});

describe('los colores que elige la persona', () => {
  it('la paleta tiene de 8 a 10 colores distintos, cada uno con su nombre', () => {
    expect(LANE_COLORS.length).toBeGreaterThanOrEqual(8);
    expect(LANE_COLORS.length).toBeLessThanOrEqual(10);
    expect(new Set(LANE_COLORS).size).toBe(LANE_COLORS.length);
    for (const color of LANE_COLORS) expect(LANE_COLOR_NAMES[color]).toBeTruthy();
  });

  it('tintLanes pinta solo los elegidos y no toca las líneas de tiempo', () => {
    const set = lanes(A, B);
    const tinted = tintLanes(set.lanes, (query) =>
      query === '5550000002' ? '#fb923c' : undefined,
    );
    expect(tinted[0]).toBe(set.lanes[0]);
    expect(tinted[1]).toMatchObject({ color: '#fb923c', tinted: true });
    expect(tinted[1]?.timeline).toBe(set.lanes[1]?.timeline);
  });

  it('la clave del color es por carpeta y número', () => {
    expect(laneColorKey(3, '5550000002')).not.toBe(laneColorKey(4, '5550000002'));
  });

  it('para el reporte, solo los colores que se cambiaron en esa carpeta', () => {
    const chosen = {
      [laneColorKey(3, '5550000002')]: '#c06a52',
      [laneColorKey(4, '5550000001')]: '#8f9e45',
    };

    expect(chosenLaneColors(3, ['5550000001', '5550000002'], chosen)).toEqual({
      '5550000002': '#c06a52',
    });
    expect(chosenLaneColors(5, ['5550000001', '5550000002'], chosen)).toEqual({});
    // Con un solo número no hay selector: va del color de su compañía.
    expect(chosenLaneColors(4, ['5550000001'], chosen)).toEqual({});
  });
});

describe('la paleta de fábrica es mate (Benji, 04/12/2026: «no tan neones»)', () => {
  it('son los nueve colores mates, en su orden, con su nombre', () => {
    expect([...LANE_COLORS]).toEqual([
      '#4a90b8',
      '#b0607e',
      '#8f9e45',
      '#8170b8',
      '#c06a52',
      '#c4a443',
      '#5a74b0',
      '#4f9a7c',
      '#c57f3e',
    ]);
    expect(LANE_COLORS.map((color) => LANE_COLOR_NAMES[color])).toEqual([
      'azul acero',
      'rosa vino',
      'oliva',
      'lavanda',
      'terracota',
      'mostaza',
      'azul pizarra',
      'jade',
      'naranja quemado',
    ]);
  });

  it('ninguno es de neón: saturación media y luz media', () => {
    for (const color of LANE_COLORS) {
      const hsl = hexToHsl(color);
      expect(hsl?.saturation, color).toBeLessThanOrEqual(55);
      expect(hsl?.light, color).toBeGreaterThanOrEqual(40);
      expect(hsl?.light, color).toBeLessThanOrEqual(62);
    }
  });

  it('todos se leen sobre el borde oscuro de la ruta (WCAG 1.4.11, 3:1)', () => {
    for (const color of LANE_COLORS) {
      expect(contrastRatio(color, ROUTE_CASING), color).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('el radio de las coincidencias (Benji, 04/12/2026: «editable… 0,5 km»)', () => {
  it('de fábrica 500 m; de 100 m a 5 km, de 100 en 100; y 30 min entre consultas', () => {
    expect(COINCIDENCE_M).toBe(500);
    expect(COINCIDENCE_MIN_M).toBe(100);
    expect(COINCIDENCE_MAX_M).toBe(5000);
    expect(COINCIDENCE_STEP_M).toBe(100);
    expect(COINCIDENCE_MS).toBe(30 * MINUTE);
  });

  it('clampCoincidenceM redondea al paso y no sale de los límites', () => {
    expect(clampCoincidenceM(750)).toBe(800);
    expect(clampCoincidenceM(740)).toBe(700);
    expect(clampCoincidenceM(20)).toBe(COINCIDENCE_MIN_M);
    expect(clampCoincidenceM(0)).toBe(COINCIDENCE_MIN_M);
    expect(clampCoincidenceM(-300)).toBe(COINCIDENCE_MIN_M);
    expect(clampCoincidenceM(99_000)).toBe(COINCIDENCE_MAX_M);
    expect(clampCoincidenceM(1200)).toBe(1200);
  });

  it('lo que no es un número vuelve al de fábrica', () => {
    expect(clampCoincidenceM(Number.NaN)).toBe(COINCIDENCE_M);
    expect(clampCoincidenceM(Number.POSITIVE_INFINITY)).toBe(COINCIDENCE_M);
  });
});

describe('a quién sigue la cámara', () => {
  it('al elegido si se ve; si no, al primero', () => {
    const set = lanes(A, B);
    expect(followedIndex(set.lanes, '5550000002')).toBe(1);
    expect(followedIndex(set.lanes, '5550000009')).toBe(0);
    expect(followedIndex(set.lanes, null)).toBe(0);
  });

  it('cada pista se nombra con la etiqueta o con el número tapado', () => {
    expect(laneShortName({ query: '5550000002', label: '' })).toBe('55 •••• 0002');
    expect(laneShortName({ query: '5550000002', label: 'Testigo' })).toBe('Testigo');
  });
});

describe('coincidencesAt', () => {
  it('cerca en el lugar y en la hora: coinciden', () => {
    const set = lanes([point(0, ZOCALO, 1)], [point(10, CATEDRAL, 2)]);
    const end = set.master.durationMs;
    const frames = set.lanes.map((lane) => frameAt(lane.timeline, end));
    const found = coincidencesAt(set.lanes, frames);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ a: 0, b: 1, minutes: 10 });
    expect(found[0]?.meters).toBeLessThan(200);
  });

  it('lejos, o cerca pero con horas de diferencia: no', () => {
    const far = lanes([point(0, ZOCALO, 1)], [point(10, BELLAS_ARTES, 2)]);
    const late = lanes([point(0, ZOCALO, 1)], [point(90, CATEDRAL, 2)]);
    for (const set of [far, late]) {
      const frames = set.lanes.map((lane) => frameAt(lane.timeline, set.master.durationMs));
      expect(coincidencesAt(set.lanes, frames)).toEqual([]);
    }
  });

  it('antes de su primera antena un número no coincide con nadie', () => {
    const set = lanes([point(0, ZOCALO, 1)], [point(10, CATEDRAL, 2)]);
    const frames = set.lanes.map((lane) => frameAt(lane.timeline, 0));
    expect(coincidencesAt(set.lanes, frames)).toEqual([]);
  });

  it('con el radio de la carpeta: a 1 km coinciden los de ~900 m; a 100 m, ni los de ~110 m', () => {
    const far = lanes([point(0, ZOCALO, 1)], [point(10, BELLAS_ARTES, 2)]);
    const farFrames = far.lanes.map((lane) => frameAt(lane.timeline, far.master.durationMs));
    expect(coincidencesAt(far.lanes, farFrames)).toEqual([]);
    expect(coincidencesAt(far.lanes, farFrames, 1000)).toHaveLength(1);

    const near = lanes([point(0, ZOCALO, 1)], [point(10, CATEDRAL, 2)]);
    const nearFrames = near.lanes.map((lane) => frameAt(lane.timeline, near.master.durationMs));
    expect(coincidencesAt(near.lanes, nearFrames, 100)).toEqual([]);
    expect(coincidencesAt(near.lanes, nearFrames, 200)).toHaveLength(1);
  });
});

describe('toggleShown', () => {
  const order = ['a', 'b', 'c'];

  it('oculta al que sigue la cámara y la pasa al siguiente que se ve', () => {
    expect(toggleShown(order, ['a', 'b'], 'a', 'a')).toEqual({ shown: ['b'], lead: 'b' });
    // Da la vuelta: después de «c» sigue «a».
    expect(toggleShown(order, ['a', 'c'], 'c', 'c')).toEqual({ shown: ['a'], lead: 'a' });
  });

  it('oculta a otro sin mover la cámara', () => {
    expect(toggleShown(order, ['a', 'b', 'c'], 'b', 'a')).toEqual({ shown: ['a', 'c'], lead: 'a' });
  });

  it('el último a la vista no se oculta', () => {
    expect(toggleShown(order, ['b'], 'b', 'b')).toEqual({ shown: ['b'], lead: 'b' });
  });

  it('vuelve a mostrar uno oculto, en el orden de la carpeta', () => {
    expect(toggleShown(order, ['c'], 'a', 'c')).toEqual({ shown: ['a', 'c'], lead: 'c' });
  });
});

describe('dos números cuyas horas no se enciman (Benji, 02/12/2026)', () => {
  // El primero consulta antes; el segundo empieza después, con el primero ya quieto.
  const early = [point(0, ZOCALO, 1), point(5, BELLAS_ARTES, 2)];
  const late = [point(60, null, 3), point(90, CATEDRAL, 4), point(120, BELLAS_ARTES, 5)];

  it('al inicio el segundo ya tiene marcador: espera en su primera antena', () => {
    const set = lanes(early, late);
    const [first, second] = set.lanes;
    if (!first || !second) throw new Error('faltan números');
    const frame = frameAt(second.timeline, 0);
    // Su cuadro aún no tiene posición (su hora no llega)…
    expect(frame.position).toBeNull();
    // …pero su marcador sí se pinta, en espera, en su primera antena con coordenadas.
    expect(markerSpot(second.timeline, frame)).toEqual({ position: CATEDRAL, waiting: true });
    expect(markerSpot(first.timeline, frameAt(first.timeline, 0))).toEqual({
      position: ZOCALO,
      waiting: false,
    });
  });

  it('cuando llega su hora deja de esperar y al terminar se queda en su última antena', () => {
    const set = lanes(early, late);
    const [first, second] = set.lanes;
    if (!first || !second) throw new Error('faltan números');
    const arrival = (second.timeline.stops[1]?.slot ?? 0) * STEP_MS;
    expect(markerSpot(second.timeline, frameAt(second.timeline, arrival))?.waiting).toBe(false);
    const end = set.master.durationMs;
    expect(markerSpot(second.timeline, frameAt(second.timeline, end))).toEqual({
      position: BELLAS_ARTES,
      waiting: false,
    });
    // El primero, que acabó antes, sigue en su última antena.
    expect(markerSpot(first.timeline, frameAt(first.timeline, end))).toEqual({
      position: BELLAS_ARTES,
      waiting: false,
    });
  });

  it('un número sin ninguna coordenada no tiene marcador', () => {
    const set = lanes(early, [point(60, null, 6)]);
    const blind = set.lanes[1];
    if (!blind) throw new Error('falta el número');
    expect(markerSpot(blind.timeline, frameAt(blind.timeline, 0))).toBeNull();
  });
});

describe('la cámara sigue solo al número elegido (Benji, 03/12/2026)', () => {
  // El azul consulta desde temprano; el rosa empieza una hora después.
  const blue = [point(0, ZOCALO, 1), point(5, BELLAS_ARTES, 2)];
  const pink = [point(60, null, 3), point(90, CATEDRAL, 4), point(120, BELLAS_ARTES, 5)];
  const set = lanes(blue, pink);
  const frames = (t: number) => set.lanes.map((lane) => frameAt(lane.timeline, t));
  const pinkTimeline = set.lanes[1]?.timeline;
  if (!pinkTimeline) throw new Error('falta el rosa');
  const slotOf = (index: number) => (pinkTimeline.stops[index]?.slot ?? 0) * STEP_MS;
  const pinkStart = Date.parse(pink[1]?.at ?? '');

  it('antes de su primera consulta encuadra la primera antena del seguido, no al otro', () => {
    // Al inicio solo el azul tiene dónde estar: antes la cámara saltaba a él.
    expect(cameraTarget(set.lanes, frames(0), 1)).toEqual({
      index: 1,
      spot: { position: CATEDRAL, waiting: true },
    });
  });

  it('al llegar su primera antena arranca y tras la última se queda en ella', () => {
    expect(cameraTarget(set.lanes, frames(slotOf(1)), 1)?.spot).toEqual({
      position: CATEDRAL,
      waiting: false,
    });
    expect(cameraTarget(set.lanes, frames(set.master.durationMs), 1)?.spot).toEqual({
      position: BELLAS_ARTES,
      waiting: false,
    });
  });

  it('un seguido sin ninguna coordenada deja la cámara quieta (no salta al otro)', () => {
    const blind = lanes(blue, [point(60, null, 6)]);
    const blindFrames = blind.lanes.map((lane) => frameAt(lane.timeline, 0));
    expect(cameraTarget(blind.lanes, blindFrames, 1)).toBeNull();
  });

  it('su parada y su aviso son los suyos: «Empieza el…» antes, su última al terminar', () => {
    expect(followStatus(pinkTimeline, frameAt(pinkTimeline, 0))).toEqual({
      stop: null,
      total: 3,
      startsAt: pinkStart,
    });
    // Ya pasó su consulta sin coordenadas: va en su parada 1, pero el
    // marcador aún espera su primera antena.
    expect(followStatus(pinkTimeline, frameAt(pinkTimeline, slotOf(0)))).toEqual({
      stop: 0,
      total: 3,
      startsAt: pinkStart,
    });
    expect(followStatus(pinkTimeline, frameAt(pinkTimeline, slotOf(1)))).toEqual({
      stop: 1,
      total: 3,
      startsAt: null,
    });
    expect(followStatus(pinkTimeline, frameAt(pinkTimeline, set.master.durationMs))).toEqual({
      stop: 2,
      total: 3,
      startsAt: null,
    });
  });
});
