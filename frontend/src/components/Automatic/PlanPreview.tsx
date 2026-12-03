/**
 * La vista previa del formulario de una búsqueda automática (ADR-0006): la
 * regla en palabras («Los jueves, cada 30 minutos de 14:00 a 16:30 (6
 * consultas), hasta el 31/12/2026.»), las próximas consultas por día («jue
 * 03/12  14:00 · 14:30 · …»), cuántas son en total y cuánto suma al tope
 * diario («9 de 12 consultas al día»).
 *
 * Así se ve el gasto antes de guardar, sin esperar a la confirmación. Las
 * cuentas son de `ui/automaticPlan.ts`, el espejo del servidor.
 *
 * Lo usa `AutomaticForm`. No hace: no calcula (recibe todo hecho) ni guarda.
 */
import type { PreviewDay } from '../../ui/automaticPlan';
import { TEXTS } from '../../ui/texts';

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
      <p className="hud-label">{TEXTS.automaticPreview}</p>
      {summary === null ? (
        <p className="automatica-vista-nota">{TEXTS.automaticPreviewIncomplete}</p>
      ) : (
        <>
          <p className="automatica-vista-regla">{summary}</p>
          {days.length > 0 && (
            <>
              <p className="automatica-vista-nota">{TEXTS.automaticPreviewNext}</p>
              <dl className="automatica-vista-dias">
                {days.map((day) => (
                  <div key={day.date} className="automatica-vista-dia">
                    <dt>{day.label}</dt>
                    <dd>
                      {day.times.join(' · ')}
                      {day.more > 0 && (
                        <span className="automatica-vista-mas">
                          {' '}
                          {TEXTS.automaticPreviewMore(day.more)}
                        </span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          <p className="automatica-vista-total">{TEXTS.automaticPreviewTotal(total)}</p>
        </>
      )}
      {warning && <p className="text-xs text-amber-200">{warning}</p>}
      <p role="status" className={`text-xs ${overLimit ? 'text-rose-300' : 'text-slate-400'}`}>
        {TEXTS.automaticDaily(dailyRuns, dailyLimit)}
        {overLimit && ` ${TEXTS.automaticOverLimit}`}
      </p>
    </section>
  );
}
