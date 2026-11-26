/**
 * Tarjeta del resultado (historia H2): todos los campos, las coordenadas y
 * el enlace para abrir el punto fuera de Oráculo.
 *
 * Sin coordenadas dice «Sin coordenadas» (nunca 0, 0) y no ofrece enlace si
 * la fuente no trajo uno. El enlace se abre en otra pestaña con
 * `rel="noopener noreferrer"` y solo si es `https://` (especificación, 7.2).
 *
 * No hace: no mueve el globo (lo hace `useLookup` al llegar el resultado).
 */
import {
  hasCoordinates,
  LOOKUP_SOURCES,
  type LookupResult,
  safeExternalUrl,
} from '../../services/lookups';
import { formatCoordinates } from '../../ui/coordinates';
import { formatPhone } from '../../ui/phone';
import { FIELD_LABELS, TEXTS } from '../../ui/texts';
import { Icon } from '../ui/Icon';

function sourceName(result: LookupResult): string {
  return LOOKUP_SOURCES.find((option) => option.value === result.source)?.label ?? result.source;
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex justify-between gap-3 py-1">
      <dt className="text-slate-400">{label}</dt>
      <dd className="text-right text-slate-100 [overflow-wrap:anywhere]">{value ?? '—'}</dd>
    </div>
  );
}

export function LookupCard({ result }: { result: LookupResult }) {
  const coordinates = formatCoordinates(result.lat, result.lng);
  const link = safeExternalUrl(result.externalUrl);

  return (
    <article aria-label="Resultado" className="mt-4 border-t border-sky-300/15 pt-3">
      <h3 className="text-sm font-semibold text-slate-50">
        {result.label ?? formatPhone(result.query)}
      </h3>
      <dl className="mt-2 divide-y divide-sky-300/10 text-xs">
        <Field label={FIELD_LABELS.query} value={formatPhone(result.query)} />
        <Field label={FIELD_LABELS.source} value={sourceName(result)} />
        <Field label={FIELD_LABELS.label} value={result.label} />
        <Field label={FIELD_LABELS.recordCode} value={result.recordCode} />
        <Field label={FIELD_LABELS.sectorCode} value={result.sectorCode} />
        <Field label={FIELD_LABELS.carrierCode} value={result.carrierCode} />
        <div className="flex justify-between gap-3 py-1">
          <dt className="text-slate-400">{TEXTS.coordinates}</dt>
          <dd className={hasCoordinates(result) ? 'font-mono text-cyan-200' : 'text-amber-200'}>
            {coordinates ?? TEXTS.noCoordinates}
          </dd>
        </div>
      </dl>
      {!hasCoordinates(result) && (
        <p className="mt-2 text-[11px] text-slate-400">{TEXTS.noCoordinatesDetail}</p>
      )}
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="hud-btn hud-btn--sm mt-3 inline-flex items-center gap-1"
        >
          {TEXTS.openExternal} <Icon name="open_in_new" />
        </a>
      )}
    </article>
  );
}
