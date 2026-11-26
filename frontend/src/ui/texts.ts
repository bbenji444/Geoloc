/**
 * Frases nuevas de «Localizar», juntas para revisarlas de una vez
 * (CLAUDE.md §6.2). Las que ya existen en el monitor para la misma situación
 * («Buscando…», «Buscar») se reutilizan tal cual en cada componente.
 */
export const TEXTS = {
  sourceLabel: 'Fuente',
  queryLabel: 'Identificador',
  queryPlaceholder: 'Escribe el identificador, por ejemplo REF-1001',
  submit: 'Buscar',
  submitting: 'Buscando…',
  help: 'Cada consulta queda en la bitácora.',
  noResults: 'Sin resultados',
  noResultsDetail: 'La fuente no conoce ese identificador.',
  noCoordinates: 'Sin coordenadas',
  noCoordinatesDetail: 'La fuente lo conoce, pero no trae su ubicación: el globo no se mueve.',
  coordinates: 'Coordenadas',
  openExternal: 'Abrir en otra pestaña',
  historyTitle: 'Consultas de esta sesión',
  historyEmpty: 'Aquí aparecen tus consultas. Se borran al cerrar la pestaña.',
} as const;

/** Nombre de cada campo de la tarjeta. */
export const FIELD_LABELS = {
  label: 'Nombre',
  query: 'Identificador',
  source: 'Fuente',
  recordCode: 'Código de registro',
  sectorCode: 'Código de sector',
  carrierCode: 'Código de proveedor',
} as const;
