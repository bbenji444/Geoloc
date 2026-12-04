/**
 * Los mensajes debajo de un campo del formulario de una búsqueda automática:
 * los del servidor (422 `invalid_schedule`, en rojo), el problema que la
 * pantalla calcula antes de guardar y los avisos que no impiden guardar («Las
 * 09:00 de hoy ya pasaron…»), estos dos en el tono de aviso de la consola
 * (violeta, styles/automaticas.css), sin repetir el mismo texto.
 *
 * Los avisos no se anuncian aquí: los repite la tarjeta de resumen, que sí es
 * región viva (`PlanSummary`); así el lector de pantalla no los oye dos veces.
 *
 * Lo usan las piezas de `AutomaticForm`. No hace: no decide qué falla.
 */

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
          {notice}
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
