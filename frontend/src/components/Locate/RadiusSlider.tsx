/**
 * «Radio de búsqueda»: una barrita en la tarjeta para ajustar el radio de la
 * zona del resultado, de 0.5 a 5 km en pasos de 0.5 km (Benji, 27/11/2026:
 * «tanto 1 kilómetro, 2 kilómetros, 3… con una barrita»).
 *
 * Cada resultado tiene su propio radio (una zona puede ser urbana y otra
 * rural). Empieza en el de la compañía o, si no lo manda, en el de referencia
 * (1 km). Al moverla, la zona del globo se estira y la cámara la acompaña
 * (`LocateGlobe`). «Restablecer» vuelve al radio de la compañía o de
 * referencia. Se guarda solo en la memoria de la pestaña.
 *
 * No hace: no vuelve a consultar ni cambia lo que dijo la compañía.
 */
import type { CSSProperties } from 'react';

import { coverageOf, type LookupResult } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { formatDistance } from '../../ui/geo';
import {
  RADIUS_MAX_M,
  RADIUS_MIN_M,
  RADIUS_STEP_M,
  radiusShare,
  snapRadius,
} from '../../ui/radius';
import { TEXTS } from '../../ui/texts';

// Las marcas que se leen debajo: 1, 2, 3, 4 y 5 km.
const TICKS_M = [1000, 2000, 3000, 4000, 5000] as const;
// La mitad de la perilla (18 px en .barra-radio de styles/localizador.css).
const THUMB_HALF_PX = 9;

export function RadiusSlider({ result }: { result: LookupResult }) {
  const setRadius = useSessionStore((s) => s.setRadius);
  const coverage = coverageOf(result);
  // La perilla va en el paso más cercano, pero lo que se lee es el radio de
  // la zona que se dibuja: con 850 m de la compañía decía «1 km» (QA,
  // 03/12/2026).
  const value = snapRadius(coverage.radiusM);
  const shown = formatDistance(coverage.radiusM);
  const style = { '--relleno': `${String(radiusShare(value) * 100)}%` } as CSSProperties;
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2">
        <label
          htmlFor={`radio-${String(result.lookupId)}`}
          className="text-xs text-slate-400 md:text-[11px]"
        >
          {TEXTS.radiusSlider}
        </label>
        <span className="flex items-baseline gap-2">
          <output
            htmlFor={`radio-${String(result.lookupId)}`}
            className="font-mono text-sm font-semibold text-cyan-200"
          >
            {shown}
          </output>
          {coverage.isChosen && (
            <button
              type="button"
              onClick={() => {
                setRadius(result.lookupId, null);
              }}
              className="text-[11px] text-slate-400 underline-offset-2 hover:text-cyan-200 hover:underline"
            >
              {TEXTS.radiusReset}
            </button>
          )}
        </span>
      </div>
      <input
        id={`radio-${String(result.lookupId)}`}
        type="range"
        min={RADIUS_MIN_M}
        max={RADIUS_MAX_M}
        step={RADIUS_STEP_M}
        value={value}
        aria-valuetext={shown}
        onChange={(event) => {
          setRadius(result.lookupId, Number(event.target.value));
        }}
        style={style}
        className="barra-radio mt-1 w-full"
      />
      <div aria-hidden="true" className="relative mt-0.5 h-3 font-mono text-[9.5px] text-slate-500">
        {TICKS_M.map((tick) => (
          <span
            key={tick}
            className="absolute -translate-x-1/2"
            // Debajo del centro de la perilla, que va de 9 px a (ancho − 9 px):
            // así el «5» no se sale por la derecha.
            style={{
              left: `calc(${String(THUMB_HALF_PX)}px + (100% - ${String(THUMB_HALF_PX * 2)}px) * ${String(radiusShare(tick))})`,
            }}
          >
            {tick / 1000}
          </span>
        ))}
      </div>
      <p className="mt-0.5 text-[11px] text-slate-500">{TEXTS.radiusSliderHint}</p>
    </div>
  );
}
