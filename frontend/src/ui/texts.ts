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
  copyChosen: (count: number) => `Copiar selección (${String(count)})`,
  selectAll: 'Seleccionar todos',
  deselectAll: 'Deseleccionar todos',
  historyActions: 'Acciones del historial',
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
  share: 'Compartir',
  queriedAt: 'Consultado',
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
  // El globito del botón «Historial» (Benji, 03/12/2026: «no veo algo nuevo»).
  historyUnseen: (count: number) =>
    count === 1 ? '1 resultado nuevo sin ver' : `${String(count)} resultados nuevos sin ver`,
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
  // Búsquedas automáticas (F6, ADR-0002; Benji, 30/11/2026 y 01/12/2026).
  automaticSection: 'Automáticas',
  automaticTitle: 'Búsquedas automáticas',
  automaticDescription:
    'Consulta un número a una compañía a horas fijas o cada X minutos, en las fechas que elijas. Cada corrida es una consulta real: queda en la bitácora, en el historial y en el globo.',
  automaticNew: '+ Nueva búsqueda',
  automaticNewTitle: 'Nueva búsqueda automática',
  automaticEditTitle: 'Editar búsqueda automática',
  automaticUsage: (runs: number, limit: number) =>
    `Usas ${String(runs)} de ${String(limit)} consultas al día.`,
  automaticLoading: 'Cargando tus búsquedas automáticas…',
  automaticEmpty:
    'Todavía no tienes búsquedas automáticas. Crea la primera con «+ Nueva búsqueda» o con «Automatizar» en la ficha de un resultado.',
  automaticPhone: 'Número',
  automaticNote: 'Nota (opcional)',
  automaticNotePlaceholder: 'Por ejemplo: Caso 123',
  automaticTimes: '¿A qué horas? (hora de CDMX)',
  // El selector ya agrega la hora al elegirla (Benji, 04/12/2026).
  automaticAddTime: 'Agregar hora',
  automaticAddTimeShort: '+ Hora',
  automaticAddTimeDone: 'Agregar',
  automaticTimesEmpty: 'Elige al menos una hora.',
  // El selector de hora de la consola (`HudTimePicker`, F7).
  timePickerDialog: (label: string) => `Elegir hora: ${label}`,
  timePickerHours: 'Horas',
  timePickerMinutes: 'Minutos',
  timePickerDone: 'Listo',
  timePickerEmpty: '--:--',
  automaticRemoveTime: (time: string) => `Quitar las ${time}`,
  automaticMaxTimes: (max: number) => `Máximo ${String(max)} horas al día.`,
  automaticDays: '¿Qué días?',
  automaticAllDays: 'Ninguno marcado = todos los días.',
  automaticEndsOn: '¿Hasta qué día?',
  automaticEndsOnHint: (maxDays: number) =>
    `Máximo ${String(maxDays)} días desde hoy; después se apaga sola.`,
  // «Cada X minutos» y el rango de fechas (ADR-0006; Benji, 02/12/2026: «quiero
  // también opciones como intervalo de cada 20 minutos, cada 30, etcétera, y
  // que pongamos un intervalo de fechas»).
  automaticModeLabel: 'Cómo elegir las horas',
  automaticModeTimes: 'Horas fijas',
  automaticModeInterval: 'Cada X minutos',
  automaticIntervalStart: 'Desde las',
  automaticIntervalEvery: 'Cada cuánto',
  // Las opciones de «Cada cuánto»: «20 min», «1 h», «1 h 30».
  automaticEveryMinutes: (minutes: number) => `${String(minutes)} min`,
  automaticEveryHours: (hours: number, minutes: number) =>
    minutes === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(minutes)}`,
  automaticEveryAria: (minutes: number) => `Cada ${String(minutes)} minutos`,
  automaticIntervalOther: 'Otro',
  automaticIntervalCustom: 'Minutos entre consultas',
  automaticIntervalEnd: '¿Hasta cuándo?',
  automaticIntervalByCount: 'Cuántas',
  automaticIntervalByUntil: 'Hora de fin',
  automaticIntervalCount: 'Número de consultas',
  // «Número de consultas» no cabe en el campo de media columna.
  automaticIntervalCountPlaceholder: 'Por ejemplo, 6',
  automaticIntervalUntil: 'Hasta las',
  automaticIntervalHint: (min: number, max: number, runs: number) =>
    `De ${String(min)} a ${String(max)} minutos y hasta ${String(runs)} consultas al día. Una hora de fin antes que la de inicio es del día siguiente.`,
  automaticDates: '¿Qué fechas?',
  automaticDatesLabel: 'Fechas',
  automaticDatesFromToday: 'Desde hoy',
  automaticDatesRange: 'Rango de fechas',
  automaticStartsOn: 'Desde',
  automaticEndsOnShort: 'Hasta',
  automaticRangeHint: (maxDays: number) =>
    `Fuera del rango no corre. Máximo ${String(maxDays)} días desde hoy; después se apaga sola.`,
  automaticPreview: 'Vista previa',
  automaticPreviewNext: 'Próximas',
  automaticPreviewTotal: (total: number) =>
    total === 1 ? '1 consulta en total' : `${String(total)} consultas en total`,
  automaticPreviewIncomplete: 'Completa la regla para ver las próximas consultas.',
  automaticStarts: (date: string) => `Empieza el ${date}`,
  // Los mismos mensajes que el servidor (domain/automatic_plan.py).
  automaticIntervalStartMissing: 'Elige la hora de inicio.',
  automaticIntervalEveryRange: (min: number, max: number) =>
    `El intervalo va de ${String(min)} a ${String(max)} minutos. Con menos de ${String(min)} no da tiempo: una consulta tarda hasta 4 minutos y el reloj revisa con 10 de margen.`,
  automaticIntervalBoth: 'Elige cuántas consultas hacer o a qué hora terminar, no las dos.',
  automaticIntervalEndMissing: 'Elige cuántas consultas hacer o a qué hora terminar.',
  automaticIntervalUntilMissing: 'Elige la hora de fin.',
  automaticIntervalUntilSame: 'La hora de fin debe ser distinta de la de inicio.',
  automaticIntervalAtLeastOne: 'Haz al menos una consulta.',
  automaticIntervalTooMany: (max: number, runs: number) =>
    `Una búsqueda hace hasta ${String(max)} consultas al día (con esta regla serían ${String(runs)}).`,
  automaticIntervalTooLong: (every: number, fit: number, runs: number) =>
    `Cada ${String(every)} minutos caben hasta ${String(fit)} consultas en un día (con esta regla serían ${String(runs)}): más se encimarían con las del día siguiente.`,
  automaticStartsOnMissing: 'Elige el primer día del rango.',
  automaticRangeOrder: (from: string, to: string) =>
    `La fecha de inicio (${from}) es después de la de fin (${to}): elige el rango en orden.`,
  automaticRangeNoDays: (from: string, to: string) =>
    `Del ${from} al ${to} no cae ninguno de los días elegidos: agrega días o cambia las fechas.`,
  automaticNoRunsLeft:
    'Con esta regla ya no queda ninguna consulta por hacer (la última ya pasó): cambia las horas o la fecha de fin.',
  // Junto al botón de guardar, cuando lo apaga `automaticNoRunsLeft`.
  automaticNoRunsBlocked:
    'No se puede guardar: no le queda ninguna consulta por hacer (ve la vista previa).',
  // Junto al botón de guardar, cuando falta algo (Benji, 04/12/2026: el botón
  // salía apagado, con el cursor de bloqueado, sin decir por qué).
  automaticBlocked: (reason: string) => `No se puede guardar: ${reason}.`,
  automaticBlockedPhone: 'falta el número (10 dígitos)',
  automaticBlockedTimes: 'elige al menos una hora',
  automaticBlockedInterval: 'completa «Cada X minutos»',
  automaticBlockedTimesProblem: 'revisa el aviso de las horas',
  automaticBlockedEndsOn: 'elige hasta qué día',
  automaticBlockedStartsOn: 'elige el primer día del rango',
  automaticBlockedDates: 'revisa el aviso de las fechas',
  // La regla en palabras: «Los jueves, cada 30 minutos de 14:00 a 16:30 (6
  // consultas), hasta el 31/12/2026.»
  automaticRuleEveryDay: 'todos los días',
  automaticRuleWorkdays: 'de lunes a viernes',
  automaticRuleOnDays: (names: string) => `los ${names}`,
  automaticRuleTimes: (list: string) => `a las ${list}`,
  automaticRuleOnce: (time: string) => `a las ${time} (1 consulta)`,
  automaticRuleInterval: (
    every: number,
    from: string,
    to: string,
    runs: number,
    nextDay: boolean,
  ) =>
    `cada ${String(every)} minutos de ${from} a ${to}${nextDay ? ' del día siguiente' : ''} (${String(runs)} consultas)`,
  automaticRuleRange: (from: string, to: string) => `del ${from} al ${to}`,
  automaticEmail: 'Avisarme por correo',
  // El renglón plegado de correo y reporte (Benji, 04/12/2026: menos a la vista).
  automaticMail: 'Correo',
  automaticMailSummary: (notify: boolean, reports: number) => {
    let report = `reporte a ${String(reports)} correos`;
    if (reports === 0) report = 'sin reporte';
    else if (reports === 1) report = 'reporte a 1 correo';
    return `${notify ? 'con aviso' : 'sin aviso'} · ${report}`;
  },
  automaticEmailHint:
    'Llega al correo de tu cuenta en «Accesos», sin la ubicación: el número tapado, si salió bien y la hora. Si tu cuenta no tiene correo, no llega.',
  // «Enviar reporte a» (Benji, 02/12/2026): el reporte PDF de cada corrida.
  automaticReportTo: 'Enviar reporte a',
  automaticReportPlaceholder: 'correo@ejemplo.com',
  automaticReportAdd: '+ Agregar',
  automaticReportRemove: (email: string) => `Quitar ${email}`,
  automaticReportHint: (max: number) =>
    `Tras cada corrida, a cada correo le llega el reporte en PDF (con la ubicación). Escribe uno y pulsa Enter; hasta ${String(max)}.`,
  automaticReportInvalid: (value: string) => `«${value}» no parece un correo válido.`,
  automaticReportFull: (max: number) => `Máximo ${String(max)} correos.`,
  automaticReportChip: (count: number) =>
    count === 1 ? 'Reporte a 1 correo' : `Reporte a ${String(count)} correos`,
  automaticDaily: (runs: number, limit: number) =>
    `Tope: ${String(runs)} de ${String(limit)} consultas al día (todas tus búsquedas).`,
  automaticOverLimit: 'Pasa de tu tope diario: quita horas o pausa otra búsqueda.',
  automaticSave: 'Programar',
  automaticSaveChanges: 'Guardar cambios',
  automaticSaving: 'Guardando…',
  automaticConfirmTitle: 'Confirmar búsqueda automática',
  // `dates`: «hasta el 07/12/2026» o «del 04/12/2026 al 08/12/2026».
  automaticSpend: (phone: string, company: string, perDay: number, dates: string, total: number) =>
    `Se consultará ${phone} a ${company} ${String(perDay)} ${perDay === 1 ? 'vez' : 'veces'} al día ${dates}: ${String(total)} ${total === 1 ? 'consulta' : 'consultas'} en total.`,
  automaticConfirmHint: 'Cada corrida es una consulta real y queda en la bitácora.',
  automaticNext: 'Próxima',
  // Antes de «Próxima: mañana 07:00» si hoy ya corrió todo lo que le tocaba.
  automaticDoneToday: 'Hoy ya no hay más',
  automaticLast: 'Última',
  automaticNoRuns: 'Todavía no ha corrido.',
  automaticUntil: (date: string) => `hasta el ${date}`,
  automaticLeft: (count: number) =>
    count === 1 ? 'falta 1 consulta' : `faltan ${String(count)} consultas`,
  automaticPaused: 'Pausada',
  automaticEnded: 'Terminó',
  automaticWithEmail: 'Con correo',
  automaticPause: 'Pausar',
  automaticResume: 'Reanudar',
  automaticEdit: 'Editar',
  automaticDelete: 'Borrar',
  automaticDeleteWhat: (masked: string) => `la búsqueda automática de ${masked}`,
  automaticRuns: 'Ver corridas',
  automaticRunsHide: 'Ocultar corridas',
  automaticRunsLoading: 'Cargando corridas…',
  automaticRunsEmpty: 'Todavía no hay corridas.',
  automaticRunning: 'En curso',
  automaticMissed: 'Omitida',
  automaticTomorrow: 'mañana',
  // Las fichas en ventana y la lista de lo que se ve (F7; Benji, 01/12/2026:
  // «que no se vea todo amontonado, necesito mucho orden»).
  shownList: 'A la vista en el globo',
  openCard: 'Abrir la ficha de',
  cardWindow: (seq: string) => `Ficha del N.º ${seq}`,
  closeCard: 'Cerrar la ficha',
  previousCard: 'Anterior',
  nextCard: 'Siguiente',
  cardPosition: (index: number, total: number) => `${String(index)} de ${String(total)}`,
  samePoint: 'Mismo punto',
  samePointAs: 'Mismo punto que',
  samePointHint: 'Dieron la misma antena: en el globo van juntos.',
  dragCard: 'Arrastra la ficha para moverla',
  imeiOpen: 'Ver el equipo de este IMEI',
  // En la ficha de un resultado y en el historial.
  automate: 'Automatizar',
  automateHint: 'Consultar este número solo, a horas fijas',
  automaticChip: 'Automática',
  automaticChipHint: 'La hizo una búsqueda automática',
  // «Accesos» → «Búsquedas»: las de todas las personas (solo superusuarios;
  // Benji, 01/12/2026: «saber qué está buscando cada uno»).
  teamTab: 'Búsquedas',
  teamTitle: 'Búsquedas de todas las personas',
  teamIntro:
    'Qué número consultó cada persona, a qué compañía, cuándo y cómo salió. Revisarlas también queda en la bitácora.',
  teamPerson: 'Persona',
  teamEveryone: 'Todas las personas',
  teamStatus: 'Resultado',
  teamAnyStatus: 'Todos',
  teamSucceeded: 'Exitosas (con ubicación)',
  teamFailed: 'Fallidas (todas)',
  teamOutOfRange: 'Fuera de alcance',
  teamSourceError: 'Error de la compañía',
  teamSource: 'Compañía',
  teamAnySource: 'Las dos',
  teamOrigin: 'Cómo se lanzó',
  teamAnyOrigin: 'A mano y automáticas',
  teamManual: 'A mano',
  teamAutomatic: 'Automáticas',
  teamFrom: 'Desde',
  teamTo: 'Hasta',
  teamNumber: 'Número',
  teamNumberPlaceholder: 'Dígitos del número',
  teamClear: 'Quitar filtros',
  teamSummary: 'Por persona',
  teamSummaryEmpty: 'Nadie ha buscado con estos filtros.',
  teamLookups: (count: number) => (count === 1 ? '1 búsqueda' : `${String(count)} búsquedas`),
  teamSuccessRate: (percent: string) => `${percent} exitosas`,
  teamLast: 'Última',
  teamFailedCount: (count: number) => (count === 1 ? '1 fallida' : `${String(count)} fallidas`),
  teamAutomaticCount: (count: number) =>
    count === 1 ? '1 automática' : `${String(count)} automáticas`,
  teamPickPerson: 'Ver solo las de esta persona',
  teamLoading: 'Cargando búsquedas…',
  teamEmpty: 'No hay búsquedas con estos filtros.',
  teamMore: 'Ver más',
  teamShowOnGlobe: 'Ver en el globo',
  teamShowOnGlobeOf: (phone: string, person: string) => `Ver en el globo ${phone}, de ${person}`,
  teamViaOraculo: 'Por Oráculo',
  teamDirect: 'Directo',
  teamExport: 'Exportar CSV',
  teamExporting: 'Exportando…',
  teamExported: (count: number) =>
    count === 1 ? 'Se descargó 1 búsqueda.' : `Se descargaron ${String(count)} búsquedas.`,
  teamExportTruncated: (count: number) =>
    `Se descargaron las ${String(count)} más recientes; acota las fechas para bajar el resto.`,
  teamExportEmpty: 'No hay nada que exportar con estos filtros.',
  colPerson: 'Persona',
  colUser: 'Usuario',
  colStatus: 'Resultado',
  colDetail: 'Detalle',
  colOrigin: 'Origen',
  colVia: 'Entrada',
  colLat: 'Latitud',
  colLng: 'Longitud',
  colRadius: 'Radio (m)',
  colElapsedSeconds: 'Duración (s)',
  // Ficha del equipo al tocar el IMEI (F7, ADR-0004; Benji, 01/12/2026).
  deviceTitle: 'Ficha del equipo',
  deviceClose: 'Cerrar la ficha del equipo',
  // El botón de abajo en el celular (la «×» de arriba lleva deviceClose).
  deviceCloseShort: 'Cerrar',
  deviceLoading: 'Identificando el equipo…',
  deviceLoadingSteps: ['Leyendo el TAC', 'Buscando el modelo', 'Trayendo la foto'],
  deviceNotFound: 'Modelo no encontrado',
  deviceNotFoundDetail:
    'Los primeros 8 dígitos de este IMEI no están en la lista pública de modelos.',
  deviceNoSpecs: 'No hay características públicas de este modelo.',
  devicePartial:
    'No se pudo consultar internet: solo se muestran la marca y el modelo. Intenta más tarde.',
  deviceNoImage: 'Sin foto',
  deviceRetry: 'Reintentar',
  deviceBrand: 'Marca',
  deviceModelCode: 'Clave',
  deviceYear: 'Año',
  deviceVariant: 'Variante',
  deviceTac: 'TAC',
  devicePhotoCredit: 'Foto',
  deviceSources: 'Fuentes',
  deviceValuesNote: 'Los valores vienen como los publica la fuente (en inglés).',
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

/**
 * Frases de «Casos» (F7, ADR-0003): carpetas, números, seguimiento y la
 * reproducción del trayecto. Aparte de `TEXTS` para revisarlas juntas.
 */
export const CASE_TEXTS = {
  section: 'Casos',
  title: 'Carpetas de casos',
  description:
    'Junta los números de un caso y mira su trayecto en el globo: de antena en antena, con la hora, la distancia y la velocidad estimada.',
  readOnlyAll: 'Como superusuario ves todas las carpetas; las de otras personas, solo para leer.',
  newCase: '+ Nueva carpeta',
  newTitle: 'Nueva carpeta',
  editTitle: 'Editar carpeta',
  name: 'Nombre del caso',
  namePlaceholder: 'Ej. Robo en el Centro, CI-123/2026',
  notes: 'Notas',
  notesPlaceholder: 'Lo que ayude a quien abra la carpeta: hechos, fechas, a quién avisar…',
  create: 'Crear carpeta',
  save: 'Guardar cambios',
  saving: 'Guardando…',
  loading: 'Cargando carpetas…',
  empty: 'Todavía no hay carpetas. Crea una y agrega los números del caso.',
  emptyFilter: 'No hay carpetas con este filtro.',
  filterLabel: 'Mostrar',
  filterOpen: 'Abiertas',
  filterClosed: 'Cerradas',
  filterAll: 'Todas',
  open: 'Abierta',
  closed: 'Cerrada',
  close: 'Cerrar caso',
  reopen: 'Reabrir',
  edit: 'Editar carpeta',
  editNameHint: 'Editar nombre y notas',
  delete: 'Borrar',
  deleteWhat: (name: string) => `la carpeta «${name}»`,
  // Benji, 03/12/2026: «necesito que la gente encuentre cómo volver».
  back: 'Volver a carpetas',
  breadcrumbs: 'Ubicación en Casos',
  caseNumber: (id: number) => `Carpeta ${String(id)}`,
  numbersCount: (count: number) => (count === 1 ? '1 número' : `${String(count)} números`),
  updated: (when: string) => `Actualizada ${when}`,
  createdBy: (name: string) => `De ${name}`,
  readOnly: 'Solo lectura',
  readOnlyHint: (name: string) =>
    `Esta carpeta es de ${name}: la puedes ver, pero solo quien la creó la cambia.`,
  someoneElse: 'otra persona',
  closedHint: 'Carpeta cerrada: reábrela para agregar números o seguirlos.',
  numbersTitle: 'Números del caso',
  noNumbers: 'Esta carpeta todavía no tiene números.',
  addNumber: 'Agregar número',
  label: 'Etiqueta (opcional)',
  labelPlaceholder: 'Ej. Sospechoso 1, víctima…',
  add: 'Agregar',
  adding: 'Agregando…',
  linked: (count: number) =>
    count === 1 ? '1 consulta en el caso' : `${String(count)} consultas en el caso`,
  lastAt: (when: string) => `última ${when}`,
  watchTrack: 'Ver trayecto',
  watching: 'En pantalla',
  follow: 'Seguir',
  followHint: 'Consultarlo solo cada cierto tiempo (búsqueda automática)',
  following: (every: string) => `Seguimiento ${every}`,
  followPaused: 'Seguimiento en pausa',
  remove: 'Quitar',
  removeWhat: (number: string) => `${number} de la carpeta`,
  removeHint: 'Su búsqueda automática, si tiene, sigue en «Automáticas».',
  // El seguimiento (cada X minutos).
  followTitle: 'Seguir número',
  followIntro: (masked: string) =>
    `Se crea una búsqueda automática de ${masked} con la nota del caso. La ves y la pausas en «Automáticas».`,
  followStart: 'Primera consulta',
  followEvery: 'Cada',
  followCount: 'Consultas al día',
  followTimes: (times: string) => `Horas: ${times}.`,
  followFits: (count: number) => `Con esta frecuencia caben hasta ${String(count)} al día.`,
  followSave: 'Empezar seguimiento',
  everyMinutes: (minutes: number) =>
    minutes % 60 === 0
      ? `cada ${String(minutes / 60)} ${minutes === 60 ? 'hora' : 'horas'}`
      : `cada ${String(minutes)} min`,
  // El reproductor del trayecto.
  trackTitle: 'Trayecto',
  trackPick: 'Elige un número para ver su trayecto.',
  trackLoading: 'Trazando el trayecto…',
  trackEmpty: 'Este número todavía no tiene consultas en el caso.',
  trackNoCoordinates:
    'Ninguna de estas consultas trae coordenadas: la línea de tiempo sigue, pero no hay recorrido que dibujar.',
  play: 'Reproducir',
  pause: 'Pausar',
  replay: 'Repetir',
  previous: 'Parada anterior',
  next: 'Parada siguiente',
  speed: 'Velocidad',
  timeline: 'Línea de tiempo del trayecto',
  followCamera: 'Cámara: seguir',
  overview: 'Vista general',
  // Benji, 02/12/2026: «que ese mismo seguimiento también se pueda ver en el globo».
  globeView: 'Vista en globo',
  globeViewExit: 'Salir del globo',
  // Los mismos botones en el celular, donde el texto largo no cabe sobre el mapa.
  followCameraShort: 'Perseguir',
  overviewShort: 'Ver todo',
  globeViewShort: 'Globo',
  // Modo del trayecto: el recorrido animado o el mapa de calor (02/12/2026).
  viewModeLabel: 'Cómo se ve el trayecto',
  controlsBigger: 'Mandos con etiquetas',
  controlsSmaller: 'Mandos compactos (solo íconos)',
  viewModeRoute: 'Recorrido',
  viewModeHeat: 'Mapa de calor',
  heatLegendTitle: 'Tiempo en la antena',
  heatLegendTap: 'Toca una zona para acercarte y ver su detalle',
  // El detalle de una zona de calor (Benji, 02/12/2026: «si les hago clic a
  // las zonas de calor, me tiene que dar datos… cuánto tiempo estuvo»).
  heatSiteLabel: 'Detalle de la zona',
  heatSiteClose: 'Cerrar el detalle',
  heatSiteTime: 'Tiempo aprox.',
  heatSiteVisits: 'Consultas',
  heatSiteFirst: 'Primera',
  heatSiteLast: 'Última',
  heatSiteAntenna: (ids: string) => `Antena ${ids}`,
  heatSiteLane: (time: string, visits: number) =>
    `${time} · ${visits === 1 ? '1 consulta' : `${String(visits)} consultas`}`,
  heatSiteNote: 'Tiempo estimado hasta la siguiente consulta (de 5 min a 3 h cada una).',
  heatLegendHint:
    'Cada antena calienta según el tiempo que el número se quedó ahí, hasta su siguiente consulta (de 5 min a 3 h por consulta; 3 h o más es lo más cálido). Con varios números se suman.',
  hudTime: 'Hora',
  hudPlace: 'Lugar',
  hudDistance: 'Recorrido',
  hudSpeed: 'Velocidad',
  hudSpeedEstimated: 'estimada',
  hudStop: (index: number, total: number) => `Parada ${String(index)} de ${String(total)}`,
  hudNoCoordinates: 'Sin coordenadas',
  hudNoCoordinatesHint: 'Esta consulta no trajo ubicación: el marcador sigue de largo.',
  hudSearching: 'Ubicando…',
  hudSpeedHint:
    'Distancia en línea recta entre antenas entre el tiempo que pasó: una estimación, no la velocidad real.',
  radius: (meters: string) => `Radio ${meters}`,
  stopTick: (index: number, when: string, located: boolean) =>
    `Parada ${String(index)}, ${when}${located ? '' : ', sin coordenadas'}`,
  // «Agregar a caso» (historial y ficha).
  addToCase: 'Agregar a caso',
  addToCaseHint: 'Guardar este número en una carpeta de caso',
  addToCaseTitle: 'Agregar a una carpeta',
  addToCaseIntro: (masked: string) =>
    `Elige la carpeta para ${masked}. Si ya estaba, solo se liga esta consulta.`,
  addToCaseNone: 'No tienes carpetas abiertas. Crea una aquí mismo:',
  addToCaseQuick: 'Nombre de la carpeta nueva',
  addToCaseCreate: 'Crear y agregar',
  alreadyIn: 'Ya está',
  addedTo: (name: string) => `Agregado a «${name}».`,
  openCase: 'Abrir carpeta',
  // «Agregar número» con el historial propio (Benji, 02/12/2026: «que
  // conforme yo voy escribiendo el número, me vaya saliendo el dropdown con
  // las opciones disponibles, con su respectiva fecha y hora»).
  historyListLabel: 'Números de tu historial',
  historySearching: 'Buscando en tu historial…',
  historyNoMatches: 'Ningún número de tu historial empieza así.',
  historyNumberDetail: (lookups: number, located: number, when: string) =>
    `${lookups === 1 ? '1 consulta' : `${String(lookups)} consultas`} · ${String(located)} con ubicación · última ${when}`,
  historyInCase: 'Ya en la carpeta',
  historyLookupsTitle: (phone: string) => `Consultas de ${phone} en tu historial`,
  historyLookupsHint:
    'Marca las que cuentan para el caso. Las que hagas desde que lo agregues cuentan solas.',
  historyLoading: 'Cargando sus consultas…',
  historyEmpty:
    'Este número no tiene consultas en tu historial: cuentan las que hagas desde que lo agregues.',
  historyAll: 'Todas sus consultas',
  historyAllHint: 'También las que no se ven en la lista (las más viejas), con el filtro elegido.',
  // El filtro de las consultas del historial (Benji, 02/12/2026: «por
  // default siempre solo las que tienen ubicación»).
  historyFilterLabel: 'Qué consultas ver',
  historyFilterLocated: 'Con ubicación',
  historyFilterNotLocated: 'Sin ubicación',
  historyFilterAll: 'Todas',
  historyAllFiltered: (located: boolean) =>
    located ? 'Todas sus consultas con ubicación' : 'Todas sus consultas sin ubicación',
  historyEmptyFiltered: (located: boolean) =>
    located
      ? 'Este número no tiene consultas con ubicación en tu historial. Elige «Todas» para ver las demás.'
      : 'Este número no tiene consultas sin ubicación en tu historial.',
  historyNoMatchesFiltered: 'Ningún número de tu historial empieza así con ese filtro.',
  historyMore: 'Ver más',
  historyLocated: 'Con ubicación',
  historyNotLocated: 'Sin ubicación',
  historyAlreadyLinked: 'Ya cuenta',
  historyChosen: (count: number) =>
    count === 1 ? '1 consulta elegida' : `${String(count)} consultas elegidas`,
  historyRow: (when: string, company: string, located: boolean) =>
    `${when}, ${company}, ${located ? 'con ubicación' : 'sin ubicación'}`,
  // Las tres acciones de cada número, siempre las tres (Benji, 03/12/2026:
  // no entendía por qué un número tenía «Seguir» y otro no).
  followAction: 'Seguir cada cierto tiempo',
  followActive: (every: string) => `Seguimiento activo ${every}`,
  followActiveHint: 'Ya se consulta solo; se cambia o se pausa en «Automáticas».',
  carriersLabel: (names: string) => `Compañía: ${names}`,
  linkFromHistory: 'Consultas del historial',
  linkFromHistoryHint: 'Agregar al caso consultas que ya habías hecho de este número',
  linkFromHistoryTitle: 'Agregar consultas del historial',
  linkSave: 'Ligar al caso',
  linking: 'Ligando…',
  linkedDone: (count: number) =>
    count === 1 ? 'Se ligó 1 consulta al caso.' : `Se ligaron ${String(count)} consultas al caso.`,
  // Varios números en el trayecto (Benji, 02/12/2026: «que tú puedas ver un
  // número, otro o ambos al mismo tiempo»).
  lanesLabel: 'Números en el trayecto',
  lanesHint:
    'Toca un número para que la cámara lo siga. El ojo lo muestra u oculta en el mapa y el círculo cambia su color.',
  lanePrimary: 'Principal',
  // Benji, 02/12/2026: «el usuario tiene que poder elegir de qué número o
  // persona; o sea, alternar entre uno y otro».
  laneFollowHint: 'Seguir a este número: la cámara y las cifras de abajo serán las suyas.',
  laneShow: (name: string) => `Ver en el mapa: ${name}`,
  watchCardHint: 'Seguir este número en el trayecto',
  cameraTarget: 'Cámara:',
  cameraTargetLabel: 'A quién sigue la cámara',
  laneMarkerHint: 'Toca el marcador o una antena de un número para seguirlo.',
  // «Que el usuario pueda personalizar los colores… según el número».
  laneColorButton: (name: string) => `Color de ${name}`,
  laneColorOption: (color: string) => `Color ${color}`,
  laneColorGrid: 'Paleta',
  laneColorFree: 'A tu gusto',
  laneColorHue: 'Tono',
  laneColorLight: 'Luz',
  laneColorPreview: 'Color elegido',
  laneColorUse: 'Usar este color',
  hudFollowing: (name: string) => `Siguiendo a ${name}`,
  // Plegar el HUD a una línea (Benji, 04/12/2026).
  hudCollapse: 'Plegar el panel de datos',
  hudExpand: 'Desplegar el panel de datos',
  // La ficha técnica de una parada o de un tramo (Benji, 04/12/2026: al
  // tocar un punto o la línea, acercarse y ver sus datos).
  pointCardLabel: 'Ficha técnica de la parada',
  legCardLabel: 'Ficha técnica del tramo',
  pointCardClose: 'Cerrar la ficha',
  pointCardStop: (index: number, total: number) => `Parada ${String(index)} de ${String(total)}`,
  pointCardLeg: (from: number, to: number) => `Tramo ${String(from)} → ${String(to)}`,
  pointCardWhen: 'Fecha y hora',
  pointCardAntenna: 'Antena',
  pointCardImei: 'IMEI',
  pointCardModel: 'Equipo',
  pointCardFromPrevious: (index: number) => `Desde la ${String(index)}`,
  pointCardFirst: 'Primera parada',
  pointCardSpeed: 'Velocidad est.',
  pointCardDwell: 'Tiempo ahí',
  pointCardDwellHint: 'Hasta la siguiente consulta del número.',
  pointCardLast: 'Última consulta',
  pointCardDepart: 'Salida',
  pointCardArrive: 'Llegada',
  pointCardDistance: 'Distancia',
  pointCardDuration: 'Tiempo',
  // El número seguido aún no tiene consulta a esta hora: su marcador espera
  // en su primera antena (Benji, 03/12/2026).
  hudStartsAt: (when: string) => `Empieza el ${when}`,
  hudStartsAtHint:
    'Este número todavía no tiene consultas a esta hora: su marcador espera en su primera ubicación y arranca al llegar su primera consulta.',
  // «Vista dividida» (Benji, 03/12/2026: «que se divida el mapa en dos y se
  // muestren las dos vistas de los dos usuarios… si son 4, en 4»).
  splitView: 'Vista dividida',
  splitViewExit: 'Vista de un solo mapa',
  splitViewShort: 'Dividir',
  splitViewNeedsTwo:
    'Vista dividida: muestra al menos dos números (con su ojo) para verlos lado a lado.',
  splitPanelLabel: (name: string) => `Trayecto de ${name}`,
  splitLimit: (shown: number, total: number) =>
    `Se ven ${String(shown)} de ${String(total)} mapas: oculta algún número con su ojo para ver los demás.`,
  coincidence: (a: string, b: string, meters: string, minutes: number) =>
    `Coincidencia: ${a} y ${b} a ${meters} (${String(minutes)} min)`,
  coincidenceHint: (meters: number, minutes: number) =>
    `Los dos marcadores están a menos de ${String(meters)} m y sus consultas se hicieron con menos de ${String(minutes)} minutos de diferencia.`,
  // El registro de «Coincidencias» junto a la línea de tiempo (03/12/2026).
  coincidenceLogTitle: 'Coincidencias',
  coincidenceLogLabel: 'Registro de coincidencias del trayecto',
  coincidenceLogCount: (reached: number, total: number) => `${String(reached)} de ${String(total)}`,
  coincidenceLogEmpty: 'Sin coincidencias',
  coincidenceLogHint: (meters: number, minutes: number) =>
    `Dos números a menos de ${String(meters)} m entre sus antenas y con menos de ${String(minutes)} min entre sus consultas. Tocar una lleva la reproducción a ese momento y el mapa a ese lugar; las que aún no ocurren se ven tenues.`,
  coincidenceLogJump: (a: string, b: string, when: string) =>
    `Ir a la coincidencia de ${a} y ${b} (${when})`,
  coincidenceLogGap: (minutes: number) => `${String(minutes)} min`,
  coincidenceLogCell: (cellId: string) => `Antena ${cellId}`,
} as const;

/**
 * «Generar reporte» de una carpeta o de una consulta (F7, ADR-0005). «Generando…»
 * es la frase del monitor para el mismo momento.
 */
export const REPORT_TEXTS = {
  generate: 'Generar reporte',
  generateHint:
    'El reporte en PDF (se descarga) o en HTML interactivo con mapa (se abre en otra pestaña)',
  caseTitle: 'Reporte de la carpeta',
  lookupTitle: 'Reporte de la consulta',
  caseIntro: (name: string) =>
    `Trae los números de «${name}» con las consultas agregadas al caso, cada una con su hora, compañía, coordenadas, antena e IMEI, la ficha del equipo, el trayecto con distancia y velocidad estimada, y las búsquedas automáticas.`,
  lookupIntro:
    'Trae la consulta con su hora, compañía, coordenadas, antena e IMEI, y la ficha del equipo.',
  pdf: 'PDF',
  pdfHint: 'Para imprimir o mandar: portada, resumen, tabla de consultas y mapa del trayecto.',
  html: 'HTML interactivo',
  htmlHint:
    'Un solo archivo que se abre en el navegador: mapa con calles, reproducción del trayecto, filtros y fichas.',
  generating: 'Generando…',
  done: 'Listo: revisa tus descargas.',
  audit: 'Cada reporte queda en la bitácora: quién, de qué y en qué formato.',
  confidential: 'Es confidencial: no lo reenvíes fuera del área.',
} as const;
