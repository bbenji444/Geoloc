/**
 * La tarjeta de resumen del formulario de una búsqueda automática, arriba de
 * «Programar búsqueda» (Benji, 04/12/2026: «algo que hasta un anciano podría
 * entender»). Reemplaza a la vista previa de un renglón («Próximas: … · 8
 * consultas en total · Tope: …») y al aviso rojo bajo los botones:
 * - en una o dos frases, qué se va a hacer y cuánto cuesta: «Se consultará el
 *   55 5000 7777 (Telcel) todos los días a las 11:50, del vie 4 al vie 11 de
 *   diciembre. Son 8 consultas; la primera, hoy a las 13:00.»;
 * - si falta algo, qué exactamente («Falta el número: escribe sus 10
 *   dígitos.»), en ámbar; el botón lo dice también y apunta aquí con
 *   `aria-describedby`;
 * - cuántas consultas al día lleva programadas, sumando esta: «Llevas 9
 *   consultas al día programadas.». Sin el tope (Benji, 04/12/2026): lo
 *   revisa el servidor y, si se pasa, su mensaje sale al guardar.
 *
 * Las frases las arma `ui/automaticSummary.ts`. Lo usa `AutomaticForm`. No
 * hace: no calcula (recibe todo hecho) ni guarda.
 */
import { TEXTS } from '../../ui/texts';

interface PlanSummaryProps {
  /** `id` del bloque de las frases (para el `aria-describedby` del botón). */
  id: string;
  /** `id` de la frase de lo que falta. */
  missingId: string;
  /** Qué se va a consultar y cuándo, o `null` si la regla aún no tiene horas. */
  plan: string | null;
  /** Cuántas consultas son y la primera, o `null` si no queda ninguna. */
  count: string | null;
  /** Lo que falta para guardar, o `null` si ya se puede. */
  missing: string | null;
  /** Corridas de la fecha con más, sumando todas las búsquedas prendidas. */
  dailyRuns: number;
}

export function PlanSummary({ id, missingId, plan, count, missing, dailyRuns }: PlanSummaryProps) {
  return (
    <section
      aria-label={TEXTS.automaticSummary}
      className="automatica-resumen"
      data-falta={missing === null ? undefined : 'true'}
    >
      <div id={id} className="automatica-resumen-frases">
        {plan === null && missing === null && (
          <p className="automatica-resumen-vacio">{TEXTS.automaticSummaryEmpty}</p>
        )}
        {plan !== null && <p className="automatica-resumen-plan">{plan}</p>}
        {count !== null && <p className="automatica-resumen-cuenta">{count}</p>}
      </div>
      {missing !== null && (
        <p id={missingId} className="automatica-resumen-falta">
          {missing}
        </p>
      )}
      <p role="status" title={TEXTS.automaticDailyHint} className="automatica-al-dia">
        {TEXTS.automaticUsage(dailyRuns)}
      </p>
    </section>
  );
}
