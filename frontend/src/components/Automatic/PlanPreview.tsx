/**
 * La vista previa del formulario de una búsqueda automática (ADR-0006), en
 * un renglón (Benji, 04/12/2026: «menos texto»): las próximas consultas, el
 * total y cuánto suma al tope diario, por ejemplo
 * «Próximas: jue 03/12 14:00, 14:30, 15:00… · 6 consultas en total · 9 de 12
 * consultas al día».
 *
 * La regla en palabras («Los jueves, cada 30 minutos de 14:00 a 16:30 (6
 * consultas), hasta el 31/12/2026.») queda en el `title` del renglón y para
 * el lector de pantalla. Así se ve el gasto antes de guardar, sin esperar a
 * la confirmación. Las cuentas son de `ui/automaticPlan.ts`, el espejo del
 * servidor.
 *
 * Lo usa `AutomaticForm`. No hace: no calcula (recibe todo hecho) ni guarda.
 */
import type { PreviewDay } from '../../ui/automaticPlan';
import { TEXTS } from '../../ui/texts';

// Cuántas consultas se nombran en el renglón: las de hoy y mañana a una hora
// caben; más ya no se lee de un vistazo.
const PREVIEW_RUNS = 3;

interface PlanPreviewProps {
  /** La regla en palabras, o `null` si todavía no está completa. */
  summary: string | null;
  days: readonly PreviewDay[];
  /** Consultas que faltan hasta el último día. */
  total: number;
  /** Corridas de la fecha con más, sumando todas las búsquedas prendidas. */
  dailyRuns: number;
  dailyLimit: number;
  /** Un aviso que no es de un campo («ya no queda ninguna»), o `null`. */
  warning: string | null;
}

/**
 * Las primeras consultas en texto corto: la fecha una vez y sus horas.
 *
 * Args:
 *   days: Los días de la vista previa, en orden.
 *   total: Cuántas consultas hay en total (para saber si siguen más).
 *
 * Returns:
 *   Por ejemplo «jue 03/12 14:00, 14:30, 15:00…».
 */
function nextRuns(days: readonly PreviewDay[], total: number): string {
  const parts: string[] = [];
  let shown = 0;
  for (const day of days) {
    const times = day.times.slice(0, PREVIEW_RUNS - shown);
    if (times.length === 0) break;
    parts.push(`${day.label} ${times.join(', ')}`);
    shown += times.length;
  }
  return `${parts.join(', ')}${total > shown ? '…' : ''}`;
}

export function PlanPreview({
  summary,
  days,
  total,
  dailyRuns,
  dailyLimit,
  warning,
}: PlanPreviewProps) {
  const overLimit = dailyRuns > dailyLimit;
  return (
    <section aria-label={TEXTS.automaticPreview} className="automatica-vista">
      {summary === null ? (
        <p className="automatica-vista-nota">{TEXTS.automaticPreviewIncomplete}</p>
      ) : (
        <p className="automatica-vista-renglon" title={summary}>
          <span className="sr-only">{summary} </span>
          {days.length > 0 && (
            <span>
              {TEXTS.automaticPreviewNext}: {nextRuns(days, total)}
            </span>
          )}
          <span className="automatica-vista-total">{TEXTS.automaticPreviewTotal(total)}</span>
        </p>
      )}
      {warning && <p className="text-xs text-amber-200">{warning}</p>}
      <p role="status" className={`text-xs ${overLimit ? 'text-rose-300' : 'text-slate-400'}`}>
        {TEXTS.automaticDaily(dailyRuns, dailyLimit)}
        {overLimit && ` ${TEXTS.automaticOverLimit}`}
      </p>
    </section>
  );
}
