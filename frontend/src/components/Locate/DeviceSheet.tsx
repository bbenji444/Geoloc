/**
 * Ficha del equipo (F7, ADR-0004): al tocar el IMEI en «Más datos» se abre
 * esta tarjeta HUD con la foto del teléfono, su marca y modelo y sus
 * características por sección (Benji, 01/12/2026).
 *
 * - Mientras busca, un teléfono dibujado con una línea que lo recorre y los
 *   pasos («Leyendo el TAC», «Buscando el modelo», «Trayendo la foto»).
 * - Si el TAC no está en la lista pública: «Modelo no encontrado».
 * - Si internet no respondió: marca y modelo, con un aviso.
 * - La foto lleva su autor y licencia, y cada dato su fuente con enlace.
 *
 * Es su propia ventana (portal sobre `document.body`): se cierra con Esc, con
 * «×», con un clic en el fondo o, en el celular, con «Cerrar» abajo (donde
 * llega el pulgar), y devuelve el foco a lo que estaba antes. La foto se
 * acomoda dentro de su marco, alta o ancha (02/12/2026). Los estilos y la
 * animación están en `styles/device-sheet.css`.
 *
 * No hace: no llama a la API (`hooks/useDevice.ts`) ni muestra el IMEI: en
 * pantalla solo va el TAC, que es del modelo y no del teléfono.
 */
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useDevice } from '../../hooks/useDevice';
import { type DeviceProfile, deviceImageUrl } from '../../services/devices';
import { safeExternalUrl } from '../../services/lookups';
import { TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { Icon } from '../ui/Icon';

interface DeviceSheetProps {
  /** El IMEI tal como viene en la ficha del resultado. */
  imei: string;
  onClose: () => void;
}

/** Cada sección entra un poco después que la anterior (`--i` en el CSS). */
function stagger(index: number): CSSProperties {
  return { '--i': index } as CSSProperties;
}

/** Un teléfono dibujado que se «escanea» mientras llega la ficha. */
function Scanning() {
  return (
    <div role="status" className="equipo-cargando">
      <div className="equipo-cargando__telefono" aria-hidden="true">
        <span className="equipo-cargando__haz" />
      </div>
      <div>
        <p className="equipo-kicker">{TEXTS.deviceLoading}</p>
        <ol className="equipo-cargando__pasos">
          {TEXTS.deviceLoadingSteps.map((step, index) => (
            <li key={step} style={stagger(index)}>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** La foto con su marco y su crédito; sin foto, un hueco que lo dice. */
function Photo({ device }: { device: DeviceProfile }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const credit = device.imageCredit;
  const creditUrl = safeExternalUrl(credit?.url ?? null);
  const hasPhoto = device.imageId !== null && state !== 'failed';
  return (
    <figure className="equipo-foto">
      <div className="equipo-foto__marco" data-state={hasPhoto ? state : 'none'}>
        {hasPhoto && device.imageId !== null ? (
          <img
            src={deviceImageUrl(device.imageId)}
            alt={device.name ?? ''}
            onLoad={() => {
              setState('ready');
            }}
            onError={() => {
              setState('failed');
            }}
          />
        ) : (
          <span className="equipo-foto__vacia">
            <Icon name="photo_camera" className="text-3xl" />
            {TEXTS.deviceNoImage}
          </span>
        )}
      </div>
      {hasPhoto && credit && (credit.author ?? credit.license) && (
        <figcaption className="equipo-foto__credito">
          {TEXTS.devicePhotoCredit}: {[credit.author, credit.license].filter(Boolean).join(' · ')}
          {creditUrl && (
            <>
              {' '}
              <a href={creditUrl} target="_blank" rel="noopener noreferrer">
                Commons
              </a>
            </>
          )}
        </figcaption>
      )}
    </figure>
  );
}

function Chip({ label, value }: { label: string; value: string | number | null }) {
  if (value === null || value === '') return null;
  return (
    <span className="equipo-chip">
      <span>{label}</span> {value}
    </span>
  );
}

function Found({ device }: { device: DeviceProfile }) {
  const links = device.sources.map((source) => ({ ...source, url: safeExternalUrl(source.url) }));
  return (
    <div className="equipo-cuerpo">
      <Photo device={device} />
      <div className="equipo-datos">
        <p className="equipo-kicker">{device.brand}</p>
        <h3 className="equipo-modelo">{device.name}</h3>
        <div className="equipo-chips">
          <Chip label={TEXTS.deviceYear} value={device.year} />
          <Chip label={TEXTS.deviceModelCode} value={device.modelCode} />
          <Chip label={TEXTS.deviceVariant} value={device.variant} />
          <Chip label={TEXTS.deviceTac} value={device.tac} />
        </div>
        {!device.complete && (
          <p role="status" className="equipo-aviso">
            <Icon name="warning" /> {TEXTS.devicePartial}
          </p>
        )}
        {device.complete && device.sections.length === 0 && (
          <p className="equipo-aviso equipo-aviso--suave">{TEXTS.deviceNoSpecs}</p>
        )}
        {device.sections.map((section, index) => (
          <section
            key={section.title}
            aria-label={section.title}
            className="equipo-seccion"
            style={stagger(index)}
          >
            <h4>{section.title}</h4>
            <dl>
              {section.items.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {device.sections.length > 0 && <p className="equipo-nota">{TEXTS.deviceValuesNote}</p>}
        {links.length > 0 && (
          <p className="equipo-fuentes">
            {TEXTS.deviceSources}:{' '}
            {links.map((source, index) => (
              <span key={source.name}>
                {index > 0 && ' · '}
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.name}
                  </a>
                ) : (
                  source.name
                )}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

function NotFound({ device }: { device: DeviceProfile }) {
  return (
    <div className="equipo-vacio">
      <Icon name="search" className="text-4xl" />
      <h3 className="equipo-modelo">{TEXTS.deviceNotFound}</h3>
      <p>{TEXTS.deviceNotFoundDetail}</p>
      <Chip label={TEXTS.deviceTac} value={device.tac} />
    </div>
  );
}

function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="equipo-vacio">
      <Icon name="warning" className="text-4xl" />
      <p>{message}</p>
      <HudButton size="sm" onClick={onRetry}>
        <Icon name="refresh" /> {TEXTS.deviceRetry}
      </HudButton>
    </div>
  );
}

export function DeviceSheet({ imei, onClose }: DeviceSheetProps) {
  const query = useDevice(imei);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const before = document.activeElement;
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (before instanceof HTMLElement) before.focus();
    };
  }, [onClose]);

  let body;
  if (query.isPending) {
    body = <Scanning />;
  } else if (query.isError) {
    body = (
      <Failed
        message={query.error.message}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  } else if (query.data.found) {
    body = <Found device={query.data} />;
  } else {
    body = <NotFound device={query.data} />;
  }

  return createPortal(
    <div
      className="equipo-fondo"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={query.isPending}
        tabIndex={-1}
        className="equipo-ficha hud-panel"
      >
        <span className="equipo-ficha__barrido" aria-hidden="true" />
        <header className="equipo-ficha__cabeza">
          <h2 id={titleId} className="equipo-kicker">
            <Icon name="radar" /> {TEXTS.deviceTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={TEXTS.deviceClose}
            title={TEXTS.deviceClose}
            className="hud-icon-btn equipo-ficha__cerrar"
          >
            <Icon name="close" className="text-lg" />
          </button>
        </header>
        <div className="equipo-ficha__contenido">{body}</div>
        <footer className="equipo-ficha__pie">
          <HudButton size="sm" onClick={onClose}>
            {TEXTS.deviceCloseShort}
          </HudButton>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
