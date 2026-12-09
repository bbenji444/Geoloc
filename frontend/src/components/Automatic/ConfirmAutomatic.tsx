/**
 * La ventana que se confirma antes de guardar una búsqueda automática, con el
 * gasto a la vista (especificación 9.7): «Se consultará 55 5000 5088 a Telcel
 * 3 veces al día hasta el 07/12/2026: 21 consultas en total», y debajo la
 * regla en palabras (ADR-0006: «Los jueves, cada 30 minutos de 14:00 a
 * 16:30…»).
 *
 * Cada corrida es una consulta real; así nadie programa de más por un clic.
 * Tiene la forma de `Locate/ConfirmLookups` (la ventana del monitor y sus
 * botones): se cierra con «Cancelar», Esc, «×» o un clic en el fondo, y
 * «Confirmar» queda enfocado para confirmar con Enter; Enter también
 * confirma con el foco en otra parte de la ventana (`Modal` con `onEnter`),
 * una sola vez aunque se apriete de nuevo mientras guarda.
 *
 * Si el formulario tenía avisos de algo que funciona a medias («Los martes
 * no caen entre esas fechas…»), se repiten aquí con su triángulo amarillo
 * (Benji, 04/12/2026). Lo que no funciona ni llega aquí: «Programar» queda
 * apagado y la tarjeta dice por qué.
 *
 * Lo usa `AutomaticPage`. No hace: no guarda (lo hace quien la abre, en
 * `onConfirm`).
 */
import { useEffect, useRef } from 'react';

import type { AutomaticInput } from '../../services/automaticLookups';
import { sourceName } from '../../services/lookups';
import { everyPlan, everySpan } from '../../ui/automaticEvery';
import { runSpan } from '../../ui/automaticPlan';
import { countSentence, planSentence } from '../../ui/automaticSummary';
import { todayInMexico } from '../../ui/calendar';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { CreditCost } from '../Credits/CreditCost';
import { Modal } from '../Deliveries/Modal';
import { CarrierText } from '../ui/CarrierText';
import { HudButton } from '../ui/HudButton';
import { Icon } from '../ui/Icon';

interface ConfirmAutomaticProps {
  input: AutomaticInput;
  pending: boolean;
  /** Avisos que no impiden guardar, los mismos de la tarjeta de resumen. */
  notices?: readonly string[];
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmAutomatic({
  input,
  pending,
  notices = [],
  onConfirm,
  onCancel,
}: ConfirmAutomaticProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  // La misma frase de la tarjeta de resumen, en el orden fechas, días y
  // horas (Benji, 04/12/2026: «solo quise buscar hoy y me dice todos los
  // días… menos ambiguo»), y debajo cuántas son con la primera y la última.
  const today = todayInMexico();
  const phone = formatPhone(input.query);
  const company = sourceName(input.source);
  // Desde, hasta y cada cuánto (ADR-0009); las de antes, con su frase.
  const span = input.every ? everySpan(input.every) : runSpan(input);
  const text = input.every
    ? everyPlan(TEXTS.automaticSummaryWho(phone, company), input.every, span, today)
    : planSentence(phone, company, input, today);
  const summary = countSentence(span, today);
  // Una sola vez: un Enter repetido antes de que llegue `pending` no guarda
  // dos veces (si falla, el formulario vuelve y esta ventana se arma de nuevo).
  const sent = useRef(false);
  const confirm = () => {
    if (pending || sent.current) return;
    sent.current = true;
    onConfirm();
  };

  // La ventana enfoca su panel al abrirse (después de este efecto): en el
  // cuadro siguiente se pasa a «Confirmar».
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      confirmRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <Modal title={TEXTS.automaticConfirmTitle} onClose={onCancel} onEnter={confirm}>
      <p className="text-sm text-slate-200">
        {text && <CarrierText text={text} source={input.source} />}
      </p>
      {summary && <p className="text-xs text-slate-300">{summary}</p>}
      <CreditCost count={span.total} source={input.source} kind="automatic" />
      {notices.map((notice) => (
        <p key={notice} className="automatica-confirma-aviso">
          <Icon name="warning" className="automatica-aviso-icono" />
          <span>{notice}</span>
        </p>
      ))}
      {input.note.trim() && <p className="text-xs text-slate-400">{input.note.trim()}</p>}
      <p className="text-xs text-slate-400">{TEXTS.automaticConfirmHint}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <HudButton size="sm" variant="ghost" className="buscador-boton" onClick={onCancel}>
          {TEXTS.cancel}
        </HudButton>
        <button
          ref={confirmRef}
          type="button"
          disabled={pending}
          onClick={confirm}
          className="hud-btn hud-btn--sm hud-btn--solid buscador-boton"
        >
          {pending ? TEXTS.automaticSaving : TEXTS.confirm}
        </button>
      </div>
    </Modal>
  );
}
