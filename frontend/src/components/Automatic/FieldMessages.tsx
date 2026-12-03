/**
 * Los mensajes debajo de un campo del formulario de una búsqueda automática:
 * los del servidor (422 `invalid_schedule`, en rojo) y el aviso que la
 * pantalla calcula antes de guardar (en ámbar), sin repetir el mismo texto.
 *
 * Lo usan las piezas de `AutomaticForm`. No hace: no decide qué falla.
 */

interface FieldMessagesProps {
  /** Lo que dijo el servidor de este campo. */
  messages?: readonly string[];
  /** Lo que ve la pantalla antes de guardar, o `null`. */
  warning?: string | null;
}

export function FieldMessages({ messages = [], warning = null }: FieldMessagesProps) {
  return (
    <>
      {warning && !messages.includes(warning) && (
        <p className="mt-1 text-xs text-amber-200">{warning}</p>
      )}
      {messages.map((message) => (
        <p key={message} className="mt-1 text-xs text-rose-300">
          {message}
        </p>
      ))}
    </>
  );
}
