/**
 * Frases nuevas de «Localizar», juntas para revisarlas de una vez
 * (CLAUDE.md §6.2). Las que ya existen en el monitor para la misma situación
 * («Buscando…», «Buscar») se reutilizan tal cual en cada componente.
 */
export const TEXTS = {
  sourceLabel: 'Compañía',
  queryLabel: 'Número',
  queryPlaceholder: 'Número a 10 dígitos',
  invalidPhone: 'Escribe los 10 dígitos del número (sin lada de país o con +52).',
  submit: 'Buscar',
  help: 'Puedes lanzar varias consultas a la vez. Cada una queda en la bitácora.',
  alreadyRunning: 'Ese número ya se está consultando con esta compañía.',
  runningTitle: 'Consultas en curso',
  running: 'Consultando…',
  outOfRange: 'Fuera de alcance',
  outOfRangeDetail:
    'La compañía no proporcionó la ubicación de este número. El equipo puede estar apagado, sin señal o fuera del área de cobertura.',
  lookupError: 'Error en la consulta',
  lookupFailed: 'No fue posible completar la consulta. Intenta de nuevo más tarde.',
  elapsed: 'Tiempo',
  answeredIn: 'Respondió en',
  dismiss: 'Quitar aviso',
  noCoordinates: 'Sin coordenadas',
  noCoordinatesDetail: 'La compañía respondió, pero sin ubicación: el globo no se mueve.',
  openExternal: 'Abrir en Google Maps',
  historyTitle: 'Consultas de esta sesión',
  historyEmpty: 'Aquí aparecen tus consultas. Se borran al cerrar la pestaña.',
  groupLocation: 'Ubicación de la antena',
  groupNetwork: 'Red',
  groupDevice: 'Dispositivo',
  areaHint: 'El dispositivo está dentro del círculo, no en el punto exacto.',
  referenceRadius: 'referencia',
  copySummary: 'Copiar ficha',
  copied: 'Copiada.',
  copyFailed: 'No se pudo copiar: selecciona el texto y usa Ctrl+C.',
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
  deviceModel: 'Modelo',
  imei: 'IMEI',
} as const;
