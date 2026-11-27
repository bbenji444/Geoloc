/**
 * Tarjeta del resultado (historia H2): el número arriba y los datos en tres
 * grupos que se leen de un vistazo: Ubicación de la antena, Red y
 * Dispositivo.
 *
 * Las coordenadas son de la **antena**: el dispositivo está dentro del radio
 * (el círculo del globo). Si la compañía no envía radio se muestra el de
 * referencia, marcado como tal. Sin coordenadas dice «Sin coordenadas»
 * (nunca 0, 0). El enlace se abre en otra pestaña con
 * `rel="noopener noreferrer"` y solo si es `https://` (especificación, 7.2).
 * «Copiar ficha» deja los datos en texto para pegarlos en un informe.
 *
 * No hace: no mueve el globo (lo hacen `useLookups` y la tabla de resultados).
 */
import { useState } from 'react';

import {
  hasCoordinates,
  type LookupResult,
  safeExternalUrl,
  sourceName,
} from '../../services/lookups';
import { copyText } from '../../ui/copyText';
import { formatElapsed } from '../../ui/elapsed';
import { cardGroups, summaryText } from '../../ui/lookupFields';
import { formatPhone } from '../../ui/phone';
import { FIELD_LABELS, TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { Icon } from '../ui/Icon';
import { PANEL_TITLE } from '../Explore/ui';

function Field({ label, value }: { label: string; value: string | null }) {
  const missingPoint = value === null && label === FIELD_LABELS.coordinates;
  return (
    <div className="flex justify-between gap-3 py-1">
      <dt className="shrink-0 text-slate-400">{label}</dt>
      <dd
        className={`text-right [overflow-wrap:anywhere] ${
          missingPoint
            ? 'text-amber-200'
            : label === FIELD_LABELS.coordinates
              ? 'font-mono text-cyan-200'
              : 'text-slate-100'
        }`}
      >
        {missingPoint ? TEXTS.noCoordinates : (value ?? '—')}
      </dd>
    </div>
  );
}

export function LookupCard({ result }: { result: LookupResult }) {
  const link = safeExternalUrl(result.externalUrl);
  const [copied, setCopied] = useState<'si' | 'no' | null>(null);

  return (
    <article aria-label="Resultado" className="mt-4 border-t border-sky-300/15 pt-3">
      <h3 className="font-mono text-base font-semibold text-slate-50">
        {formatPhone(result.query)}
      </h3>
      <p className="text-[11px] text-slate-400">
        {sourceName(result.source)}
        {result.elapsedMs !== undefined &&
          ` · ${TEXTS.answeredIn} ${formatElapsed(result.elapsedMs)}`}
      </p>
      {cardGroups(result).map((group) => (
        <section key={group.title} aria-label={group.title} className="mt-3">
          <h4 className={PANEL_TITLE}>{group.title}</h4>
          <dl className="mt-1 divide-y divide-sky-300/10 text-xs">
            {group.fields.map(([label, value]) => (
              <Field key={label} label={label} value={value} />
            ))}
          </dl>
          {group.title === TEXTS.groupLocation && (
            <p className="mt-1 text-[11px] text-slate-400">
              {hasCoordinates(result) ? TEXTS.areaHint : TEXTS.noCoordinatesDetail}
            </p>
          )}
        </section>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="hud-btn hud-btn--sm inline-flex items-center gap-1"
          >
            {TEXTS.openExternal} <Icon name="open_in_new" />
          </a>
        )}
        <HudButton
          size="sm"
          variant="ghost"
          onClick={() => {
            void copyText(summaryText(result)).then((ok) => {
              setCopied(ok ? 'si' : 'no');
            });
          }}
        >
          {TEXTS.copySummary}
        </HudButton>
        {copied === 'si' && <span className="text-xs text-emerald-300">{TEXTS.copied}</span>}
        {copied === 'no' && <span className="text-xs text-rose-300">{TEXTS.copyFailed}</span>}
      </div>
    </article>
  );
}
