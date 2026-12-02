/**
 * Cómo se lee la pestaña «Búsquedas» de «Accesos» (solo superusuarios): las
 * opciones del filtro de resultado, el estado de cada consulta en palabras,
 * el porcentaje de éxito y el CSV de «Exportar».
 *
 * «Exitosa» es lo mismo que en el historial de cada quien: la que trajo un
 * punto en el mapa (`historySucceeded`). Todo lo demás es fallida: sin
 * coordenadas, fuera de alcance, con error de la compañía o cancelada.
 *
 * Lo usa `components/Access/TeamLookups.tsx`.
 *
 * No hace: no pide nada al servidor ni descarga el archivo (solo arma el texto).
 */
import { type HistoryStatus, type LookupSource, sourceName } from '../services/lookups';
import type { LookupOrigin, TeamLookupEntry, TeamLookupFilters } from '../services/teamLookups';
import { formatMexicoCity } from './dates';
import { formatPhone } from './phone';
import { TEXTS } from './texts';

/** Lo que se elige en el filtro «Resultado». */
export type StatusChoice =
  | 'all'
  | 'succeeded'
  | 'failed'
  | 'found_without_coordinates'
  | 'not_found'
  | 'source_error'
  | 'cancelled';

/** Las opciones del filtro «Resultado», en orden. */
export const STATUS_CHOICES: readonly { value: StatusChoice; label: string }[] = [
  { value: 'all', label: TEXTS.teamAnyStatus },
  { value: 'succeeded', label: TEXTS.teamSucceeded },
  { value: 'failed', label: TEXTS.teamFailed },
  { value: 'found_without_coordinates', label: TEXTS.noCoordinates },
  { value: 'not_found', label: TEXTS.teamOutOfRange },
  { value: 'source_error', label: TEXTS.teamSourceError },
  { value: 'cancelled', label: TEXTS.cancelled },
];

const FAILED: HistoryStatus[] = [
  'found_without_coordinates',
  'not_found',
  'source_error',
  'cancelled',
];

/** Los estados que pide al servidor cada opción del filtro (vacío = todos). */
export function statusesFor(choice: StatusChoice): HistoryStatus[] {
  switch (choice) {
    case 'all':
      return [];
    case 'succeeded':
      return ['found'];
    case 'failed':
      return [...FAILED];
    default:
      return [choice];
  }
}

/** Lo que se ve en los campos de los filtros (el número tal como se escribió). */
export interface TeamFilterValues {
  /** Id de la persona como texto; `''` = todas. */
  person: string;
  status: StatusChoice;
  source: LookupSource | '';
  origin: LookupOrigin | '';
  dateFrom: string | undefined;
  dateTo: string | undefined;
  number: string;
}

/** Los campos vacíos: todas las búsquedas de todos. */
export const EMPTY_FILTERS: TeamFilterValues = {
  person: '',
  status: 'all',
  source: '',
  origin: '',
  dateFrom: undefined,
  dateTo: undefined,
  number: '',
};

/**
 * Los campos de la pantalla como filtros para el servidor.
 *
 * @param values Lo que hay en los campos.
 * @param digits Los dígitos del número, ya limpios (`searchDigits`).
 */
export function toFilters(values: TeamFilterValues, digits: string): TeamLookupFilters {
  return {
    userId: values.person === '' ? null : Number(values.person),
    statuses: statusesFor(values.status),
    source: values.source === '' ? null : values.source,
    dateFrom: values.dateFrom ?? null,
    dateTo: values.dateTo ?? null,
    digits: digits === '' ? null : digits,
    origin: values.origin === '' ? null : values.origin,
  };
}

/** Cómo terminó, en una palabra o dos, para la tabla y el CSV. */
export function teamStatusText(status: HistoryStatus): string {
  switch (status) {
    case 'found':
      return TEXTS.historySuccess;
    case 'found_without_coordinates':
      return TEXTS.noCoordinates;
    case 'not_found':
      return TEXTS.teamOutOfRange;
    case 'source_error':
      return TEXTS.teamSourceError;
    case 'cancelled':
      return TEXTS.cancelled;
  }
}

/**
 * Una proporción de 0 a 1 como porcentaje redondeado.
 *
 * @example formatPercent(0.666) // '67 %'
 */
export function formatPercent(rate: number): string {
  return `${String(Math.round(rate * 100))} %`;
}

// Un texto que empieza así, Excel lo toma como fórmula (inyección de CSV):
// se le antepone un apóstrofo para que se lea como texto.
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\n\r]/;
// Las hojas de cálculo reconocen UTF-8 (acentos, ñ) solo con esta marca.
const BOM = '﻿';
const MS_PER_SECOND = 1000;

function cell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Las consultas como CSV (con encabezados en español), para abrir en Excel.
 *
 * Fecha y hora en la Ciudad de México; el número con su formato de 10
 * dígitos; las coordenadas y la red solo si la compañía las trajo.
 */
export function teamLookupsCsv(entries: readonly TeamLookupEntry[]): string {
  const header = [
    TEXTS.colWhen,
    TEXTS.colPerson,
    TEXTS.colUser,
    TEXTS.colPhone,
    TEXTS.colSource,
    TEXTS.colStatus,
    TEXTS.colOrigin,
    TEXTS.colVia,
    TEXTS.colElapsedSeconds,
    TEXTS.colLat,
    TEXTS.colLng,
    TEXTS.colRadius,
    'MCC',
    'MNC',
    'LAC',
    'Cell ID',
    'IMEI',
    'Modelo',
  ];
  const rows = entries.map((entry) => {
    const found = entry.result;
    return [
      formatMexicoCity(entry.receivedAt),
      entry.displayName,
      entry.username,
      formatPhone(entry.query),
      sourceName(entry.source),
      teamStatusText(entry.status),
      entry.automatic ? TEXTS.automaticChip : TEXTS.teamManual,
      entry.viaGateway ? TEXTS.teamViaOraculo : TEXTS.teamDirect,
      Math.round(entry.elapsedMs / MS_PER_SECOND),
      found?.lat ?? null,
      found?.lng ?? null,
      found?.radiusM ?? null,
      found?.mcc ?? null,
      found?.mnc ?? null,
      found?.lac ?? null,
      found?.cellId ?? null,
      found?.imei ?? null,
      found?.deviceModel ?? null,
    ].map(cell);
  });
  return BOM + [header.map(cell), ...rows].map((row) => row.join(',')).join('\r\n') + '\r\n';
}

/** Nombre del archivo: `busquedas-2026-12-01.csv` (el día de hoy en la Ciudad de México). */
export function csvFilename(today: string): string {
  return `busquedas-${today}.csv`;
}
