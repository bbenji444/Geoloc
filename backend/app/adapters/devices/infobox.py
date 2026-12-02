"""Las características de un teléfono, leídas del cuadro de Wikipedia (ADR-0004).

El artículo de Wikipedia de un teléfono abre con un cuadro («Infobox mobile
phone») con pantalla, procesador, memoria, cámaras, batería, redes… Aquí se
lee el HTML de ese cuadro (el que devuelve ``action=parse``) y se ordena en
grupos con nombres en español. Los valores quedan como los escribió
Wikipedia (en inglés).

Un mismo artículo suele cubrir toda una serie («Samsung Galaxy S25» trae el
S25, el S25+ y el S25 Ultra) y separa los valores con encabezados en negrita
(«**S25 Ultra**: 5000 mAh»). Si un encabezado nombra al modelo buscado, se
quedan solo sus renglones (y los que valen para todos); si ninguno lo nombra,
se deja el valor completo, con sus encabezados.

Formato revisado el 01/12/2026 con el artículo real (``tests/fixtures/
devices/wikipedia_parse_s25.json``).

No hace: no baja nada (``wikimedia.py``) ni traduce los valores.
"""

import re
from dataclasses import dataclass, field
from html.parser import HTMLParser

from app.domain.devices import SpecItem, SpecSection

# Más que esto ya no es una característica sino un párrafo; se corta.
MAX_VALUE_CHARS = 600
_ELLIPSIS = "…"

# Grupos en el orden en que se leen en la ficha.
GENERAL = "General"
DISPLAY = "Pantalla"
CHIP = "Procesador"
MEMORY = "Memoria"
CAMERAS = "Cámaras"
BATTERY = "Batería"
NETWORK = "Red y conectividad"
SOFTWARE = "Sistema"
OTHER = "Sensores y sonido"
SECTION_ORDER = (GENERAL, DISPLAY, CHIP, MEMORY, CAMERAS, BATTERY, NETWORK, SOFTWARE, OTHER)

# Renglón del cuadro (en minúsculas) → (grupo, nombre en español). Los que
# no están aquí (marca, sitio web, referencias…) no se muestran.
LABELS: dict[str, tuple[str, str]] = {
    "manufacturer": (GENERAL, "Fabricante"),
    "series": (GENERAL, "Serie"),
    "type": (GENERAL, "Tipo"),
    "form factor": (GENERAL, "Formato"),
    "first released": (GENERAL, "Lanzamiento"),
    "discontinued": (GENERAL, "Descontinuado"),
    "dimensions": (GENERAL, "Dimensiones"),
    "weight": (GENERAL, "Peso"),
    "mass": (GENERAL, "Peso"),
    "colors": (GENERAL, "Colores"),
    "colours": (GENERAL, "Colores"),
    "water resistance": (GENERAL, "Resistencia al agua"),
    "made in": (GENERAL, "Fabricado en"),
    "predecessor": (GENERAL, "Modelo anterior"),
    "successor": (GENERAL, "Modelo siguiente"),
    "display": (DISPLAY, "Pantalla"),
    "external display": (DISPLAY, "Pantalla externa"),
    "secondary display": (DISPLAY, "Pantalla secundaria"),
    "system-on-chip": (CHIP, "Chip"),
    "system on chip": (CHIP, "Chip"),
    "soc": (CHIP, "Chip"),
    "chipset": (CHIP, "Chip"),
    "cpu": (CHIP, "CPU"),
    "gpu": (CHIP, "GPU"),
    "memory": (MEMORY, "RAM"),
    "storage": (MEMORY, "Almacenamiento"),
    "removable storage": (MEMORY, "Memoria expandible"),
    "rear camera": (CAMERAS, "Trasera"),
    "front camera": (CAMERAS, "Frontal"),
    "camera": (CAMERAS, "Cámara"),
    "battery": (BATTERY, "Batería"),
    "charging": (BATTERY, "Carga"),
    "compatible networks": (NETWORK, "Redes"),
    "networks": (NETWORK, "Redes"),
    "modem": (NETWORK, "Módem"),
    "sim": (NETWORK, "SIM"),
    "connectivity": (NETWORK, "Conectividad"),
    "operating system": (SOFTWARE, "Sistema operativo"),
    "data inputs": (OTHER, "Sensores y entradas"),
    "sound": (OTHER, "Sonido"),
}

# Etiquetas que cortan un renglón aunque no haya <br>, al abrir y al cerrar:
# en el cuadro del iPhone 17 Pro, «NVMe» va justo después de la lista de
# capacidades (</ul></div>NVMe) y sin el corte al cerrar salía pegado al
# último elemento («2 TB (Pro Max only)NVMe»).
_BLOCK_TAGS = frozenset({"br", "li", "p", "div", "tr", "ul", "ol", "dl", "dt", "dd"})
# Lo que se salta: notas al pie, estilos y lo que Wikipedia esconde («hace 21
# meses», la fecha en formato máquina).
_SKIPPED_TAGS = frozenset({"sup", "style", "script"})
_VOID_TAGS = frozenset({"br", "img", "hr", "wbr", "meta", "link", "input"})
_SEPARATORS = re.compile(r"\s*(?:,|&|/|\band\b)\s*")
# Cualquier espacio de Unicode (incluidos el duro, el fino y el «eme» que
# Wikipedia pone en las muestras de color) y los saltos de línea del propio
# HTML valen un espacio: los renglones solo los cortan las etiquetas.
_SPACES = re.compile(r"\s+")


@dataclass
class _Segment:
    text: str
    bold: bool


@dataclass
class _Row:
    label: str = ""
    lines: list[list[_Segment]] = field(default_factory=lambda: [[]])


class _InfoboxParser(HTMLParser):
    """Junta los renglones (etiqueta y valor) del primer cuadro ``infobox``."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[_Row] = []
        self._table_depth = 0
        self._done = False
        self._cell: str | None = None
        self._row: _Row | None = None
        self._bold = 0
        # Pila de etiquetas abiertas: True si esa etiqueta empezó a saltar.
        self._stack: list[tuple[str, bool]] = []
        self._skip = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._done:
            return
        values = dict(attrs)
        classes = (values.get("class") or "").split()
        if tag == "table":
            if self._table_depth or "infobox" in classes:
                self._table_depth += 1
            return
        if not self._table_depth:
            return
        if tag not in _VOID_TAGS:
            skipping = self._starts_skip(tag, classes, values.get("style") or "")
            self._stack.append((tag, skipping))
            self._skip += skipping
        if self._skip:
            return
        self._cell_start(tag, classes)

    def _starts_skip(self, tag: str, classes: list[str], style: str) -> bool:
        hidden = "display:none" in style.replace(" ", "")
        return tag in _SKIPPED_TAGS or hidden or "noprint" in classes or "reference" in classes

    def _cell_start(self, tag: str, classes: list[str]) -> None:
        if tag == "tr":
            self._row = _Row()
            self.rows.append(self._row)
        elif tag == "th" and "infobox-label" in classes:
            self._cell = "label"
        elif tag == "td" and "infobox-data" in classes:
            self._cell = "data"
        elif tag == "b":
            self._bold += 1
        elif tag in _BLOCK_TAGS:
            self._new_line()

    def _new_line(self) -> None:
        if self._cell == "data" and self._row is not None:
            self._row.lines.append([])

    def handle_endtag(self, tag: str) -> None:
        if self._done or not self._table_depth:
            return
        if tag == "table":
            self._table_depth -= 1
            # Solo el primer cuadro: los de más abajo son de otras cosas.
            self._done = self._table_depth == 0
            return
        if tag in _VOID_TAGS:
            # «<br />» llega como apertura y cierre; no está en la pila y
            # su corte de renglón ya se hizo al abrir.
            return
        while self._stack:
            open_tag, skipping = self._stack.pop()
            self._skip -= skipping
            if open_tag == tag:
                break
        if tag in {"th", "td"}:
            self._cell = None
        elif tag == "b" and self._bold:
            self._bold -= 1
        elif tag in _BLOCK_TAGS and not self._skip:
            self._new_line()

    def handle_data(self, data: str) -> None:
        if self._done or self._skip or self._row is None or self._cell is None:
            return
        if self._cell == "label":
            self._row.label += data
        else:
            self._row.lines[-1].append(_Segment(data, self._bold > 0))


def _clean(text: str) -> str:
    return _SPACES.sub(" ", text).strip()


@dataclass(frozen=True)
class _Line:
    header: str | None
    text: str


def _split_header(segments: list[_Segment]) -> _Line:
    """Separa «**S25 Ultra**: 5000 mAh» en encabezado y texto."""
    first = next((i for i, segment in enumerate(segments) if segment.text.strip()), None)
    if first is None or not segments[first].bold:
        return _Line(None, _clean("".join(segment.text for segment in segments)))
    bold = _clean(segments[first].text)
    # Los espacios sueltos entre enlaces también cuentan («Qualcomm Snapdragon»).
    rest = _clean("".join(segment.text for segment in segments[first + 1 :]))
    if bold.endswith(":"):
        return _Line(bold.rstrip(":").strip(), rest)
    if rest.startswith(":"):
        return _Line(bold, rest[1:].strip())
    return _Line(None, _clean(f"{bold} {rest}"))


def _norm(text: str) -> str:
    return " ".join(text.lower().replace(" ", " ").split())


def header_applies(header: str, model: str) -> bool | None:
    """Si un encabezado («S25 and S25+», «All except S25 FE») habla del modelo.

    Args:
        header: El encabezado en negrita, sin los dos puntos.
        model: El nombre del modelo buscado («Samsung Galaxy S25 Ultra»).

    Returns:
        ``True`` si lo incluye, ``False`` si nombra otros modelos y ``None``
        si no nombra ninguno (por ejemplo «Original» o «Current»).

    Example:
        >>> header_applies("S25, S25+ and S25 Ultra", "Samsung Galaxy S25 Ultra")
        True
        >>> header_applies("All except S25 FE", "Samsung Galaxy S25 Ultra")
        True
    """
    text = _norm(header)
    target = _norm(model)

    def names(fragment: str) -> list[str]:
        return [name.strip() for name in _SEPARATORS.split(fragment) if name.strip()]

    def mentions(fragment: str) -> bool:
        return any(target == name or target.endswith(f" {name}") for name in names(fragment))

    if text.startswith("all"):
        _, _, excluded = text.partition("except")
        return not mentions(excluded) if excluded else True
    if not any(char.isdigit() for char in text) and not mentions(text):
        # Sin dígitos no parece nombre de modelo («Original:», «Current:»).
        return None
    return mentions(text)


def _value_for(row: _Row, model: str) -> str:
    lines = [_split_header(segments) for segments in row.lines]
    lines = [line for line in lines if line.header or line.text]
    # Cada renglón queda bajo el último encabezado; los de antes del primero
    # («Dynamic LTPO AMOLED 2X, 120 Hz») valen para toda la serie.
    verdicts: list[bool | None] = []
    current: bool | None = True
    for line in lines:
        if line.header is not None:
            current = header_applies(line.header, model)
        verdicts.append(current)
    if any(line.header and verdict for line, verdict in zip(lines, verdicts, strict=True)):
        # Con un encabezado del modelo, lo de otros encabezados (aunque no
        # nombren modelo, como «Current:») se queda fuera.
        kept = [
            line.text
            for line, verdict in zip(lines, verdicts, strict=True)
            if verdict and line.text
        ]
    else:
        kept = [f"{line.header}: {line.text}" if line.header else line.text for line in lines]
    value = "\n".join(text for text in kept if text)
    if len(value) > MAX_VALUE_CHARS:
        value = value[: MAX_VALUE_CHARS - 1].rstrip() + _ELLIPSIS
    return value


def sections_from_infobox(html: str, model: str) -> tuple[SpecSection, ...]:
    """Las características del cuadro de un artículo, por grupo.

    Args:
        html: El HTML de la primera sección del artículo (``action=parse``).
        model: El modelo buscado, para quedarse con sus valores cuando el
            artículo cubre una serie.

    Returns:
        Los grupos con al menos una característica, en ``SECTION_ORDER``.
        Vacío si el artículo no tiene cuadro.
    """
    parser = _InfoboxParser()
    parser.feed(html)
    parser.close()
    grouped: dict[str, list[SpecItem]] = {}
    seen: set[str] = set()
    for row in parser.rows:
        key = _norm(row.label)
        if key not in LABELS:
            continue
        section, label = LABELS[key]
        value = _value_for(row, model)
        if not value or label in seen:
            continue
        seen.add(label)
        grouped.setdefault(section, []).append(SpecItem(label, value))
    return tuple(
        SpecSection(title, tuple(grouped[title])) for title in SECTION_ORDER if title in grouped
    )
