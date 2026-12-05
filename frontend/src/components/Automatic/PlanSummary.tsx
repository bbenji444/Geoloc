/**
 * La tarjeta de resumen del formulario de una búsqueda automática, arriba de
 * «Programar búsqueda» (Benji, 04/12/2026: «algo que hasta un anciano podría
 * entender»; y luego: «el resumen corto»):
 * - una frase de qué se va a hacer: «Se consultará el 55 5000 7777 (Telcel)
 *   todos los días a las 11:50, del vie 4 al vie 11 de diciembre.»;
 * - una línea de cuánto cuesta: «8 consultas en total · primera: hoy 13:00 ·
 *   última: vie 11 dic 11:50»; la cifra corre hasta su valor (`CountUp`);
 * - lo que impide guardar, si algo falta. Un dato por llenar («Falta el
 *   número: escribe sus 10 dígitos.») va en la misma tarjeta neutra, con un
 *   ícono de información cian y la clave («Falta el número») en cian; un
 *   problema por corregir (fechas al revés, ninguna consulta por delante) va
 *   en el rojo de los errores de la consola (Benji, 04/12/2026: nada de
 *   violeta, «muy de IA»). El botón lo dice también y apunta aquí con
 *   `aria-describedby`;
 * - los avisos que no impiden guardar, los mismos que salen junto a su campo
 *   («Las 09:00 de hoy ya pasaron; la primera será mañana a las 09:00.»),
 *   con una raya cian;
 * - cuántas consultas al día lleva programadas, sumando esta: «Llevas 9
 *   consultas al día programadas.». Sin el tope (Benji, 04/12/2026): lo
 *   revisa el servidor y, si se pasa, su mensaje sale al guardar.
 *
 * Lo que falta y los avisos van en una región viva (`aria-live`): el lector
 * de pantalla los dice al cambiar, sin repetir la frase entera a cada tecla.
 * Cada frase nueva entra con un fundido corto (styles/automaticas.css): `key`
 * hace que React la cambie entera.
 *
 * Las frases las arma `ui/automaticSummary.ts`. Lo usa `AutomaticForm`. No
 * hace: no calcula (recibe todo hecho) ni guarda.
 */
import { splitMissing } from '../../ui/automaticSummary';
import { TEXTS } from '../../ui/texts';
import type { LookupSource } from '../../services/lookups';
import { CarrierText } from '../ui/CarrierText';
import { CountUp } from '../ui/CountUp';
import { Icon } from '../ui/Icon';

/** El ícono de información (una «i» en un círculo) de lo que falta por llenar. */
function InfoMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="automatica-resumen-icono"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.01" />
    </svg>
  );
}

/** La cuenta del resumen: su total y cómo se dice con cualquier cifra. */
export interface SummaryCount {
  total: number;
  /** La frase con la cifra que va corriendo («8 consultas en total · …»). */
  text: (shown: number) => string;
}

interface PlanSummaryProps {
  /** `id` del bloque de las frases (para el `aria-describedby` del botón). */
  id: string;
  /** `id` de la frase de lo que falta (la entera, la que oye el lector de pantalla). */
  missingId: string;
  /** Qué se va a consultar y cuándo, o `null` si la regla aún no tiene horas. */
  plan: string | null;
  /** La compañía: su nombre en `plan` se pinta con su logo. */
  source: LookupSource;
  /** Cuántas consultas son, la primera y la última, o `null` si no queda ninguna. */
  count: SummaryCount | null;
  /** Lo que falta para guardar, o `null` si ya se puede. */
  missing: string | null;
  /** Si lo que falta es algo por corregir (en rojo) y no un dato por llenar. */
  blocking?: boolean;
  /** Avisos que no impiden guardar. */
  notices?: readonly string[];
  /** Corridas de la fecha con más, sumando todas las búsquedas prendidas. */
  dailyRuns: number;
}

export function PlanSummary({
  id,
  missingId,
  plan,
  source,
  count,
  missing,
  blocking = false,
  notices = [],
  dailyRuns,
}: PlanSummaryProps) {
  let state = 'listo';
  if (missing !== null) state = blocking ? 'error' : 'falta';
  else if (notices.length > 0) state = 'aviso';
  // Solo un dato por llenar lleva su clave resaltada («Falta el número»); lo
  // que hay que corregir se dice de corrido, con el ícono en rojo.
  const [key, rest] = missing === null || blocking ? [missing ?? '', ''] : splitMissing(missing);
  return (
    <section aria-label={TEXTS.automaticSummary} className="automatica-resumen" data-estado={state}>
      <div id={id} className="automatica-resumen-frases">
        {plan === null && missing === null && (
          <p className="automatica-resumen-vacio">{TEXTS.automaticSummaryEmpty}</p>
        )}
        {plan !== null && (
          <p key={plan} className="automatica-resumen-plan">
            <CarrierText text={plan} source={source} />
          </p>
        )}
        {count !== null && (
          <p className="automatica-resumen-cuenta">
            <CountUp value={count.total} format={count.text} />
          </p>
        )}
      </div>
      <div aria-live="polite" className="automatica-resumen-avisos">
        {missing !== null && (
          <p
            key={missing}
            className="automatica-resumen-falta"
            data-bloquea={blocking || undefined}
          >
            {blocking ? <Icon name="warning" className="automatica-resumen-icono" /> : <InfoMark />}
            {rest === '' ? (
              <span id={missingId}>{missing}</span>
            ) : (
              <>
                {/* La frase entera para el lector de pantalla (de corrido) y,
                    a la vista, la clave resaltada y el resto en la tinta normal. */}
                <span id={missingId} className="sr-only">
                  {missing}
                </span>
                <span aria-hidden="true">
                  <strong className="automatica-resumen-clave">{key}</strong>
                  {rest}
                </span>
              </>
            )}
          </p>
        )}
        {notices.map((notice) => (
          <p key={notice} className="automatica-resumen-aviso">
            <Icon name="warning" className="automatica-aviso-icono" />
            <span>{notice}</span>
          </p>
        ))}
      </div>
      <p role="status" title={TEXTS.automaticDailyHint} className="automatica-al-dia">
        <CountUp value={dailyRuns} format={(shown) => TEXTS.automaticUsage(Math.round(shown))} />
      </p>
    </section>
  );
}
