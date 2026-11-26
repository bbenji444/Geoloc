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
  submitting: 'Buscando…',
  help: 'Cada consulta queda en la bitácora.',
  noResults: 'Sin resultados',
  noResultsDetail: 'La compañía no devolvió datos de ese número.',
  noCoordinates: 'Sin coordenadas',
  noCoordinatesDetail: 'La compañía respondió, pero sin ubicación: el globo no se mueve.',
  coordinates: 'Coordenadas',
  openExternal: 'Abrir en otra pestaña',
  historyTitle: 'Consultas de esta sesión',
  historyEmpty: 'Aquí aparecen tus consultas. Se borran al cerrar la pestaña.',
} as const;

/** Nombre de cada campo de la tarjeta. */
export const FIELD_LABELS = {
  label: 'Nombre',
  query: 'Número',
  source: 'Compañía',
  recordCode: 'Código de registro',
  sectorCode: 'Código de sector',
  carrierCode: 'Código de proveedor',
} as const;
