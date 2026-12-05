/**
 * Los mensajes debajo de un campo del formulario de una búsqueda automática:
 * los del servidor (422 `invalid_schedule`) y el problema que la pantalla
 * calcula antes de guardar, los dos en el rojo de los errores de la consola,
 * y los avisos que no impiden guardar («Las 09:00 de hoy ya pasaron…»), en
 * la tinta normal con una raya cian y un triángulo amarillo
 * (styles/automaticas.css; Benji, 04/12/2026: nada de violeta; lo que
 * funciona a medias lleva el triángulo), sin repetir el mismo texto.
 *
 * Los avisos no se anuncian aquí: los repite la tarjeta de resumen, que sí es
 * región viva (`PlanSummary`); así el lector de pantalla no los oye dos veces.
 *
 * Lo usan las piezas de `AutomaticForm`. No hace: no decide qué falla.
 */
import { Icon } from '../ui/Icon';

interface FieldMessagesProps {
  /** Lo que dijo el servidor de este campo. */
  messages?: readonly string[];
  /** Lo que impide guardar según la pantalla, o `null`. */
  warning?: string | null;
  /** Avisos que no impiden guardar. */
  notices?: readonly string[];
}

export function FieldMessages({ messages = [], warning = null, notices = [] }: FieldMessagesProps) {
  return (
    <>
      {warning && !messages.includes(warning) && (
        <p className="automatica-aviso" data-bloquea="true">
          {warning}
        </p>
      )}
      {notices.map((notice) => (
        <p key={notice} className="automatica-aviso">
          <Icon name="warning" className="automatica-aviso-icono" />
          <span>{notice}</span>
        </p>
      ))}
      {messages.map((message) => (
        <p key={message} className="automatica-error">
          {message}
        </p>
      ))}
    </>
  );
}
