/**
 * El selector de compañía (Telcel · Altán) con sus logos, para «Localizar»,
 * «Automáticas» y «Seguir este número» de Casos.
 *
 * Es el `HudSegmented` de siempre: cada botón lleva `aria-pressed` y su
 * nombre accesible es el `alt` del logo («Telcel», «Altán»), así que el
 * lector de pantalla y las pruebas lo encuentran igual que cuando era texto.
 *
 * No hace: no guarda la compañía elegida (la recibe y avisa con `onChange`).
 */
import { LOOKUP_SOURCES, type LookupSource } from '../../services/lookups';
import { TEXTS } from '../../ui/texts';
import { CarrierLogo } from './CarrierLogo';
import { HudSegmented } from './HudSegmented';

interface CarrierPickerProps {
  value: LookupSource;
  onChange: (value: LookupSource) => void;
}

/**
 * Pinta los botones de las compañías con su logo.
 *
 * Args:
 *   value: La compañía elegida.
 *   onChange: Se llama con la que se toca.
 *
 * Returns:
 *   El grupo de botones «Compañía».
 */
export function CarrierPicker({ value, onChange }: CarrierPickerProps) {
  return (
    <HudSegmented
      label={TEXTS.sourceLabel}
      options={LOOKUP_SOURCES}
      value={value}
      onChange={onChange}
      renderOption={(option) => <CarrierLogo source={option.value} />}
    />
  );
}
