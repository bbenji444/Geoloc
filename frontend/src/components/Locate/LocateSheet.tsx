/**
 * «Localizar» en el celular (Benji, 27/11/2026: «tiene que estar pensado
 * como si fuera para teléfono»): el globo en toda la pantalla y, abajo, la
 * hoja que sube (`PhoneSheet`), como en las aplicaciones de mapas.
 *
 * - Siempre a la vista: el buscador y, mientras hay consultas, el renglón
 *   corto con su anillo y lo que está pasando (`RunningSummary`).
 * - Al subir la hoja: los avisos y las consultas en curso, la lista de lo
 *   que se ve (`SelectedList`) y el historial (`SessionHistory`).
 * - La ficha de un resultado sube en su propia ventana encima de la hoja
 *   (`LookupPopup`, F7), con anterior, siguiente y cerrar.
 *
 * La hoja se acomoda sola:
 * - al buscar, baja y se cierra el teclado, para ver el globo girar con su
 *   radar mientras busca;
 * - al llegar un resultado o un aviso, sube a la mitad para mostrarlo (si la
 *   persona la tenía hasta arriba, se queda);
 * - al tocar una consulta del historial o «Ver todos en el mapa», queda a la
 *   mitad para ver el globo arriba.
 *
 * Aquí corre el seguimiento de las consultas (`useLookupPolling`), como en
 * `LocatePanel`: solo uno de los dos está montado. Sigue corriendo aunque se
 * vea otra sección (`active` en falso): la hoja no se dibuja, pero los
 * resultados y sus avisos llegan.
 *
 * No hace: no mueve el globo por su cuenta (`useLookups` y los resultados).
 */
import { useEffect, useState } from 'react';

import { useLookupPolling } from '../../hooks/useLookups';
import { useSessionStore } from '../../store/session';
import { TEXTS } from '../../ui/texts';
import { PhoneSheet, type SheetSnap } from '../Explore/PhoneSheet';
import { LookupForm } from './LookupForm';
import { LookupPopup } from './LookupPopup';
import { PendingLookups, RunningSummary } from './PendingLookups';
import { SelectedList } from './SelectedList';
import { SessionHistory } from './SessionHistory';

interface LocateSheetProps {
  /** Si «Localizar» está a la vista; si no, la hoja no se dibuja. */
  active: boolean;
  /** Cuántos píxeles tapa la hoja: el globo centra sus vuelos arriba de ella. */
  onCoverChange: (px: number) => void;
}

/** Cierra el teclado del teléfono (quita el foco del campo). */
function closeKeyboard(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

export function LocateSheet({ active, onCoverChange }: LocateSheetProps) {
  useLookupPolling();
  const [snap, setSnap] = useState<SheetSnap>('peek');
  // Lo que tapan la hoja y la ventana de la ficha (que sube encima de ella):
  // el globo centra sus vuelos arriba de la más alta.
  const [sheetCover, setSheetCover] = useState(0);
  const [popupCover, setPopupCover] = useState(0);
  useEffect(() => {
    onCoverChange(Math.max(sheetCover, popupCover));
  }, [sheetCover, popupCover, onCoverChange]);

  // Cuántas cosas han llegado (resultados y avisos): si crece, la hoja sube.
  // Con `arrived` y no con el largo de la sesión: este deja de crecer en el
  // tope y también crece al abrir consultas del historial.
  const arrivals = useSessionStore(
    (s) => s.arrived + s.pending.filter((item) => item.outcome !== null).length,
  );
  const [seenArrivals, setSeenArrivals] = useState(arrivals);
  if (arrivals !== seenArrivals) {
    setSeenArrivals(arrivals);
    if (arrivals > seenArrivals && snap === 'peek') setSnap('half');
  }

  if (!active) return null;
  return (
    <>
      <PhoneSheet
        label={TEXTS.sheetLabel}
        snap={snap}
        onSnapChange={setSnap}
        onCoverChange={setSheetCover}
        header={
          <>
            <LookupForm
              onSubmitted={() => {
                closeKeyboard();
                setSnap('peek');
              }}
            />
            <RunningSummary />
          </>
        }
      >
        <PendingLookups />
        <SelectedList />
        <SessionHistory
          onFocus={() => {
            setSnap('half');
          }}
        />
      </PhoneSheet>
      {/* Fuera de la hoja: se ve aunque la hoja esté abajo. */}
      <LookupPopup layout="sheet" active={active} onCoverChange={setPopupCover} />
    </>
  );
}
