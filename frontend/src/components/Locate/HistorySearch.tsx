/**
 * El buscador por número del historial (Benji, 29/11/2026: «un recuadro de
 * búsqueda para que el usuario pueda escribir el número y vayan apareciendo
 * solamente los números… con la similitud que uno escribe»).
 *
 * Siempre visible, arriba de «Esta sesión | Todas»: el mismo texto filtra las
 * dos pestañas. Solo cuentan los dígitos (`searchDigits`). Lo usan el
 * historial de la computadora (`HistoryDrawer`) y el del celular
 * (`SessionHistory`); `touch` lo hace de 44 px para el dedo.
 *
 * No hace: no filtra (cada pestaña filtra lo suyo) ni guarda lo escrito.
 */
import { TEXTS } from '../../ui/texts';
import { Icon } from '../ui/Icon';

interface HistorySearchProps {
  value: string;
  onChange: (value: string) => void;
  touch?: boolean;
}

export function HistorySearch({ value, onChange, touch = false }: HistorySearchProps) {
  return (
    <label
      className={`buscador-campo flex items-center gap-2 px-2.5 ${touch ? 'min-h-11 py-2' : 'py-1.5'}`}
    >
      <Icon name="search" className="text-slate-500" />
      <input
        type="search"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          // Esc borra lo escrito sin cerrar el historial.
          if (event.key === 'Escape' && value !== '') {
            event.stopPropagation();
            onChange('');
          }
        }}
        aria-label={TEXTS.historyFilter}
        placeholder={TEXTS.historySearchPlaceholder}
        className="min-w-0 flex-1 bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
      />
    </label>
  );
}
