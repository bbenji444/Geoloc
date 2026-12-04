/**
 * La tarjeta de resumen del formulario de una búsqueda automática, arriba de
 * «Programar búsqueda» (Benji, 04/12/2026: «algo que hasta un anciano podría
 * entender»; y luego: «el resumen corto»):
 * - una frase de qué se va a hacer: «Se consultará el 55 5000 7777 (Telcel)
 *   todos los días a las 11:50, del vie 4 al vie 11 de diciembre.»;
 * - una línea de cuánto cuesta: «8 consultas en total · primera: hoy 13:00 ·
 *   última: vie 11 dic 11:50»;
 * - lo que impide guardar, si algo falta («Falta el número: escribe sus 10
 *   dígitos.»), con el tono de aviso de la consola; el botón lo dice también
 *   y apunta aquí con `aria-describedby`;
 * - los avisos que no impiden guardar, los mismos que salen junto a su campo
 *   («Las 09:00 de hoy ya pasaron; la primera será mañana a las 09:00.»);
 * - cuántas consultas al día lleva programadas, sumando esta: «Llevas 9
 *   consultas al día programadas.». Sin el tope (Benji, 04/12/2026): lo
 *   revisa el servidor y, si se pasa, su mensaje sale al guardar.
 *
 * Lo que falta y los avisos van en una región viva (`aria-live`): el lector
 * de pantalla los dice al cambiar, sin repetir la frase entera a cada tecla.
 * Cada frase nueva entra con un destello corto (styles/automaticas.css; nada
 * con «reducir movimiento»): `key` hace que React la cambie entera.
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
  /** Cuántas consultas son, la primera y la última, o `null` si no queda ninguna. */
  count: string | null;
  /** Lo que falta para guardar, o `null` si ya se puede. */
  missing: string | null;
  /** Avisos que no impiden guardar. */
  notices?: readonly string[];
  /** Corridas de la fecha con más, sumando todas las búsquedas prendidas. */
  dailyRuns: number;
}

export function PlanSummary({
  id,
  missingId,
  plan,
  count,
  missing,
  notices = [],
  dailyRuns,
}: PlanSummaryProps) {
  let state = 'listo';
  if (missing !== null) state = 'falta';
  else if (notices.length > 0) state = 'aviso';
  return (
    <section aria-label={TEXTS.automaticSummary} className="automatica-resumen" data-estado={state}>
      <div id={id} className="automatica-resumen-frases">
        {plan === null && missing === null && (
          <p className="automatica-resumen-vacio">{TEXTS.automaticSummaryEmpty}</p>
        )}
        {plan !== null && (
          <p key={plan} className="automatica-resumen-plan">
            {plan}
          </p>
        )}
        {count !== null && (
          <p key={count} className="automatica-resumen-cuenta">
            {count}
          </p>
        )}
      </div>
      <div aria-live="polite" className="automatica-resumen-avisos">
        {missing !== null && (
          <p key={missing} id={missingId} className="automatica-resumen-falta">
            {missing}
          </p>
        )}
        {notices.map((notice) => (
          <p key={notice} className="automatica-resumen-aviso">
            {notice}
          </p>
        ))}
      </div>
      <p role="status" title={TEXTS.automaticDailyHint} className="automatica-al-dia">
        {TEXTS.automaticUsage(dailyRuns)}
      </p>
    </section>
  );
}
