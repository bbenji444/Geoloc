/**
 * Sección «Casos» (F7, especificación 9.8; ADR-0003): las carpetas de casos
 * de la persona y, al abrir una, sus números y su trayecto.
 *
 * - La lista es un panel con un renglón por carpeta (`CaseRow`; antes eran
 *   fichas grandes y Benji, 02/12/2026, las sentía amontonadas): nombre,
 *   estado, cuántos números, cuándo cambió y sus primeros números. Filtro:
 *   abiertas, cerradas o todas.
 * - «+ Nueva carpeta» abre `CaseFormModal`; al crearla, se abre.
 * - El superusuario ve todas (las ajenas, solo para leer).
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
import type { CaseSummary } from '../../services/cases';
import { useCasesStore } from '../../store/cases';
import { type CaseFilter, filterCases } from '../../ui/cases';
import { formatWhen } from '../../ui/history';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { HudPanel } from '../ui/HudPanel';
import { HudSegmented } from '../ui/HudSegmented';
import { SectionHeading } from '../ui/SectionHeading';
import { CaseFolder } from './CaseFolder';
import { CaseFormModal } from './CaseFormModal';
import { CaseIcon } from './CaseIcon';

// Las entradas escalonadas se cortan aquí, como en «Automáticas».
const MAX_STAGGER = 12;
// En el renglón de la lista se asoman los primeros números; el resto, contados.
const PREVIEW_NUMBERS = 3;

const FILTERS: readonly { value: CaseFilter; label: string }[] = [
  { value: 'open', label: CASE_TEXTS.filterOpen },
  { value: 'closed', label: CASE_TEXTS.filterClosed },
  { value: 'all', label: CASE_TEXTS.filterAll },
];

/**
 * Una carpeta en la lista: un renglón (no una ficha grande; Benji,
 * 02/12/2026: «muy amontonado, son fichas muy grandes»). El nombre y, debajo,
 * su estado, cuántos números y cuándo cambió; en pantalla ancha, también sus
 * primeros números.
 */
function CaseRow({ item, onOpen }: { item: CaseSummary; onOpen: () => void }) {
  const open = item.status === 'open';
  const extra = item.numbers.length - PREVIEW_NUMBERS;
  return (
    <button type="button" className="caso-fila" data-status={item.status} onClick={onOpen}>
      <CaseIcon name={open ? 'folder_open' : 'folder'} className="caso-fila-icono" />
      <span className="caso-fila-principal">
        <span className="caso-fila-nombre">{item.name}</span>
        <span className="caso-fila-meta">
          <span className="caso-estado" data-status={item.status}>
            {open ? CASE_TEXTS.open : CASE_TEXTS.closed}
          </span>
          <span>{CASE_TEXTS.numbersCount(item.numbers.length)}</span>
          <span>{CASE_TEXTS.updated(formatWhen(item.updatedAt))}</span>
          {!item.own && (
            <span className="caso-fila-dueno">
              {item.ownerName ? CASE_TEXTS.createdBy(item.ownerName) : CASE_TEXTS.readOnly}
            </span>
          )}
        </span>
      </span>
      <span className="caso-fila-numeros">
        {item.numbers.slice(0, PREVIEW_NUMBERS).map((number) => (
          <span key={number}>{formatPhone(number)}</span>
        ))}
        {extra > 0 && <span className="caso-fila-mas">+{extra}</span>}
      </span>
      <CaseIcon name="chevron_right" className="caso-fila-flecha" />
    </button>
  );
}

export function CasesPage() {
  const list = useCases();
  const me = useMe();
  const openId = useCasesStore((s) => s.openId);
  const openCase = useCasesStore((s) => s.open);
  const [filter, setFilter] = useState<CaseFilter>('open');
  const [creating, setCreating] = useState(false);
  const items = filterCases(list.data ?? [], filter);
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
                  {superuser && ` ${CASE_TEXTS.readOnlyAll}`}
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
                {list.data.length === 0 ? CASE_TEXTS.empty : CASE_TEXTS.emptyFilter}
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
