/**
 * «Accesos → Búsquedas → Carpetas»: las carpetas de casos de las demás
 * personas, agrupadas por persona (Benji, 08/12/2026).
 *
 * Cada persona va en su panel con cuántas carpetas tiene y un renglón por
 * carpeta (el mismo `CaseRow` de «Casos»). Filtro: abiertas, cerradas o
 * todas. Al tocar una se abre en «Casos», solo para leer, y su botón de
 * volver regresa aquí (`returnTo` en `store/cases`).
 *
 * Usa la misma lista de `GET /cases` que «Casos» (al superusuario el
 * servidor ya le manda las de todos); aquí se quedan solo las ajenas. No
 * hace: no cambia ninguna carpeta.
 */
import { type CSSProperties, useState } from 'react';

import { useCases } from '../../hooks/useCases';
import { ACCESS_HASH } from '../../store/access';
import { CASES_HASH, useCasesStore } from '../../store/cases';
import { type CaseFilter, filterCases, groupByOwner } from '../../ui/cases';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { CaseRow } from '../Cases/CaseRow';
import { HudPanel } from '../ui/HudPanel';
import { HudSegmented } from '../ui/HudSegmented';

// Las entradas escalonadas se cortan aquí, como en «Casos».
const MAX_STAGGER = 12;

const FILTERS: readonly { value: CaseFilter; label: string }[] = [
  { value: 'open', label: CASE_TEXTS.filterOpen },
  { value: 'closed', label: CASE_TEXTS.filterClosed },
  { value: 'all', label: CASE_TEXTS.filterAll },
];

/** Abre la carpeta ajena en «Casos»; al volver se regresa aquí. */
function openFromTeam(id: number): void {
  useCasesStore.getState().open(id, null, ACCESS_HASH);
  window.location.hash = CASES_HASH;
}

export function TeamCases() {
  const list = useCases();
  const [filter, setFilter] = useState<CaseFilter>('open');
  const others = (list.data ?? []).filter((item) => !item.own);
  const groups = groupByOwner(filterCases(others, filter), TEXTS.teamCasesUnknown);

  return (
    <section aria-label={TEXTS.teamCasesTitle} className="mt-4">
      <HudPanel className="px-5 py-4">
        <p className="font-medium text-slate-50">{TEXTS.teamCasesTitle}</p>
        <p className="mt-0.5 text-xs text-slate-400">{TEXTS.teamCasesIntro}</p>
        <div className="caso-filtro">
          <span className="hud-label mb-0">{CASE_TEXTS.filterLabel}</span>
          <HudSegmented
            label={CASE_TEXTS.filterLabel}
            options={FILTERS}
            value={filter}
            onChange={setFilter}
          />
        </div>
      </HudPanel>

      {list.isPending && <p className="mt-4 text-sm text-slate-400">{CASE_TEXTS.loading}</p>}
      {list.error && (
        <p role="alert" className="mt-4 text-sm text-rose-300">
          {list.error.message}
        </p>
      )}
      {list.data && groups.length === 0 && (
        <p className="mt-4 text-sm text-slate-400">
          {others.length === 0 ? TEXTS.teamCasesEmpty : TEXTS.teamCasesEmptyFilter}
        </p>
      )}
      {groups.map((group, index) => (
        <HudPanel
          key={group.key}
          className="hud-reveal caso-lista mt-3"
          style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
        >
          <h3 className="flex items-baseline gap-2 px-5 pt-3 pb-2 text-sm font-medium text-slate-50">
            {group.name}
            <span className="text-xs font-normal text-slate-400">
              {TEXTS.teamCasesCount(group.items.length)}
            </span>
          </h3>
          <ul aria-label={group.name}>
            {group.items.map((item) => (
              <li key={item.id}>
                <CaseRow
                  item={item}
                  showOwner={false}
                  onOpen={() => {
                    openFromTeam(item.id);
                  }}
                />
              </li>
            ))}
          </ul>
        </HudPanel>
      ))}
    </section>
  );
}
