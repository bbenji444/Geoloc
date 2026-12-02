/** El orden de lo que se ve: por número, los del mismo punto juntos, y anterior/siguiente. */
import { describe, expect, it } from 'vitest';

import type { LookupResult } from '../services/lookups';
import { groupSelection, neighborOf, samePointPeers, selectionOrder } from './selection';

function result(lookupId: number, seq: number, point: [number, number] | null): LookupResult {
  return {
    lookupId,
    seq,
    status: point ? 'found' : 'found_without_coordinates',
    query: '5550000001',
    source: 'fuente_a',
    cellId: null,
    lac: null,
    mcc: null,
    mnc: null,
    imei: null,
    deviceModel: null,
    lat: point ? point[1] : null,
    lng: point ? point[0] : null,
    radiusM: null,
    externalUrl: null,
  };
}

const HERE: [number, number] = [-99.1332, 19.4326];
// 0.00005° de latitud son unos 5.5 m: el mismo punto. 0.01° son más de 1 km.
const ALMOST_HERE: [number, number] = [-99.1332, 19.43265];
const FAR: [number, number] = [-99.1332, 19.4426];

describe('la lista de lo que se ve', () => {
  it('va por número de orden, aunque se hayan elegido en otro orden', () => {
    const groups = groupSelection([result(30, 3, FAR), result(10, 1, HERE), result(20, 2, null)]);
    expect(selectionOrder(groups).map((item) => item.seq)).toEqual([1, 2, 3]);
  });

  it('los del mismo punto van juntos, en el lugar del número más bajo', () => {
    const groups = groupSelection([
      result(13, 13, ALMOST_HERE),
      result(12, 12, FAR),
      result(11, 11, HERE),
    ]);
    expect(groups.map((group) => group.items.map((item) => item.seq))).toEqual([[11, 13], [12]]);
    expect(groups[0]?.key).toBe(11);
  });

  it('los que no tienen punto van solos', () => {
    const groups = groupSelection([result(1, 1, null), result(2, 2, null)]);
    expect(groups).toHaveLength(2);
  });

  it('«anterior» y «siguiente» siguen la lista y se detienen en las orillas', () => {
    const order = selectionOrder(
      groupSelection([result(13, 13, ALMOST_HERE), result(12, 12, FAR), result(11, 11, HERE)]),
    );
    // La lista es 11, 13 (mismo punto) y luego 12.
    expect(neighborOf(order, 11, 1)?.lookupId).toBe(13);
    expect(neighborOf(order, 13, 1)?.lookupId).toBe(12);
    expect(neighborOf(order, 12, 1)).toBeNull();
    expect(neighborOf(order, 11, -1)).toBeNull();
    expect(neighborOf(order, 99, 1)).toBeNull();
  });

  it('dice quiénes más dieron el mismo punto', () => {
    const groups = groupSelection([result(11, 11, HERE), result(13, 13, ALMOST_HERE)]);
    expect(samePointPeers(groups, 13).map((item) => item.seq)).toEqual([11]);
    expect(samePointPeers(groups, 99)).toEqual([]);
  });
});
