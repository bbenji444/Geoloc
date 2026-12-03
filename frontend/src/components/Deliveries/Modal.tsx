/**
 * Ventana al centro de la pantalla para la sección «Envíos» (mismo estilo que
 * el filtro del expediente). Se cierra con Esc (si ningún control de adentro
 * la usó antes), con «×» o con un clic en el fondo oscuro.
 *
 * No hace: no decide su contenido.
 */
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

import { GLASS } from '../Explore/ui';
import { Icon } from '../ui/Icon';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({ title, onClose, children }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Quien abre la ventana suele pasar un `onClose` nuevo en cada dibujo (al
  // refrescar la lista de fondo, por ejemplo). Se guarda el último para que
  // eso no vuelva a correr el efecto que mueve el foco.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Solo al abrir: el foco entra a la ventana, salvo que un campo de adentro
  // ya lo haya tomado con `autoFocus` (la de «Nueva carpeta» se abre para
  // escribir el nombre).
  useEffect(() => {
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus();
  }, []);

  // Esc cierra, salvo que un control de adentro ya la usó para cerrarse él
  // (un selector de hora, un calendario o una lista abiertos marcan la tecla
  // con `preventDefault`): si no, se perdía todo el formulario.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return createPortal(
    <div
      className="mando-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${GLASS} mando-modal w-[30rem] max-w-full space-y-4 bg-[#06121a]/[0.98] p-5 outline-none`}
      >
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="mando-kicker">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="hud-icon-btn size-7 text-sm"
          >
            <Icon name="close" className="text-lg" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
