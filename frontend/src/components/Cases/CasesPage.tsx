/**
 * Sección «Casos» (F7, especificación 9.8; ADR-0003): las carpetas de casos
 * de la persona y, al abrir una, sus números y su trayecto.
 *
 * - La lista es un panel con un renglón por carpeta (`CaseRow`; antes eran
 *   fichas grandes y Benji, 02/12/2026, las sentía amontonadas): nombre,
 *   estado, cuántos números, cuándo cambió y sus primeros números. Filtro:
 *   abiertas, cerradas o todas.
 * - «+ Nueva carpeta» abre `CaseFormModal`; al crearla, se abre.
 * - Solo las propias, también para el superusuario: las de los demás las ve
 *   en «Accesos → Búsquedas → Carpetas» (Benji, 08/12/2026: «ahí solo tengo
 *   que ver las mías»).
 *
 * Con una carpeta abierta, la página usa casi todo el ancho de la pantalla
 * (`caso-pagina` en `styles/casos.css`); la lista se queda más angosta.
 *
 * La carpeta abierta vive en `store/cases` para que «Agregar a caso» (en el
 * historial y la ficha) pueda llevar directo a ella. Tiene la forma de
 * «Automáticas» (encabezado y lista). No hace: no consulta números.
 */
import { type CSSProperties, useState } from 'react';

import { useMe } from '../../hooks/useAuth';
import { useCases } from '../../hooks/useCases';
import { useCasesStore } from '../../store/cases';
import { type CaseFilter, filterCases } from '../../ui/cases';
import { CASE_TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { HudPanel } from '../ui/HudPanel';
import { HudSegmented } from '../ui/HudSegmented';
import { SectionHeading } from '../ui/SectionHeading';
import { CaseFolder } from './CaseFolder';
import { CaseFormModal } from './CaseFormModal';
import { CaseRow } from './CaseRow';

// Las entradas escalonadas se cortan aquí, como en «Automáticas».
const MAX_STAGGER = 12;

const FILTERS: readonly { value: CaseFilter; label: string }[] = [
  { value: 'open', label: CASE_TEXTS.filterOpen },
  { value: 'closed', label: CASE_TEXTS.filterClosed },
  { value: 'all', label: CASE_TEXTS.filterAll },
];

export function CasesPage() {
  const list = useCases();
  const me = useMe();
  const openId = useCasesStore((s) => s.openId);
  const openCase = useCasesStore((s) => s.open);
  const [filter, setFilter] = useState<CaseFilter>('open');
  const [creating, setCreating] = useState(false);
  const own = (list.data ?? []).filter((item) => item.own);
  const items = filterCases(own, filter);
  const superuser = me.data?.role === 'superuser';

  return (
    // Con una carpeta abierta, la página lleva menos margen y llena el alto
    // de la ventana para que el reproductor se vea entero (casos.css,
    // «Todo a la vista»).
    <div
      className="caso-raiz h-full overflow-y-auto px-4 py-5 sm:px-8 sm:py-8"
      data-folder={openId !== null}
    >
      {/* Con una carpeta abierta, la página se estira a lo ancho: los números
          y el trayecto se reparten la pantalla (casos.css). */}
      <div className="caso-pagina" data-folder={openId !== null}>
        {openId !== null ? (
          <CaseFolder caseId={openId} />
        ) : (
          <>
            <SectionHeading
              kicker={CASE_TEXTS.section}
              title={CASE_TEXTS.title}
              description={
                <>
                  {CASE_TEXTS.description}
                  {superuser && ` ${CASE_TEXTS.othersInTeam}`}
                </>
              }
              actions={
                <HudButton
                  variant="solid"
                  size="sm"
                  onClick={() => {
                    setCreating(true);
                  }}
                >
                  {CASE_TEXTS.newCase}
                </HudButton>
              }
            />
            <div className="caso-filtro">
              <span className="hud-label mb-0">{CASE_TEXTS.filterLabel}</span>
              <HudSegmented
                label={CASE_TEXTS.filterLabel}
                options={FILTERS}
                value={filter}
                onChange={setFilter}
              />
            </div>
            {list.isPending && <p className="mt-4 text-sm text-slate-400">{CASE_TEXTS.loading}</p>}
            {list.error && (
              <p role="alert" className="mt-4 text-sm text-rose-300">
                {list.error.message}
              </p>
            )}
            {list.data && items.length === 0 && (
              <p className="mt-4 text-sm text-slate-400">
                {own.length === 0 ? CASE_TEXTS.empty : CASE_TEXTS.emptyFilter}
              </p>
            )}
            {items.length > 0 && (
              <HudPanel className="caso-lista">
                <ul>
                  {items.map((item, index) => (
                    <li
                      key={item.id}
                      className="hud-reveal"
                      style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
                    >
                      <CaseRow
                        item={item}
                        onOpen={() => {
                          openCase(item.id);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </HudPanel>
            )}
          </>
        )}
      </div>
      {creating && (
        <CaseFormModal
          initial={null}
          onClose={() => {
            setCreating(false);
          }}
          onSaved={(saved) => {
            setCreating(false);
            openCase(saved.id);
          }}
        />
      )}
    </div>
  );
}
