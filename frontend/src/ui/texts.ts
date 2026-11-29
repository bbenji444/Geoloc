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
  copyResults: 'Copiar resultados',
  copyChosen: (count: number) => `Copiar seleccionados (${String(count)})`,
  colSeq: 'N.º',
  colWhen: 'Fecha y hora',
  colPhone: 'Número',
  colSource: 'Compañía',
  colPoint: 'Ubicación',
  colElapsed: 'Tiempo',
  // El historial dice solo cómo salió (Benji, 29/11/2026: «solamente pon
  // exitoso y error»); el porqué de un error queda al pasar el ratón.
  historySuccess: 'Exitoso',
  historyError: 'Error',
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
  showChosen: (count: number) => `Ver seleccionados en el mapa (${String(count)})`,
  // El aviso del monitor (GlobeUnavailable), con lo que sigue funcionando aquí.
  globeLostTitle: 'No se pudo dibujar el globo',
  globeLostDetail:
    'El navegador apagó los gráficos 3D de la página. Suele pasar cuando la tarjeta de video se queda sin memoria, por ejemplo con muchas pestañas abiertas. La búsqueda y el historial siguen funcionando.',
  reload: 'Recargar',
  // Confirmar antes de cada búsqueda, nueva o repetida (Benji, 29/11/2026).
  confirmTitle: 'Confirmar búsqueda',
  confirmOne: '¿Estás seguro de que el número es',
  confirmMany: (count: number) => `¿Estás seguro de buscar estos ${String(count)} números?`,
  confirmMore: (count: number) => `y ${String(count)} más`,
  confirmHint: 'Cada consulta queda en la bitácora.',
  confirm: 'Confirmar',
  // Botón para girar ya, sin esperar los 30 s (Benji, 29/11/2026).
  spinGlobe: 'Girar el globo',
  spinGlobeShort: 'Girar',
  // Historial en el panel izquierdo y ayudas de la ficha (Benji, 27/11/2026).
  historyNav: 'Historial',
  historyNavLabel: 'Historial de consultas',
  historyClose: 'Cerrar el historial',
  historyFilter: 'Filtrar por número',
  historyNoMatch: 'Ningún número coincide.',
  historySearchPlaceholder: 'Buscar por número…',
  historyOpen: 'Historial',
  rerun: 'Consultar de nuevo',
  copyCoordinates: 'Copiar coordenadas',
  coordinatesCopied: 'Coordenadas copiadas.',
  moreDetails: 'Más datos',
  shortcutHint: 'para escribir un número',
  // El historial: todas las consultas guardadas en el servidor, en una sola
  // lista (Benji, 29/11/2026).
  historyAllLocated: 'Solo con ubicación',
  historyAllEmpty: 'Aún no hay consultas. Cada número que consultes queda aquí.',
  historyAllEmptyLocated: 'Ninguna de tus consultas trajo ubicación todavía.',
  historyAllLoading: 'Cargando tus consultas…',
  historyAllFailed: 'No se pudieron cargar tus consultas.',
  historyAllStale: 'No se pudo actualizar el historial.',
  historyAllMore: 'Cargar más',
  historyAllLoadingMore: 'Cargando…',
  historyAllOpen: 'Ver en la ficha y en el globo',
  // Lo que se ve: fichas y zonas de los elegidos (Benji, 29/11/2026).
  hideCard: 'Quitar de la vista',
  shownCount: 'a la vista en el globo',
  hideAllCards: 'Quitar todas',
  compare: 'Ver también en el globo',
  today: 'Hoy',
  yesterday: 'Ayer',
  cancelled: 'Cancelada',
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
