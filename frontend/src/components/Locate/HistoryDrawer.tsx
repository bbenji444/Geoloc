/**
 * El historial en el panel izquierdo (Benji, 27/11/2026: «se tiene que ver
 * más bonito y tiene que estar en el panel izquierdo»).
 *
 * Está abierto de entrada, fijo a la izquierda y junto al panel de la
 * consulta, sin taparlo (Benji, 29/11/2026: «un historial ya abierto a la
 * izquierda de manera fija y que tú lo puedas ocultar»); la «×» lo oculta y
 * «Historial» del menú (`HistoryDockButton`) lo vuelve a abrir. Esc ya no lo
 * cierra: se usa para borrar el buscador.
 *
 * Arriba, el buscador por número (`HistorySearch`); debajo, una sola lista con
 * todas las consultas, de la más nueva a la más vieja (`AllLookups`; Benji,
 * 29/11/2026: sin «Esta sesión | Todas»). En pantallas medianas sale en lugar
 * del panel y se cierra al elegir una consulta (`onPick`), para ver su ficha.
 *
 * No hace: no guarda nada en el navegador (las consultas viven en el
 * servidor y la sesión en `store/session.ts`).
 */
import { useState } from 'react';

import { TEXTS } from '../../ui/texts';
import { GLASS, PANEL_TITLE } from '../Explore/ui';
import { Icon } from '../ui/Icon';
import { AllLookups } from './AllLookups';
import { HistorySearch } from './HistorySearch';

interface HistoryDrawerProps {
  onClose: () => void;
  /** Se llama al elegir una consulta (en pantallas medianas, para ver su ficha). */
  onPick?: () => void;
}

export function HistoryDrawer({ onClose, onPick }: HistoryDrawerProps) {
  const [filter, setFilter] = useState('');

  return (
    <section
      aria-label={TEXTS.historyNav}
      className={`${GLASS} panel-vidrio hoja-historial pointer-events-auto flex max-h-full flex-col p-4`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className={`${PANEL_TITLE} flex items-center gap-2`}>
          <Icon name="history" /> {TEXTS.historyNav}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={TEXTS.historyClose}
          title={TEXTS.historyClose}
          className="hud-btn hud-btn--sm grid size-7 place-items-center rounded-full p-0"
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="mt-3">
        <HistorySearch value={filter} onChange={setFilter} />
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col">
        <AllLookups search={filter} onPick={onPick} />
      </div>
    </section>
  );
}
