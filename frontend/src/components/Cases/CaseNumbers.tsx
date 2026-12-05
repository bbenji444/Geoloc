/**
 * Los números de una carpeta (F7): cada uno con su etiqueta, cuántas
 * geolocalizaciones tiene en el periodo elegido, su seguimiento y sus
 * acciones; y el formulario para agregar otro.
 *
 * Rediseño compacto (Benji, 02/12/2026: «muy amontonado, son fichas muy
 * grandes»): un panel con un renglón por número. El renglón entero lo pone en
 * el trayecto: pasa a ser el principal, el que sigue la cámara (lleva una
 * barra a la izquierda y, con varios números, la mira y «Principal»). Junto
 * a sus datos, el
 * logo de la compañía que respondió por él en el caso (`carriersOf`, de los
 * puntos de su trayecto; si hubo de las dos, los dos logos; sin consultas,
 * ninguno).
 *
 * **Qué se ve en el mapa** (Benji, 04/12/2026: «dejemos únicamente los
 * números de la izquierda para estas funcionalidades de seleccionar qué
 * activamos y qué no… pon la parte del ojito y del color»): con varios
 * números, cada renglón lleva a su izquierda el ojo (lo muestra u oculta en
 * el mapa; el último a la vista no se apaga) y, debajo, el cuadrito de su
 * color, que abre la paleta (`LaneColorPicker`). Antes eran chips encima
 * del mapa; se quitaron para darle ese alto. Cuáles se ven lo comparte con
 * el reproductor (`useShownLanes`).
 *
 * Las acciones son siempre las mismas tres, cuadradas, con su nombre en el
 * `title` y el `aria-label` (Benji, 03/12/2026: un número tenía dos relojes
 * y el otro solo uno, y no se entendía por qué):
 *
 * - Seguimiento (calendario, `calendar_today`, el mismo ícono de
 *   «Automáticas» en el riel: seguir es crear una búsqueda automática): sin
 *   seguimiento o en pausa, abre la misma ventana «Nueva búsqueda
 *   automática» de «Automáticas» (`FollowModal`), con el número, su compañía
 *   y la nota del caso. Con uno activo se queda, encendido en verde y
 *   desactivado (`aria-disabled`). Debajo de los datos va el estado del
 *   seguimiento, con pausar o reanudar y eliminar (`FollowStatus`).
 * - Editar (lápiz, `edit`): cambia la etiqueta del número (`RenameNumberModal`).
 * - Quitar (`close`): pide confirmación en el mismo lugar
 *   (`ConfirmDelete`); su búsqueda automática, si tiene, se queda en
 *   «Automáticas».
 *
 * «Agregar número» (se despliega con su botón; abierto si la carpeta no
 * tiene números) es solo el número, con el desplegable del historial propio
 * mientras se escribe (`HistoryNumberField`), y su etiqueta opcional.
 * Benji, 04/12/2026: ya no se eligen consultas para ligar al caso («Consultas
 * del historial» se quitó); la carpeta muestra todas las geolocalizaciones
 * de cada número, filtradas por el periodo de arriba del mapa.
 *
 * **Geolocalizaciones en el periodo** (Benji, 04/12/2026): cada renglón dice
 * cuántas consultas con coordenadas tiene el número en el periodo elegido
 * (las de su trayecto en esos días; con «+» si el periodo trae más de las
 * que se cargaron) y la última de todo su historial. Con «Todo», la cuenta
 * del servidor (`geos`).
 *
 * Cada renglón: a la izquierda el ojo y el color; en medio, arriba el número
 * (nunca se parte) y su etiqueta (recortada si no cabe), abajo sus datos; a
 * la derecha las acciones (dos por dos si la columna es angosta). Con dedo,
 * los botones miden 44 px.
 *
 * En una carpeta ajena (superusuario) o cerrada solo se ve y se reproduce.
 *
 * Lo usa `CaseFolder`. No hace: no reproduce el trayecto.
 */
import { type CSSProperties, useId, useState } from 'react';

import { useAutomaticLookups } from '../../hooks/useAutomaticLookups';
import { useShownLanes } from '../../hooks/useShownLanes';
import {
  useAddCaseNumber,
  useFollowControls,
  useRemoveCaseNumber,
  useRenameCaseNumber,
  useTracks,
} from '../../hooks/useCases';
import { type LookupSource, sourceName } from '../../services/lookups';
import {
  type CaseDetail,
  caseFieldErrors,
  type CaseFollow,
  type CaseNumber,
  type Track,
  type TrackPeriod,
} from '../../services/cases';
import { useCasePeriod, useCasesStore } from '../../store/cases';
import { isAllTime, isTrackFor, periodRange } from '../../ui/casePeriod';
import { carriersOf, followGap } from '../../ui/cases';
import { formatWhen } from '../../ui/history';
import { maskPhone } from '../../ui/notify';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { laneColor, laneColorKey, laneShortName } from '../../ui/trajectoryLanes';
import { ConfirmDelete } from '../ConfirmDelete';
import { Modal } from '../Deliveries/Modal';
import { CarrierLogo } from '../ui/CarrierLogo';
import { HudButton } from '../ui/HudButton';
import { HudPanel } from '../ui/HudPanel';
import { CaseIcon } from './CaseIcon';
import { HistoryNumberField } from './HistoryNumberField';
import { LaneColorPicker } from './LaneColorPicker';

// Las entradas escalonadas se cortan aquí, como en «Automáticas».
const MAX_STAGGER = 12;
// El mismo tope que el servidor (`backend/app/domain/cases.py`).
const MAX_LABEL_CHARS = 80;
// Sin consultas en el caso (o con las dos compañías), «Seguir» llega con
// Telcel, como una nueva de «Automáticas».
const DEFAULT_SOURCE: LookupSource = 'fuente_a';

/** Cuántas geolocalizaciones tiene un número en el periodo (lo que dice su renglón). */
interface RowGeos {
  count: number;
  /** El periodo trae más de las que se cargaron (la cuenta es «al menos»). */
  more: boolean;
  /** Es de un periodo con fechas (no «Todo»). */
  inPeriod: boolean;
}

/**
 * Las geolocalizaciones de un número en el periodo: con «Todo», la cuenta del
 * servidor; con fechas, las de su trayecto en esos días. `null` mientras
 * llega el trayecto del periodo elegido (el de antes no cuenta).
 */
function geosOf(
  entry: CaseNumber,
  track: Track | undefined,
  period: TrackPeriod,
  all: boolean,
): RowGeos | null {
  if (all) return { count: entry.geos, more: false, inPeriod: false };
  if (!isTrackFor(track, entry.query, period)) return null;
  return { count: track.located, more: track.truncated, inPeriod: true };
}

/** Cómo se ve un número en el mapa (solo con varios en la carpeta). */
interface RowLane {
  /** Su color en el trayecto. */
  color: string;
  /** Si se ve en el mapa. */
  on: boolean;
  /** Es el único a la vista: no se puede ocultar. */
  last: boolean;
  onToggle: () => void;
  onColor: (color: string) => void;
}

interface NumberRowProps {
  detail: CaseDetail;
  entry: CaseNumber;
  editable: boolean;
  watching: boolean;
  /** Su ojo y su color (con varios números en la carpeta). */
  lane?: RowLane;
  /** Las compañías que respondieron por él en el caso. */
  carriers: readonly LookupSource[];
  /** Sus geolocalizaciones en el periodo (`null` mientras llegan). */
  geos: RowGeos | null;
  onWatch: () => void;
  onFollow: (source: LookupSource) => void;
}

function NumberRow({
  detail,
  entry,
  editable,
  watching,
  lane,
  carriers,
  geos,
  onWatch,
  onFollow,
}: NumberRowProps) {
  const short = laneShortName(entry);
  const remove = useRemoveCaseNumber();
  const [renaming, setRenaming] = useState(false);
  const every = entry.follow ? followGap(entry.follow.times) : null;
  const followText = entry.follow
    ? every === null
      ? entry.follow.times.join(' · ')
      : CASE_TEXTS.everyMinutes(every)
    : '';
  const followActive = entry.follow?.isActive === true;
  const followLabel = followActive ? CASE_TEXTS.followActive(followText) : CASE_TEXTS.followAction;
  return (
    // Tocar el renglón (fuera de sus botones) pone el número en el trayecto:
    // pasa a ser el que sigue la cámara. El número es un botón que se estira
    // sobre todo el renglón (casos.css), así también va con teclado.
    <div
      className="caso-numero"
      data-watching={watching}
      data-on={lane?.on}
      style={lane ? ({ '--carril-color': lane.color } as CSSProperties) : undefined}
    >
      {/* El ojo y su color, el mismo de su ruta y su pista: así se sabe cuál
          es cuál. Van encima del botón que se estira, como las acciones. */}
      {lane && (
        <div className="caso-numero-mapa">
          <button
            type="button"
            className="caso-numero-ojo"
            aria-pressed={lane.on}
            aria-label={CASE_TEXTS.laneShow(short)}
            // El último a la vista no se oculta: el mapa nunca queda vacío.
            disabled={lane.on && lane.last}
            title={CASE_TEXTS.laneShow(short)}
            onClick={lane.onToggle}
          >
            <CaseIcon name={lane.on ? 'visibility' : 'visibility_off'} />
          </button>
          <LaneColorPicker name={short} color={lane.color} onPick={lane.onColor} />
        </div>
      )}
      <button
        type="button"
        className="caso-numero-cabeza"
        aria-pressed={watching}
        title={lane ? CASE_TEXTS.laneFollowHint : CASE_TEXTS.watchCardHint}
        onClick={onWatch}
      >
        <span className="caso-numero-cifra">{formatPhone(entry.query)}</span>
        {entry.label && <span className="caso-numero-etiqueta">{entry.label}</span>}
      </button>
      {/* Las acciones, íconos con su nombre en el title (y para el lector de
          pantalla); van encima del botón que se estira. */}
      {editable && (
        <div className="caso-numero-acciones">
          {/* Siempre está: activo, se queda encendido y no abre otro. Con
              aria-disabled (no disabled) sigue recibiendo foco y su title. */}
          <button
            type="button"
            className="hud-icon-btn caso-numero-seguir"
            data-active={followActive}
            aria-disabled={followActive}
            aria-label={followLabel}
            title={
              followActive
                ? `${followLabel}. ${CASE_TEXTS.followActiveHint}`
                : `${followLabel}: ${CASE_TEXTS.followHint}`
            }
            onClick={
              followActive
                ? undefined
                : () => {
                    // Llega con la compañía que respondió por él en el caso.
                    onFollow(carriers.length === 1 && carriers[0] ? carriers[0] : DEFAULT_SOURCE);
                  }
            }
          >
            <CaseIcon name="calendar_today" />
          </button>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label={`${CASE_TEXTS.editNumber} ${formatPhone(entry.query)}`}
            title={`${CASE_TEXTS.editNumber}: ${CASE_TEXTS.editNumberHint}`}
            onClick={() => {
              setRenaming(true);
            }}
          >
            <CaseIcon name="edit" />
          </button>
          <span className="caso-numero-quitar" title={CASE_TEXTS.removeHint}>
            <ConfirmDelete
              what={CASE_TEXTS.removeWhat(formatPhone(entry.query))}
              label={CASE_TEXTS.remove}
              verb="quitar"
              busy={remove.isPending}
              icon={<CaseIcon name="close" />}
              onConfirm={() => {
                remove.mutate({ id: detail.id, query: entry.query });
              }}
            />
          </span>
        </div>
      )}
      <p className="caso-numero-datos">
        {/* El que sigue la cámara, con la mira de su color (antes, en su chip). */}
        {lane && watching && (
          <span className="caso-numero-principal">
            <CaseIcon name="gps_fixed" />
            {CASE_TEXTS.lanePrimary}
          </span>
        )}
        {carriers.length > 0 && (
          <span
            className="caso-numero-companias"
            title={CASE_TEXTS.carriersLabel(carriers.map(sourceName).join(' y '))}
          >
            {carriers.map((source) => (
              <CarrierLogo key={source} source={source} />
            ))}
          </span>
        )}
        {geos && (
          <span className="caso-numero-geos" title={CASE_TEXTS.geosHint}>
            {CASE_TEXTS.geos(geos.count, geos.inPeriod, geos.more)}
          </span>
        )}
        {entry.lastAt && <span>{CASE_TEXTS.lastAt(formatWhen(entry.lastAt))}</span>}
      </p>
      {entry.follow && (
        <FollowStatus
          follow={entry.follow}
          text={followText}
          query={entry.query}
          editable={editable}
        />
      )}
      {renaming && (
        <RenameNumberModal
          caseId={detail.id}
          entry={entry}
          onClose={() => {
            setRenaming(false);
          }}
        />
      )}
    </div>
  );
}

interface FollowStatusProps {
  follow: CaseFollow;
  /** Cada cuánto va («cada 1 hora») o sus horas. */
  text: string;
  query: string;
  editable: boolean;
}

/**
 * El seguimiento de un número, en su propio renglón: «Seguimiento activo ·
 * cada 1 hora» en cian o «Seguimiento en pausa» en ámbar y, junto a él,
 * pausar o reanudar y eliminar (con confirmación, como en «Automáticas»).
 * Benji, 04/12/2026: «si lo eliminas ya no tiene que pasar nada; si lo
 * pausas, ok». Uno eliminado ya no llega aquí: el servidor lo quita.
 */
function FollowStatus({ follow, text, query, editable }: FollowStatusProps) {
  const { toggle, remove } = useFollowControls();
  // Pausar manda la búsqueda completa: se lee de «Automáticas».
  const list = useAutomaticLookups();
  const item = list.data?.items.find((one) => one.id === follow.automaticLookupId);
  const error = toggle.error ?? remove.error;
  const busy = toggle.isPending || remove.isPending;
  const toggleLabel = follow.isActive ? CASE_TEXTS.followPause : CASE_TEXTS.followResume;
  return (
    <div className="caso-seguimiento" data-active={follow.isActive}>
      <span className="caso-seguimiento-estado">
        <span className="caso-seguimiento-luz" aria-hidden="true" />
        {follow.isActive ? CASE_TEXTS.following(text) : CASE_TEXTS.followPaused}
      </span>
      {editable && (
        <span className="caso-seguimiento-acciones">
          <button
            type="button"
            className="hud-icon-btn"
            aria-label={toggleLabel}
            title={toggleLabel}
            disabled={item === undefined || busy}
            onClick={() => {
              if (item) toggle.mutate({ item, isActive: !follow.isActive });
            }}
          >
            <CaseIcon name={follow.isActive ? 'pause' : 'play_arrow'} />
          </button>
          <span className="caso-numero-quitar">
            <ConfirmDelete
              what={CASE_TEXTS.followDeleteWhat(maskPhone(query))}
              label={CASE_TEXTS.followDelete}
              verb="eliminar"
              busy={remove.isPending}
              icon={<CaseIcon name="close" />}
              onConfirm={() => {
                remove.mutate(follow.automaticLookupId);
              }}
            />
          </span>
        </span>
      )}
      {error && (
        <p role="alert" className="caso-seguimiento-error">
          {error.message}
        </p>
      )}
    </div>
  );
}

interface RenameNumberModalProps {
  caseId: number;
  entry: CaseNumber;
  onClose: () => void;
}

/**
 * «Editar» un número: su etiqueta («Demo — Galaxy S23»). Es lo único del
 * número que se guarda en el servidor (el color de su ruta se elige en el
 * trayecto y vive en la pantalla). Al guardar, la etiqueta se ve al día en
 * todo el caso (la carpeta se vuelve a pedir).
 */
function RenameNumberModal({ caseId, entry, onClose }: RenameNumberModalProps) {
  const id = useId();
  const rename = useRenameCaseNumber();
  const [label, setLabel] = useState(entry.label);
  const fields = caseFieldErrors(rename.error);
  const unchanged = label.trim() === entry.label;
  return (
    <Modal title={CASE_TEXTS.editNumberTitle} onClose={onClose}>
      <form
        className="caso-formulario space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (unchanged || rename.isPending) return;
          rename.mutate({ id: caseId, query: entry.query, label }, { onSuccess: onClose });
        }}
      >
        <p className="caso-editar-cifra">{formatPhone(entry.query)}</p>
        <div>
          <label htmlFor={`${id}-label`} className="hud-label">
            {CASE_TEXTS.label}
          </label>
          <input
            id={`${id}-label`}
            value={label}
            maxLength={MAX_LABEL_CHARS}
            autoComplete="off"
            placeholder={CASE_TEXTS.labelPlaceholder}
            onChange={(event) => {
              setLabel(event.target.value);
            }}
            className="hud-input"
          />
          <p className="mt-1 text-xs text-slate-400">{CASE_TEXTS.editNumberEmptyHint}</p>
          {(fields.label ?? []).map((message) => (
            <p key={message} className="mt-1 text-xs text-rose-300">
              {message}
            </p>
          ))}
        </div>
        {rename.error && fields.label === undefined && (
          <p role="alert" className="text-xs text-rose-300">
            {rename.error.message}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <HudButton variant="ghost" size="sm" onClick={onClose}>
            {TEXTS.cancel}
          </HudButton>
          <HudButton
            type="submit"
            variant="solid"
            size="sm"
            disabled={unchanged || rename.isPending}
          >
            {rename.isPending ? CASE_TEXTS.editNumberSaving : CASE_TEXTS.editNumberSave}
          </HudButton>
        </div>
      </form>
    </Modal>
  );
}

/**
 * «Agregar número»: el número (con el desplegable del historial) y su
 * etiqueta opcional; Enter en cualquiera de los dos lo agrega.
 */
function AddNumberForm({ caseId, onAdded }: { caseId: number; onAdded: (query: string) => void }) {
  const id = useId();
  const add = useAddCaseNumber();
  const [phone, setPhone] = useState('');
  const [label, setLabel] = useState('');
  const query = normalizePhone(phone);
  const fields = caseFieldErrors(add.error);
  return (
    <form
      className="caso-agregar"
      onSubmit={(event) => {
        event.preventDefault();
        if (query === null || add.isPending) return;
        add.mutate(
          { id: caseId, input: { query, label } },
          {
            onSuccess: () => {
              setPhone('');
              setLabel('');
              onAdded(query);
            },
          },
        );
      }}
    >
      <div className="caso-agregar-campos">
        <div>
          <label htmlFor={`${id}-phone`} className="sr-only">
            {TEXTS.automaticPhone}
          </label>
          <HistoryNumberField
            caseId={caseId}
            id={`${id}-phone`}
            value={phone}
            placeholder={TEXTS.queryPlaceholder}
            onChange={setPhone}
            onPick={(number) => {
              setPhone(formatPhone(number.query));
            }}
          />
        </div>
        <div>
          <label htmlFor={`${id}-label`} className="sr-only">
            {CASE_TEXTS.label}
          </label>
          <input
            id={`${id}-label`}
            value={label}
            maxLength={MAX_LABEL_CHARS}
            autoComplete="off"
            placeholder={CASE_TEXTS.labelPlaceholder}
            onChange={(event) => {
              setLabel(event.target.value);
            }}
            className="hud-input"
          />
        </div>
        <HudButton
          type="submit"
          variant="solid"
          size="sm"
          disabled={query === null || add.isPending}
        >
          {add.isPending ? CASE_TEXTS.adding : CASE_TEXTS.add}
        </HudButton>
      </div>
      {phone.trim() !== '' && query === null && (
        <p className="mt-1 text-xs text-amber-200">{TEXTS.invalidPhone}</p>
      )}
      {Object.values(fields)
        .flat()
        .map((message) => (
          <p key={message} className="mt-1 text-xs text-rose-300">
            {message}
          </p>
        ))}
      {add.error && Object.keys(fields).length === 0 && (
        <p role="alert" className="mt-1 text-xs text-rose-300">
          {add.error.message}
        </p>
      )}
    </form>
  );
}

interface CaseNumbersProps {
  detail: CaseDetail;
  editable: boolean;
  watching: string | null;
  onFollow: (query: string, source: LookupSource) => void;
}

export function CaseNumbers({ detail, editable, watching, onFollow }: CaseNumbersProps) {
  const laneColors = useCasesStore((state) => state.laneColors);
  const setLaneColor = useCasesStore((state) => state.setLaneColor);
  // Los que se ven en el mapa: los mismos que en el reproductor.
  const lead = watching ?? detail.entries[0]?.query ?? '';
  // Tocar un número (o agregar uno) lo vuelve el principal y lo suma al mapa.
  const { visible, toggle, follow } = useShownLanes(detail.entries, lead);
  const empty = detail.entries.length === 0;
  // Los trayectos de todos sus números en el periodo de arriba del mapa, para
  // contar sus geolocalizaciones y saber la compañía de cada uno: la misma
  // llave que el reproductor, así se comparten en la caché.
  const period = useCasePeriod(detail.id);
  const range = periodRange(period);
  const all = isAllTime(period);
  const tracks = useTracks(
    detail.id,
    detail.entries.map((entry) => entry.query),
    range,
  );
  // «Agregar número» se despliega con su botón (Benji, 02/12/2026: la
  // columna se veía amontonada con el formulario siempre abierto); sin
  // números en la carpeta, ya abierto: es lo primero que se hace.
  const [adding, setAdding] = useState(false);
  const formOpen = adding || empty;
  const formId = useId();
  // Con varios números, cada renglón lleva su ojo y el color de su ruta en
  // el mapa (con uno solo, siempre se ve y va del color de su compañía).
  const laneOf = (query: string, index: number): RowLane | undefined =>
    detail.entries.length > 1
      ? {
          color:
            laneColors[laneColorKey(detail.id, query)] ?? laneColor(index, detail.entries.length),
          on: visible.includes(query),
          last: visible.length === 1,
          onToggle: () => {
            toggle(query);
          },
          onColor: (color) => {
            setLaneColor(laneColorKey(detail.id, query), color);
          },
        }
      : undefined;
  return (
    <HudPanel
      role="region"
      className="caso-numeros"
      aria-labelledby={`caso-${String(detail.id)}-numeros`}
    >
      <div className="caso-numeros-cabeza">
        <h3 id={`caso-${String(detail.id)}-numeros`} className="hud-section-title">
          {CASE_TEXTS.numbersTitle} · {detail.entries.length}
        </h3>
        {editable && !empty && (
          <HudButton
            size="sm"
            variant={formOpen ? 'solid' : 'outline'}
            aria-expanded={formOpen}
            aria-controls={formId}
            onClick={() => {
              setAdding((current) => !current);
            }}
            icon={<CaseIcon name={formOpen ? 'close' : 'add'} />}
          >
            {CASE_TEXTS.addNumber}
          </HudButton>
        )}
      </div>
      {empty && <p className="caso-numeros-vacio">{CASE_TEXTS.noNumbers}</p>}
      {editable && formOpen && (
        <div id={formId} className="caso-numeros-agregar">
          <AddNumberForm
            caseId={detail.id}
            onAdded={(query) => {
              setAdding(false);
              follow(query);
            }}
          />
        </div>
      )}
      <ul className="caso-numeros-lista">
        {detail.entries.map((entry, index) => (
          <li
            key={entry.query}
            className="hud-reveal"
            style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
          >
            <NumberRow
              detail={detail}
              entry={entry}
              editable={editable}
              watching={watching === entry.query}
              lane={laneOf(entry.query, index)}
              carriers={carriersOf(tracks.data[index])}
              geos={geosOf(entry, tracks.data[index], range, all)}
              onWatch={() => {
                follow(entry.query);
              }}
              onFollow={(source) => {
                onFollow(entry.query, source);
              }}
            />
          </li>
        ))}
      </ul>
    </HudPanel>
  );
}
