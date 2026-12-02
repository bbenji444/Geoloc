/**
 * El historial en el celular (historia H4), en la hoja de abajo: el buscador
 * por número (`HistorySearch`) y una sola lista con todas las consultas, de la
 * más nueva a la más vieja (`AllLookups`; Benji, 29/11/2026: sin «Esta sesión
 * | Todas»), con renglones de 44 px o más para el dedo.
 *
 * Al tocar una consulta con datos, la ficha la muestra y, si tiene
 * coordenadas, el globo vuela a ella; la hoja se acomoda (`onFocus`), igual
 * que con «Ver todos en el mapa».
 *
 * En la computadora el historial va en el panel izquierdo (`HistoryDrawer`).
 *
 * No hace: no guarda nada en el navegador (las consultas viven en el
 * servidor y la sesión en `store/session.ts`).
 */
import { useState } from 'react';

import { TEXTS } from '../../ui/texts';
import { AllLookups } from './AllLookups';
import { HistorySearch } from './HistorySearch';

interface SessionHistoryProps {
  /** Se llama al elegir un resultado o al ver todos (la hoja se acomoda). */
  onFocus?: () => void;
}

export function SessionHistory({ onFocus }: SessionHistoryProps) {
  const [search, setSearch] = useState('');

  return (
    <section aria-label={TEXTS.historyNav} className="mt-4 border-t border-sky-300/15 pt-3">
      <HistorySearch value={search} onChange={setSearch} touch />
      <div className="mt-3">
        <AllLookups search={search} touch onPick={onFocus} onShowAll={onFocus} />
      </div>
    </section>
  );
}
