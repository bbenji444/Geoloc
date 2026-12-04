"""Los logos de Telcel y Altán en el PDF y en el HTML del reporte (ADR-0005).

Benji, 03/12/2026: los logos que ya salen en la interfaz en lugar del nombre
de la compañía, también en los reportes. Los SVG de ``logos/`` son copia
exacta de ``frontend/src/assets/operators/`` tal como quedaron en el commit
1532b53 (Telcel en blanco, para su pastilla azul; Altán en rojo). Su origen
y cómo se vectorizaron están en el README de esa carpeta del frontend y en
el de este paquete; una prueba revisa sus huellas SHA-256.

Los dos reportes los llevan como ``data:image/svg+xml;base64``:

- el PDF (WeasyPrint) los dibuja como vectores: se ven nítidos a cualquier
  zoom y al imprimir;
- el HTML los muestra sin pedir nada afuera; su CSP ya permite
  ``img-src data:``, así que no hubo que abrirla más.

El nombre no se pierde: en el PDF va como texto transparente encima del logo
(se puede buscar, seleccionar y copiar) y en el HTML como texto oculto a la
vista que sí lee el lector de pantalla, encuentra Ctrl+F y se copia.

Aquí también está el logo de Oráculo del encabezado del HTML y de la banda
de cada hoja del PDF (``oraculo_icon_uri``), que se incrusta igual.

No hace: no dibuja la pastilla (eso es CSS de cada reporte) ni decide qué
compañía respondió.
"""

import base64
from functools import cache
from pathlib import Path

from app.domain.lookup import LookupSource

LOGOS_DIR = Path(__file__).parent / "logos"
# Un logo por compañía; una fuente sin logo se escribe con su nombre.
LOGO_FILES = {LookupSource.A: "telcel.svg", LookupSource.B: "altan.svg"}
SVG_DATA_PREFIX = "data:image/svg+xml;base64,"
# El logo de Oráculo core (oraculo_icon_uri).
ORACULO_ICON = "oraculo-icon.svg"


@cache
def _encoded(source: LookupSource) -> str:
    content = (LOGOS_DIR / LOGO_FILES[source]).read_bytes()
    return SVG_DATA_PREFIX + base64.b64encode(content).decode("ascii")


def logo_uri(value: LookupSource | str) -> str | None:
    """El logo de la compañía como ``data:`` (se lee del disco una sola vez).

    Args:
        value: La fuente (``LookupSource`` o su valor, «fuente_a»).

    Returns:
        ``data:image/svg+xml;base64,…``, o ``None`` si la fuente no tiene logo.

    Example:
        >>> logo_uri("fuente_a").startswith(SVG_DATA_PREFIX)
        True
    """
    try:
        source = LookupSource(value)
    except ValueError:
        return None
    if source not in LOGO_FILES:
        return None
    return _encoded(source)


def logo_uris() -> dict[str, str]:
    """Los logos por valor de fuente («fuente_a»), para el JSON del HTML."""
    return {source.value: _encoded(source) for source in LOGO_FILES}


@cache
def oraculo_icon_uri() -> str:
    """El logo de Oráculo del HTML y del PDF, como ``data:`` (Benji, 03/12/2026).

    Es ``logos/oraculo-icon.svg``, copia exacta de
    ``frontend/src/assets/brand/oraculo-icon.svg`` (el de Oráculo core que usa
    el encabezado del sistema). El HTML lo pone en su encabezado y el PDF en
    la banda de cada hoja. Va en el mismo módulo que los de las compañías
    porque se lee y se incrusta igual.

    Returns:
        ``data:image/svg+xml;base64,…``.
    """
    content = (LOGOS_DIR / ORACULO_ICON).read_bytes()
    return SVG_DATA_PREFIX + base64.b64encode(content).decode("ascii")
