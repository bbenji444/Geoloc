/**
 * Componente raíz: encabezado, menú de secciones a la izquierda y la pantalla activa.
 *
 * Sigue la forma de `App.tsx` del monitor de noticias (homologación,
 * CLAUDE.md), con cuatro pestañas: «Localizar» (globo y panel de consulta),
 * «Automáticas» (búsquedas a horas fijas, F6), «Casos» (carpetas de casos y
 * el trayecto de sus números, F7) y «Accesos» (personas, llaves y bitácora;
 * solo superusuarios). La pestaña vive en la URL (#/localizar,
 * #/automaticas, #/casos, #/accesos) para que se pueda recargar sin
 * perderla. No hace llamadas HTTP.
 *
 * Acceso (ADR-0042 y ADR-0043 del monitor): sin sesión se ve el aviso de que
 * el acceso lo da Oráculo (o «Entrar», si el servidor tiene PASSWORD_LOGIN).
 * Con sesión, solo las pestañas que el servidor da al rol en `/auth/me`.
 *
 * Forma de Oráculo core (ADR-0108 del monitor): a la izquierda su logo,
 * «ORÁCULO» y la etiqueta del módulo; la sesión a la derecha. Fuera de
 * «Localizar», el fondo es la cuadrícula y la constelación de Oráculo.
 *
 * Con sesión, todo va dentro de `LiveUpdatesProvider` (ADR-0007): una sola
 * conexión de avisos en vivo por pestaña mantiene al día el historial,
 * «Automáticas» y «Casos» sin recargar.
 */
import { type ReactNode, useEffect, useState } from 'react';

import oraculoIcon from './assets/brand/oraculo-icon.svg';
import { AccessPage } from './components/Access/AccessPage';
import { GatewayNotice } from './components/Auth/GatewayNotice';
import { LoginScreen } from './components/Auth/LoginScreen';
import { UserCapsule } from './components/Auth/UserCapsule';
import { AutomaticPage } from './components/Automatic/AutomaticPage';
import { CasesPage } from './components/Cases/CasesPage';
import { GraphicsBoundary } from './components/Explore/GraphicsBoundary';
import { HistoryDockButton } from './components/Locate/HistoryDockButton';
import { LocatePage } from './components/Locate/LocatePage';
import { LiveUpdatesProvider } from './components/LiveUpdatesProvider';
import { Constellation } from './components/Space/Constellation';
import { SpaceBackground } from './components/Space/SpaceBackground';
import { HudDock, type HudDockItem } from './components/ui/HudDock';
import { useAppConfig } from './hooks/useAppConfig';
import { useMe } from './hooks/useAuth';
import { useMediaQuery } from './hooks/useMediaQuery';
import { NARROW_MAX_WIDTH } from './map/framing';
import { safeOraculoUrl } from './services/appConfig';
import type { Me, Section } from './services/auth';
import { useGlobeStore } from './store/globe';
import { CASE_TEXTS, TEXTS } from './ui/texts';

// Cada sección con su icono y el nombre que cabe debajo de él en el menú.
const ALL_TABS: HudDockItem<Section>[] = [
  { id: 'localizar', label: 'Localizar', short: 'Localizar', icon: 'public' },
  // Búsquedas automáticas (F6, ADR-0002): para todos los roles.
  {
    id: 'automaticas',
    label: TEXTS.automaticTitle,
    short: TEXTS.automaticSection,
    icon: 'calendar_today',
  },
  // Carpetas de casos y su trayecto (F7, ADR-0003): para todos los roles.
  { id: 'casos', label: CASE_TEXTS.title, short: CASE_TEXTS.section, icon: 'folder_shared' },
  { id: 'accesos', label: 'Accesos', short: 'Accesos', icon: 'manage_accounts' },
];

/** Las secciones que el rol permite (lo dice el servidor en `/auth/me`). */
function tabsFor(me: Me): HudDockItem<Section>[] {
  return ALL_TABS.filter((t) => me.sections.includes(t.id));
}

function tabFromHash(allowed: readonly Section[]): Section {
  const wanted = window.location.hash.replace(/^#\//, '');
  // Cualquier pestaña que el rol no tenga lleva a «Localizar».
  return (allowed as string[]).includes(wanted) ? (wanted as Section) : 'localizar';
}

/**
 * La marca de Oráculo core: su logo, «ORÁCULO» y la etiqueta del módulo. Si
 * el servidor tiene ORACULO_URL, el logo regresa al Hub de Oráculo.
 */
function OraculoBrand() {
  const url = safeOraculoUrl(useAppConfig().data?.oraculo_url);
  const logo = (
    <>
      <span className="oraculo-icon-box" aria-hidden="true">
        <img src={oraculoIcon} alt="" width="50" height="50" />
      </span>
      <span className="oraculo-logo-text">Oráculo</span>
    </>
  );
  return (
    <div className="marca-encabezado flex min-w-0 items-center gap-3">
      {url ? (
        <a
          href={url}
          className="oraculo-logo"
          aria-label="Regresar a Oráculo"
          title="Regresar al sistema principal de Oráculo"
        >
          {logo}
        </a>
      ) : (
        <span className="oraculo-logo">{logo}</span>
      )}
      {/* Nombre visible del módulo que eligió Benji (especificación, sección 15). */}
      <h1 className="hud-chip">Geolocalización</h1>
    </div>
  );
}

/** Mientras se sabe si hay sesión: el universo, sin nada encima. */
function Gate({ children }: { children?: ReactNode }) {
  return (
    <div className="relative h-dvh font-sans text-slate-100">
      <GraphicsBoundary fallback={null}>
        <SpaceBackground mode="drift" />
      </GraphicsBoundary>
      <div aria-hidden="true" className="velo-universo pointer-events-none absolute inset-0" />
      {children}
    </div>
  );
}

/**
 * Sin sesión: el aviso de que el acceso lo da Oráculo. El formulario de
 * usuario y contraseña solo sale si el servidor lo tiene prendido
 * (`PASSWORD_LOGIN`) y no se entró por Oráculo.
 */
function SignIn() {
  const config = useAppConfig();
  // Mientras se sabe por dónde se entró, el universo solo, sin un formulario
  // que luego desaparezca. Si la configuración falla, se ofrece entrar.
  if (config.isPending) return null;
  const withPassword = config.data?.password_login === true && !config.data.via_gateway;
  return withPassword ? <LoginScreen /> : <GatewayNotice />;
}

export function App() {
  const me = useMe();
  if (me.isPending) return <Gate />;
  if (me.error) {
    return (
      <Gate>
        <p role="alert" className="relative z-10 p-8 text-center text-sm text-rose-300">
          {me.error.message}
        </p>
      </Gate>
    );
  }
  if (!me.data) {
    return (
      <Gate>
        <SignIn />
      </Gate>
    );
  }
  // key: al cambiar de persona se monta todo de nuevo (nada de la anterior).
  return <Localizador key={me.data.username} me={me.data} />;
}

function Localizador({ me }: { me: Me }) {
  const oraculoUrl = safeOraculoUrl(useAppConfig().data?.oraculo_url);
  const tabs = tabsFor(me);
  // «Historial» va en el menú solo en pantallas anchas: en el celular está en la hoja.
  const wide = useMediaQuery(`(min-width: ${String(NARROW_MAX_WIDTH + 1)}px)`, true);
  const [tab, setTab] = useState<Section>(() => tabFromHash(tabs.map((t) => t.id)));
  // Como Explorar en el monitor: el globo se monta la primera vez que se
  // visita «Localizar» y ya no se desmonta (cada montaje crea contextos 3D).
  const [locateVisited, setLocateVisited] = useState(tab === 'localizar');
  if (tab === 'localizar' && !locateVisited) setLocateVisited(true);

  useEffect(() => {
    const onHashChange = () => {
      setTab(tabFromHash(tabsFor(me).map((t) => t.id)));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [me]);

  const outsideLocate = tab !== 'localizar';
  const earth = useGlobeStore((s) => s.earth);
  return (
    // Avisos en vivo (ADR-0007): lo que cambia en el servidor (una automática
    // que corrió, una consulta de otra pestaña) aparece sin recargar.
    <LiveUpdatesProvider superuser={me.role === 'superuser'}>
      <div className="relative h-dvh font-sans text-slate-100">
        {/* En «Localizar», el universo que sigue al globo. */}
        {locateVisited && (
          <GraphicsBoundary fallback={null}>
            <SpaceBackground mode="camera" />
          </GraphicsBoundary>
        )}
        {/* Fuera de «Localizar», el fondo de Oráculo: la cuadrícula y la constelación. */}
        <div
          aria-hidden="true"
          className={`fondo-oraculo pointer-events-none absolute inset-0 transition-opacity duration-700 ${
            outsideLocate ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {outsideLocate && <Constellation />}
        </div>
        {/* El encabezado de Oráculo, igual que en el monitor: la marca a la
          izquierda, la sesión a la derecha y el menú de secciones (HudDock).
          data-earth: en «Localizar» va sobre el mapa y, de día, la barra de
          secciones y la cápsula oscurecen su vidrio como los paneles
          (styles/vidrio.css); sin él quedaban casi ilegibles (QA, 03/12/2026). */}
        <header
          data-earth={outsideLocate ? undefined : earth}
          className="encabezado entrada-encabezado pointer-events-none absolute inset-x-0 top-0 z-30 flex h-[var(--header-h)] items-center px-3 sm:px-5"
        >
          {/* Un solo renglón también en el celular (localizador.css): la marca,
            las secciones solo con su ícono y la sesión. */}
          <div className="flex w-full min-w-0 items-center gap-2 sm:gap-5">
            <div className="pointer-events-auto min-w-0 shrink">
              <OraculoBrand />
            </div>
            <div className="flex min-w-0 flex-1 justify-center *:pointer-events-auto">
              <HudDock items={tabs} active={tab} label="Secciones" exitHref={oraculoUrl}>
                {wide && tabs.some((t) => t.id === 'localizar') && (
                  <HistoryDockButton onLocate={tab === 'localizar'} />
                )}
              </HudDock>
            </div>
            <div className="pointer-events-auto shrink-0">
              <UserCapsule me={me} />
            </div>
          </div>
        </header>
        {/* «Localizar» empieza arriba de todo (el globo sigue detrás del
          encabezado); «Accesos», debajo del encabezado y a la derecha del menú. */}
        <main
          // Cada sección puede ajustar su margen de abajo (casos.css lo quita en «Casos»).
          data-seccion={tab}
          className={`absolute inset-x-0 bottom-0 overflow-auto ${
            outsideLocate ? 'top-[var(--header-h)] pb-16 pl-[var(--dock-w)]' : 'top-0'
          }`}
        >
          {locateVisited && (
            <div hidden={outsideLocate} className="h-full">
              <LocatePage active={!outsideLocate} />
            </div>
          )}
          {tab === 'automaticas' && <AutomaticPage />}
          {tab === 'casos' && <CasesPage />}
          {tab === 'accesos' && <AccessPage />}
        </main>
      </div>
    </LiveUpdatesProvider>
  );
}
