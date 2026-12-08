/**
 * «Accesos → Búsquedas»: lo que hace el equipo, en dos vistas.
 *
 * - «Consultas» (`TeamLookups`): qué buscó cada persona, como antes.
 * - «Carpetas» (`TeamCases`): las carpetas de casos de las demás personas,
 *   agrupadas por persona (Benji, 08/12/2026: «sus carpetas están bien, que
 *   las pueda ver, pero eso lo tengo que ver desde la parte de búsquedas, no
 *   de carpetas o casos, porque si no me confundo»).
 *
 * La vista elegida vive en `store/access` para volver a ella al cerrar una
 * carpeta ajena. No hace: no pide datos; cada vista pide los suyos.
 */
import { type TeamView, useAccessStore } from '../../store/access';
import { TEXTS } from '../../ui/texts';
import { HudSegmented } from '../ui/HudSegmented';
import { TeamCases } from './TeamCases';
import { TeamLookups } from './TeamLookups';

const TEAM_VIEWS: readonly { value: TeamView; label: string }[] = [
  { value: 'consultas', label: TEXTS.teamViewLookups },
  { value: 'carpetas', label: TEXTS.teamViewCases },
];

/**
 * Pinta el selector «Consultas | Carpetas» y la vista elegida.
 *
 * Args:
 *   people: Las personas (para los filtros de las consultas).
 */
export function TeamSearches({
  people,
}: {
  people: readonly { id: number; display_name: string }[];
}) {
  const view = useAccessStore((s) => s.teamView);
  const setView = useAccessStore((s) => s.setTeamView);
  return (
    <>
      <div className="mt-6">
        <HudSegmented
          label={TEXTS.teamViewLabel}
          options={TEAM_VIEWS}
          value={view}
          onChange={setView}
        />
      </div>
      {view === 'carpetas' ? <TeamCases /> : <TeamLookups people={people} />}
    </>
  );
}
