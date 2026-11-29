/**
 * Cómo se leen los campos de un resultado: el radio, la red, y la ficha y la
 * tabla de resultados en texto que se copian para un informe.
 *
 * Lo usan la tarjeta (`components/Locate/LookupCard.tsx`), la tabla de
 * resultados (`AllLookups.tsx`, el historial) y sus pruebas.
 *
 * No hace: no revisa la respuesta (`services/lookups.ts`) ni pinta nada.
 */
import {
  coverageOf,
  hasCoordinates,
  type LookupResult,
  safeExternalUrl,
  sourceName,
} from '../services/lookups';
import { formatCoordinates } from './coordinates';
import { cellSiteText, formatWhen } from './history';
import { formatPhone } from './phone';
import { FIELD_LABELS, TEXTS } from './texts';

// Desde aquí el radio se dice en kilómetros (1 500 m → «1.5 km»).
const KM_FROM_M = 1000;

/**
 * El radio para leerlo de un vistazo.
 *
 * @example formatRadius(850) // '≈ 850 m'
 * @example formatRadius(1500) // '≈ 1.5 km'
 */
export function formatRadius(radiusM: number): string {
  if (radiusM < KM_FROM_M) return `≈ ${String(Math.round(radiusM))} m`;
  const km = Math.round((radiusM / KM_FROM_M) * 10) / 10;
  return `≈ ${String(km)} km`;
}

/**
 * El radio del resultado, con «(referencia)» si la compañía no lo envió o
 * «(ajustado)» si lo eligió la persona con la barrita.
 */
export function radiusText(result: LookupResult): string | null {
  if (!hasCoordinates(result)) return null;
  const { radiusM, isReference, isChosen } = coverageOf(result);
  const text = formatRadius(radiusM);
  if (isChosen) return `${text} (${TEXTS.chosenRadius})`;
  return isReference ? `${text} (${TEXTS.referenceRadius})` : text;
}

/**
 * País y compañía de la red juntos, como se escriben en los informes.
 *
 * @example networkCode({ mcc: '334', mnc: '20' }) // '334-20'
 */
export function networkCode(result: Pick<LookupResult, 'mcc' | 'mnc'>): string | null {
  if (!result.mcc && !result.mnc) return null;
  return `${result.mcc ?? '—'}-${result.mnc ?? '—'}`;
}

/** Los campos de la tarjeta por grupo, en el orden en que se leen. */
export function cardGroups(result: LookupResult) {
  return [
    {
      title: TEXTS.groupLocation,
      fields: [
        [FIELD_LABELS.coordinates, formatCoordinates(result.lat, result.lng)],
        [FIELD_LABELS.radius, radiusText(result)],
      ],
    },
    {
      title: TEXTS.groupNetwork,
      fields: [
        [FIELD_LABELS.source, sourceName(result.source)],
        [FIELD_LABELS.network, networkCode(result)],
        [FIELD_LABELS.lac, result.lac],
        [FIELD_LABELS.cellId, result.cellId],
        // La torre y cuál de sus antenas (plan de precisión, docs/plan-precision.md).
        [FIELD_LABELS.cellSite, cellSiteText(result.cellId)],
      ],
    },
    {
      title: TEXTS.groupDevice,
      fields: [
        [FIELD_LABELS.deviceModel, result.deviceModel],
        [FIELD_LABELS.imei, result.imei],
      ],
    },
  ] as const satisfies readonly {
    title: string;
    fields: readonly (readonly [string, string | null])[];
  }[];
}

/** La ficha en texto plano, una línea por campo, para pegarla en un informe. */
export function summaryText(result: LookupResult): string {
  const lines = [`${FIELD_LABELS.query}: ${formatPhone(result.query)}`];
  for (const group of cardGroups(result)) {
    for (const [label, value] of group.fields) {
      lines.push(
        `${label}: ${value ?? (label === FIELD_LABELS.coordinates ? TEXTS.noCoordinates : '—')}`,
      );
    }
  }
  const link = safeExternalUrl(result.externalUrl);
  if (link) lines.push(link);
  return lines.join('\n');
}

/** Cuándo llegó, en milisegundos; sin hora, al principio. */
function arrivedMs(result: LookupResult): number {
  return result.receivedAt ? Date.parse(result.receivedAt) : 0;
}

/**
 * Los resultados como tabla de texto (separada por tabuladores, con
 * encabezado), de la consulta más vieja a la más nueva (con el mismo
 * momento, en el orden de sus números), para pegarla en una hoja de cálculo
 * o en un informe. Lleva la fecha y la hora: el historial junta consultas de
 * varios días. El N.º (el de su punto en el globo) va vacío si la consulta
 * no se ha abierto en esta pestaña.
 */
export function resultsTable(results: readonly LookupResult[]): string {
  const ordered = [...results].sort(
    (a, b) => arrivedMs(a) - arrivedMs(b) || (a.seq ?? 0) - (b.seq ?? 0),
  );
  const [first] = ordered;
  if (!first) return '';
  const header = [
    TEXTS.colSeq,
    FIELD_LABELS.query,
    TEXTS.colWhen,
    ...cardGroups(first).flatMap((group) => group.fields.map(([label]) => label)),
    TEXTS.openExternal,
  ];
  const rows = ordered.map((result) => [
    String(result.seq ?? ''),
    formatPhone(result.query),
    result.receivedAt ? formatWhen(result.receivedAt) : '—',
    ...cardGroups(result).flatMap((group) =>
      group.fields.map(
        ([label, value]) =>
          value ?? (label === FIELD_LABELS.coordinates ? TEXTS.noCoordinates : '—'),
      ),
    ),
    safeExternalUrl(result.externalUrl) ?? '—',
  ]);
  return [header, ...rows].map((row) => row.join('\t')).join('\n');
}
