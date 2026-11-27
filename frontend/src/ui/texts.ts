/**
 * Frases nuevas de «Localizar», juntas para revisarlas de una vez
 * (CLAUDE.md §6.2). Las que ya existen en el monitor para la misma situación
 * («Buscando…», «Buscar») se reutilizan tal cual en cada componente.
 */
export const TEXTS = {
  queryLabel: 'Números',
  sourceLabel: 'Compañía',
  queryPlaceholder: 'Introduce el número',
  invalidPhone: 'Escribe los 10 dígitos del número (sin lada de país o con +52).',
  submit: 'Buscar',
  help: 'También puedes pegar varios, uno por renglón. Cada consulta queda en la bitácora.',
  alreadyRunning: 'Ese número ya se está consultando.',
  validCount: 'válidos',
  invalidCount: 'no son números a 10 dígitos',
  runningCount: 'ya en curso',
  cancel: 'Cancelar',
  cancelAll: 'Cancelar todas',
  dismissAll: 'Quitar avisos',
  runningTitle: 'Consultas en curso',
  runningOne: 'consulta en curso',
  runningMany: 'consultas en curso',
  running: 'Consultando…',
  outOfRange: 'Fuera de alcance',
  outOfRangeDetail:
    'La compañía no proporcionó la ubicación de este número. El equipo puede estar apagado, sin señal o fuera del área de cobertura.',
  lookupError: 'Error en la consulta',
  lookupFailed: 'No fue posible completar la consulta. Intenta de nuevo más tarde.',
  outOfRangeAuto:
    'Ni Telcel ni Altán proporcionaron la ubicación de este número. Puede ser de otra compañía (AT&T, Movistar…), o el equipo puede estar apagado o sin señal.',
  lookupLost:
    'Se perdió el seguimiento de esta consulta (el servidor se reinició). Quedó en la bitácora; vuelve a lanzarla.',
  elapsed: 'Tiempo',
  answeredIn: 'Respondió en',
  dismiss: 'Quitar aviso',
  noCoordinates: 'Sin coordenadas',
  noCoordinatesDetail: 'La compañía respondió, pero sin ubicación: el globo no se mueve.',
  openExternal: 'Abrir en Google Maps',
  historyTitle: 'Resultados de esta sesión',
  historyEmpty:
    'Aquí aparecen tus resultados, numerados como sus puntos en el globo. Se borran al cerrar la pestaña.',
  copyResults: 'Copiar resultados',
  colSeq: 'N.º',
  colPhone: 'Número',
  colSource: 'Compañía',
  colPoint: 'Ubicación',
  colElapsed: 'Tiempo',
  located: 'En el globo',
  groupLocation: 'Ubicación de la antena',
  groupNetwork: 'Red',
  groupDevice: 'Dispositivo',
  areaHint: 'El dispositivo está dentro del círculo, no en el punto exacto.',
  referenceRadius: 'referencia',
  chosenRadius: 'ajustado',
  radiusSlider: 'Radio de búsqueda',
  radiusSliderHint: 'Ajusta el área donde puede estar el teléfono.',
  radiusReset: 'Restablecer',
  copySummary: 'Copiar ficha',
  copied: 'Copiada.',
  copyFailed: 'No se pudo copiar: selecciona el texto y usa Ctrl+C.',
  // Celular y ayudas al buscar (Benji, 27/11/2026).
  sheetLabel: 'Consulta',
  paste: 'Pegar',
  pasteFailed: 'No se pudo leer lo copiado: mantén el dedo en el campo y elige «Pegar».',
  retry: 'Reintentar',
  directions: 'Cómo llegar',
  share: 'Compartir',
  distance: '¿A qué distancia estoy?',
  distanceAsking: 'Ubicándote…',
  distanceFrom: 'Desde donde estás',
  distanceDenied: 'Sin permiso para usar tu ubicación: actívalo en el navegador.',
  distanceFailed: 'No se pudo saber dónde estás. Intenta de nuevo.',
  queriedAt: 'Consultado',
  showAll: 'Ver todos en el mapa',
  // Historial en el panel izquierdo y ayudas de la ficha (Benji, 27/11/2026).
  historyNav: 'Historial',
  historyNavLabel: 'Historial de consultas de esta sesión',
  historyHint: 'Solo de esta pestaña: se borra al cerrarla o recargarla.',
  historyClose: 'Cerrar el historial',
  historyFilter: 'Filtrar por número',
  historyNoMatch: 'Ningún número coincide.',
  historyEmptyShort: 'Aún no hay resultados. Cada número que encuentres queda aquí.',
  historyOpen: 'Historial',
  rerun: 'Consultar de nuevo',
  queries: 'consultas',
  copyCoordinates: 'Copiar coordenadas',
  coordinatesCopied: 'Coordenadas copiadas.',
  moreDetails: 'Más datos',
  shortcutHint: 'para escribir un número',
} as const;

/** Nombre de cada campo de la tarjeta (y de la ficha que se copia). */
export const FIELD_LABELS = {
  query: 'Número',
  source: 'Compañía',
  coordinates: 'Coordenadas',
  radius: 'Radio',
  network: 'MCC-MNC',
  lac: 'LAC',
  cellId: 'Cell ID',
  cellSite: 'Sitio · sector',
  deviceModel: 'Modelo',
  imei: 'IMEI',
} as const;

/** El texto del botón: «Buscar», o «Buscar 3 números» con una lista. */
export function submitLabel(count: number): string {
  return count > 1 ? `${TEXTS.submit} ${String(count)} números` : TEXTS.submit;
}
