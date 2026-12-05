/**
 * «Enviar reporte a» (Benji, 02/12/2026): los correos a los que llega el
 * reporte PDF de cada corrida de una búsqueda automática.
 *
 * Cada correo queda como chip con su «×», con la misma forma que las horas
 * del formulario. Se agrega con Enter, coma, el botón «+ Agregar» o al salir
 * de la caja (así no se pierde uno escrito justo antes de «Programar»). Se
 * pueden pegar varios de golpe. Lo que no parece correo se queda en la caja
 * con su aviso; las reglas están en `ui/reportEmails.ts`. Mientras se quede
 * ahí, el formulario no deja programar (`onInvalidChange`): antes se
 * guardaba sin ese correo y sin avisar (QA, 04/12/2026).
 *
 * Lo usa `AutomaticForm`. No hace: no guarda (avisa con `onChange`).
 */
import { type KeyboardEvent, useId, useState } from 'react';

import { addReportEmails, MAX_REPORT_EMAILS } from '../../ui/reportEmails';
import { TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { Icon } from '../ui/Icon';

interface ReportEmailsFieldProps {
  value: readonly string[];
  onChange: (emails: string[]) => void;
  /** Los mensajes del servidor para este campo (422 `reportEmails`). */
  errors?: readonly string[];
  /**
   * Avisa si en la caja se quedó algo que no es correo (`true`) o si ya se
   * corrigió o se borró (`false`).
   */
  onInvalidChange?: (invalid: boolean) => void;
}

export function ReportEmailsField({
  value,
  onChange,
  errors = [],
  onInvalidChange,
}: ReportEmailsFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const full = value.length >= MAX_REPORT_EMAILS;

  const commit = () => {
    if (draft.trim() === '') return;
    const result = addReportEmails(value, draft);
    if (result.emails.length !== value.length) onChange(result.emails);
    // Lo que no es correo se queda para corregirlo; lo bueno ya se fue a chip.
    setDraft(result.invalid.join(', '));
    onInvalidChange?.(result.invalid.length > 0);
    if (result.invalid.length > 0) {
      setProblem(TEXTS.automaticReportInvalid(result.invalid[0] ?? ''));
    } else if (result.overLimit) {
      setProblem(TEXTS.automaticReportFull(MAX_REPORT_EMAILS));
    } else {
      setProblem(null);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Con la caja vacía, Enter sigue de largo: el formulario pasa a lo que
    // falta o programa (`AutomaticForm`).
    if (event.key === 'Enter' && draft.trim() === '') return;
    if (event.key === 'Enter' || event.key === ',') {
      // Enter no manda el formulario: agrega el correo.
      event.preventDefault();
      commit();
    } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div>
      <label htmlFor={`${id}-email`} className="automatica-etiqueta">
        {TEXTS.automaticReportTo}
      </label>
      <div className="automatica-fichas">
        {value.map((email) => (
          <span key={email} className="automatica-ficha">
            <span className="truncate">{email}</span>
            <button
              type="button"
              aria-label={TEXTS.automaticReportRemove(email)}
              onClick={() => {
                onChange(value.filter((item) => item !== email));
              }}
              // 44 px para el dedo, como el «×» de las horas (automaticas.css).
              className="automatica-ficha-quitar"
            >
              <Icon name="close" />
            </button>
          </span>
        ))}
        <input
          id={`${id}-email`}
          data-campo="report"
          // Texto y no «email»: así el navegador no frena «Programar» con su
          // propio globo por lo que quedó a medias en la caja.
          type="text"
          inputMode="email"
          autoComplete="off"
          value={draft}
          disabled={full}
          placeholder={TEXTS.automaticReportPlaceholder}
          // La explicación larga, al pasar el mouse (menos texto, 04/12/2026).
          title={TEXTS.automaticReportHint(MAX_REPORT_EMAILS)}
          onChange={(event) => {
            setDraft(event.target.value);
            setProblem(null);
            // Lo que se escribe se revisa al agregarlo o al salir de la caja.
            onInvalidChange?.(false);
          }}
          onKeyDown={onKeyDown}
          onBlur={commit}
          className="hud-input automatica-correo"
        />
        <HudButton
          size="sm"
          variant="ghost"
          disabled={full || draft.trim() === ''}
          onClick={commit}
        >
          {TEXTS.automaticReportAdd}
        </HudButton>
      </div>
      {problem && (
        <p role="alert" className="automatica-aviso">
          {problem}
        </p>
      )}
      {full && <p className="automatica-nota">{TEXTS.automaticReportFull(MAX_REPORT_EMAILS)}</p>}
      {errors.map((message) => (
        <p key={message} className="automatica-error">
          {message}
        </p>
      ))}
    </div>
  );
}
