/**
 * Lógica pura de «Enviar reporte a» (Benji, 02/12/2026): los correos a los
 * que llega el reporte PDF de cada corrida de una búsqueda automática.
 *
 * La forma de un correo es la que acepta el monitor (`domain/deliveries.py`,
 * `_EMAIL`: algo@algo.algo, sin espacios), y el tope es el de la API
 * (`domain/report_emails.py`). Revisarlos aquí solo sirve para avisar antes de
 * guardar: quien decide es el servidor (422 con `campo=reportEmails`).
 *
 * Lo usa `components/Automatic/ReportEmailsField.tsx`. No hace: no llama a la
 * API ni dibuja nada.
 */

/** Correos por búsqueda (backend: `MAX_REPORT_EMAILS`). */
export const MAX_REPORT_EMAILS = 5;
/** Largo máximo de una dirección (RFC 5321; backend: `MAX_EMAIL_CHARS`). */
export const MAX_EMAIL_CHARS = 254;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// Se pueden pegar varios de golpe, separados por comas, punto y coma o espacios.
const SEPARATORS = /[\s,;]+/;

/** Si el texto tiene forma de correo (ya sin espacios y en minúsculas). */
export function isEmail(value: string): boolean {
  return value.length <= MAX_EMAIL_CHARS && EMAIL.test(value);
}

/** Lo que pasó al agregar lo que se escribió. */
export interface AddResult {
  /** La lista nueva (sin repetidos, en el orden en que se escribieron). */
  emails: string[];
  /** Lo que no parece correo: se queda en la caja para corregirlo. */
  invalid: string[];
  /** Si algo no cupo por el tope. */
  overLimit: boolean;
}

/**
 * Agrega a la lista lo que se escribió (uno o varios correos).
 *
 * @example addReportEmails(['a@b.mx'], 'C@d.mx, a@b.mx') // emails: ['a@b.mx', 'c@d.mx']
 */
export function addReportEmails(current: readonly string[], raw: string): AddResult {
  const emails = [...current];
  const invalid: string[] = [];
  let overLimit = false;
  for (const piece of raw.split(SEPARATORS)) {
    const email = piece.trim().toLowerCase();
    if (email === '' || emails.includes(email)) continue;
    if (!isEmail(email)) {
      invalid.push(piece.trim());
      continue;
    }
    if (emails.length >= MAX_REPORT_EMAILS) {
      overLimit = true;
      continue;
    }
    emails.push(email);
  }
  return { emails, invalid, overLimit };
}
