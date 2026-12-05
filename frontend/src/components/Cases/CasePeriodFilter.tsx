/**
 * El periodo de la carpeta, arriba del mapa (Benji, 04/12/2026): de qué días
 * se ven las consultas de cada número en el mapa, en la lista de números y en
 * el reporte.
 *
 * - Atajos «Hoy · 7 días · 30 días · Todo» y «Fechas» en un solo control
 *   (`HudSegmented`); de entrada, «Todo».
 * - «Fechas» abre «Del [fecha] al [fecha]» (`HudDatePicker`) con los días
 *   del atajo que estaba (con «Todo», vacíos) y lleva el cursor a «Del».
 *   «Borrar» deja ese lado sin límite. Los días son de la Ciudad de México y
 *   no pasan de hoy. Los campos solo se ven con «Fechas»: en la tableta el
 *   renglón cabe en una línea y el mapa se queda con ese alto.
 * - Enter: en el calendario de «Del», elige el día y pasa a «al»; en el de
 *   «al», lo elige y ahí se queda. Esc cierra el calendario sin cambiar nada
 *   (lo hace `HudDatePicker`).
 * - Si el servidor cortó el trayecto de algún número (más de
 *   `MAX_TRACK_POINTS` consultas en el periodo), un aviso discreto a la
 *   derecha: «Se muestran las 500 más recientes», con los números en el
 *   `title`. Donde no cabe en el renglón (la tableta), se ve corto,
 *   «Últimas 500», y el largo se queda para el lector de pantalla (lo
 *   decide el CSS por el ancho del reproductor).
 * - Qué hace el periodo, en el `title` del renglón.
 *
 * El periodo vive en el almacén (`store/cases.ts`), por carpeta y solo en la
 * memoria de la pestaña. Lo usa `TrajectoryPlayer`, en el renglón de arriba
 * de sus mandos (también en la «Vista en globo»). No hace: no pide los
 * trayectos (`useTracks`).
 */
import { type KeyboardEvent, useEffect, useId, useRef } from 'react';

import { MAX_TRACK_POINTS } from '../../services/cases';
import { useCasePeriod, useCasesStore } from '../../store/cases';
import { todayInMexico } from '../../ui/calendar';
import { type CasePeriod, customPeriod, periodRange } from '../../ui/casePeriod';
import { isPlainEnter } from '../../ui/enterKey';
import { CASE_TEXTS } from '../../ui/texts';
import { HudDatePicker } from '../ui/HudDatePicker';
import { HudSegmented } from '../ui/HudSegmented';

/** Los atajos y «Fechas» (a la medida), en el orden en que se ven. */
const CHOICES: readonly { value: CasePeriod['kind']; label: string }[] = [
  { value: 'today', label: CASE_TEXTS.periodToday },
  { value: 'week', label: CASE_TEXTS.periodWeek },
  { value: 'month', label: CASE_TEXTS.periodMonth },
  { value: 'all', label: CASE_TEXTS.periodAll },
  { value: 'custom', label: CASE_TEXTS.periodCustom },
];

interface CasePeriodFilterProps {
  caseId: number;
  /** Los números (nombre corto) cuyo trayecto cortó el servidor en este periodo. */
  truncated: readonly string[];
}

export function CasePeriodFilter({ caseId, truncated }: CasePeriodFilterProps) {
  const id = useId();
  const fromId = `${id}-del`;
  const toId = `${id}-al`;
  const period = useCasePeriod(caseId);
  const setPeriod = useCasesStore((state) => state.setPeriod);
  const today = todayInMexico();
  const { fromDate, toDate } = periodRange(period, today);
  const from = fromDate ?? undefined;
  const to = toDate ?? undefined;

  // Un solo temporizador para mover el cursor después de la tecla o del clic.
  const focusTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(focusTimer.current);
    },
    [],
  );
  const focusLater = (target: string, unless?: () => boolean) => {
    window.clearTimeout(focusTimer.current);
    focusTimer.current = window.setTimeout(() => {
      if (unless?.()) return;
      document.getElementById(target)?.focus();
    }, 0);
  };
  const fromOpen = () => document.getElementById(fromId)?.getAttribute('aria-expanded') === 'true';

  const choose = (kind: CasePeriod['kind']) => {
    if (kind !== 'custom') {
      setPeriod(caseId, { kind });
      return;
    }
    if (period.kind === 'custom') return;
    // Arranca con los días que se veían; los campos salen en este repintado.
    setPeriod(caseId, customPeriod(fromDate, toDate));
    focusLater(fromId);
  };

  // El calendario se dibuja en el `body` (portal), pero su tecla llega aquí
  // por el árbol de React. Enter en un día de «Del» ya lo eligió (el clic
  // llega después de la tecla): tras ese clic, el cursor pasa a «al». Si el
  // calendario sigue abierto, Enter fue en sus flechas de mes y no se mueve.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isPlainEnter({ ...event, isComposing: event.nativeEvent.isComposing })) return;
    if (event.currentTarget.contains(event.target as Node) || !fromOpen()) return;
    focusLater(toId, fromOpen);
  };

  return (
    <div
      className="trayecto-periodo"
      role="group"
      aria-label={CASE_TEXTS.periodLabel}
      title={CASE_TEXTS.periodHint}
      onKeyDown={onKeyDown}
    >
      {/* El grupo ya se llama «Periodo» para el lector de pantalla; en la
          tableta este rótulo se esconde para que quepa el aviso. */}
      <span className="trayecto-periodo-titulo" aria-hidden="true">
        {CASE_TEXTS.periodLabel}
      </span>
      <HudSegmented
        label={CASE_TEXTS.periodPresetsLabel}
        options={CHOICES}
        value={period.kind}
        onChange={choose}
      />
      {period.kind === 'custom' && (
        <span className="trayecto-periodo-fechas">
          <label htmlFor={fromId} className="trayecto-periodo-rotulo">
            {CASE_TEXTS.periodFrom}
          </label>
          <HudDatePicker
            id={fromId}
            label={CASE_TEXTS.periodFromLabel}
            value={from}
            max={to ?? today}
            rangeFrom={from}
            rangeTo={to}
            onChange={(value) => {
              setPeriod(caseId, customPeriod(value ?? null, toDate));
            }}
          />
          <label htmlFor={toId} className="trayecto-periodo-rotulo">
            {CASE_TEXTS.periodTo}
          </label>
          <HudDatePicker
            id={toId}
            label={CASE_TEXTS.periodToLabel}
            value={to}
            min={from}
            max={today}
            rangeFrom={from}
            rangeTo={to}
            onChange={(value) => {
              setPeriod(caseId, customPeriod(fromDate, value ?? null));
            }}
          />
        </span>
      )}
      {truncated.length > 0 && (
        <span
          className="trayecto-periodo-aviso"
          role="status"
          title={CASE_TEXTS.trackTruncatedHint(MAX_TRACK_POINTS, truncated.join(', '))}
        >
          <span className="trayecto-periodo-aviso-largo">
            {CASE_TEXTS.trackTruncated(MAX_TRACK_POINTS)}
          </span>
          <span className="trayecto-periodo-aviso-corto" aria-hidden="true">
            {CASE_TEXTS.trackTruncatedShort(MAX_TRACK_POINTS)}
          </span>
        </span>
      )}
    </div>
  );
}
