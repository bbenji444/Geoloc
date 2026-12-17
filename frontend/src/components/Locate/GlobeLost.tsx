/**
 * Aviso en lugar del globo cuando el navegador apaga los gráficos 3D, con la
 * salida: recargar la página.
 *
 * Es el `GlobeUnavailable` del monitor con el texto de este módulo: el del
 * monitor dice que «la cronología y el PDF siguen funcionando», y aquí no hay
 * ni una ni otro (Benji lo vio el 29/11/2026). El copiado se queda idéntico
 * (ADR-0001).
 *
 * Lo usan `LocatePage` (si el globo no se pudo crear) y `LocateGlobe` (si se
 * perdieron los gráficos con el globo ya dibujado y rearmarlo ya no sirvió:
 * `LocatePage` lo rearma solo hasta 3 veces en 5 minutos). No hace: no
 * reintenta; cuando el navegador bloquea los gráficos de la página, recargar
 * es lo que los devuelve.
 */
import { TEXTS } from '../../ui/texts';

export function GlobeLost() {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div role="alert" className="hud-panel hud-reveal max-w-sm p-5 text-center">
        <p className="text-sm font-semibold text-slate-100">{TEXTS.globeLostTitle}</p>
        <p className="mt-2 text-xs leading-relaxed text-slate-300">{TEXTS.globeLostDetail}</p>
        <button
          type="button"
          onClick={() => {
            window.location.reload();
          }}
          className="hud-btn hud-btn--solid mt-4"
        >
          {TEXTS.reload}
        </button>
      </div>
    </div>
  );
}
