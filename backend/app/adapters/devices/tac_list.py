"""La lista pública de TAC: de qué marca y modelo es cada TAC (ADR-0004).

Fuente: el archivo ``tac_full.csv`` del proyecto *tac-database* (licencia MIT;
unos 275 000 TAC hasta 2025, que junta la base de Osmocom, listas públicas de
operadores y contribuciones). Se baja **completo**, una vez, y se guarda en
la base: así ningún TAC sale a internet para saber la marca y el modelo.
La dirección va en ``DEVICE_TAC_LIST_URL``.

Formato (revisado el 01/12/2026 con el archivo real)::

    Brand,TAC,SPECS
    SAMSUNG,35194922,"SAMSUNG GALAXY S25 ULTRA, Samsung SM-S938B, SM-S938B, 2025"
    ALCATEL,1485800,"ALCATEL, ALCATEL A5 LED"
    OLD_PHONES,,

- ``TAC`` perdió los ceros a la izquierda (``1485800`` es ``01485800``);
- ``SPECS`` son partes separadas por comas: el nombre comercial (o solo la
  marca, y entonces el nombre es la parte siguiente), la clave del
  fabricante y, al final, el año, a veces pegado a la clave
  (``Motorola XT2553-12025`` = ``XT2553-1`` + 2025);
- hay renglones de sección sin TAC (``OLD_PHONES,,``) que se saltan.

No hace: no guarda nada (``PostgresTacDirectory``) ni busca TAC uno por uno.
"""

import csv
import io
import re

from app.adapters.devices.http import CatalogHttp
from app.domain.devices import (
    TAC_LENGTH,
    DeviceCatalogUnavailableError,
    SourceRef,
    TacEntry,
    is_tac,
)

# El archivo pesaba 12.5 MB el 01/12/2026; con 64 MB hay margen para que
# crezca sin dejar que una respuesta rara llene la memoria.
MAX_LIST_BYTES = 64 * 1024 * 1024
LIST_NAME = "Lista TAC (tac-database, MIT)"
# Años con sentido para un teléfono: el primer GSM comercial es de 1991.
_YEAR = re.compile(r"(?P<year>(?:199[1-9]|20[0-4]\d))$")
# Una clave de fabricante lleva letras y dígitos y al menos 4 caracteres
# («SM-S938B», «A2633», «XT2553-1»); «13» o «N/A» no lo son.
_MIN_CODE_CHARS = 4
# Lo que la lista pone cuando no sabe algo; no es una variante (la ficha
# del iPhone 17 Pro mostraba «Variante N/A», 02/12/2026). En mayúsculas.
_BLANKS = frozenset({"N/A", "NA", "-", "UNKNOWN"})
_EXPECTED_HEADER = ("Brand", "TAC", "SPECS")
_CELLS = len(_EXPECTED_HEADER)
_BOM = "\N{ZERO WIDTH NO-BREAK SPACE}"
# Los TAC que empiezan con 0 llegan sin ese 0 (o sin dos: «00…» de los
# primeros GSM); en el archivo del 01/12/2026 ninguno perdió más.
_MAX_LOST_ZEROS = 2

_BAD_LIST = "La lista pública de TAC no tiene el formato esperado."


class TacDatabaseList:
    """``TacListPort`` sobre el CSV de *tac-database*.

    Args:
        http: El cliente educado de las fuentes públicas.
        url: La dirección del CSV (``DEVICE_TAC_LIST_URL``).
        page_url: La página del proyecto, para el crédito.
    """

    def __init__(self, http: CatalogHttp, url: str, page_url: str) -> None:
        self._http = http
        self._url = url
        self._credit = SourceRef(LIST_NAME, page_url)

    @property
    def credit(self) -> SourceRef:
        """Ver ``TacListPort.credit``."""
        return self._credit

    async def download(self) -> list[TacEntry]:
        """Ver ``TacListPort.download``."""
        content, _ = await self._http.get_bytes(self._url, max_bytes=MAX_LIST_BYTES)
        return parse_tac_csv(content.decode("utf-8", errors="replace"))


def parse_tac_csv(text: str) -> list[TacEntry]:
    """Lee el CSV completo.

    Args:
        text: El contenido del archivo.

    Returns:
        Un renglón por TAC; si un TAC se repite, gana el primero.

    Raises:
        DeviceCatalogUnavailableError: Si el encabezado no es el esperado.
    """
    rows = csv.reader(io.StringIO(text))
    header = next(rows, None)
    # El archivo podría traer la marca BOM de UTF-8 al principio.
    cells = tuple(cell.strip().lstrip(_BOM) for cell in (header or [])[:_CELLS])
    if cells != _EXPECTED_HEADER:
        raise DeviceCatalogUnavailableError(_BAD_LIST)
    entries: dict[str, TacEntry] = {}
    for row in rows:
        entry = parse_row(row)
        if entry is not None and entry.tac not in entries:
            entries[entry.tac] = entry
    return list(entries.values())


def parse_row(row: list[str]) -> TacEntry | None:
    """Un renglón del CSV.

    Args:
        row: ``[marca, tac, specs]``.

    Returns:
        El TAC con su marca y modelo, o ``None`` si el renglón no es un TAC.

    Example:
        ``["APPLE", "35104463", "APPLE IPHONE 13, Apple iPhone 13, A2633, 2021"]``
        da el nombre ``APPLE IPHONE 13``, la clave ``A2633`` y el año 2021.
    """
    if len(row) < _CELLS:
        return None
    brand, raw_tac, specs = (cell.strip() for cell in row[:_CELLS])
    # Solo se rellenan los que perdieron uno o dos ceros: un «123» no es un TAC.
    fillable = raw_tac.isdigit() and len(raw_tac) >= TAC_LENGTH - _MAX_LOST_ZEROS
    tac = raw_tac.zfill(TAC_LENGTH) if fillable else raw_tac
    parts = [
        part.strip()
        for part in specs.split(",")
        if part.strip() and part.strip().upper() not in _BLANKS
    ]
    if not is_tac(tac) or not brand or not parts:
        return None
    year = None
    last = _YEAR.search(parts[-1])
    if last:
        year = int(last.group("year"))
        rest = parts[-1][: last.start()].strip()
        parts = [*parts[:-1], rest] if rest else parts[:-1]
    if not parts:
        return None
    name_index = 1 if len(parts) > 1 and parts[0].upper() == brand.upper() else 0
    name = parts[name_index]
    others = parts[name_index + 1 :]
    code_index = next((i for i, part in enumerate(others) if _model_code(part)), None)
    model_code = _model_code(others[code_index]) if code_index is not None else None
    notes = [
        part
        for i, part in enumerate(others)
        if i != code_index and part != model_code and not _same_device(part, name)
    ]
    # Algunos renglones ponen primero marca y clave («HUAWEI TLR-AL00») y el
    # nombre comercial después («Huawei nova 14»): se prefiere el comercial.
    if model_code and notes and name.split()[-1].upper() == model_code.upper():
        name = notes.pop(0)
    return TacEntry(
        tac=tac,
        brand=brand,
        name=name,
        model_code=model_code,
        year=year,
        variant=", ".join(notes) or None,
        source=LIST_NAME,
    )


def _model_code(part: str) -> str | None:
    """La clave del fabricante dentro de una parte («Samsung SM-S938B» → «SM-S938B»)."""
    token = part.rsplit(maxsplit=1)[-1]
    has_letter = any(char.isalpha() for char in token)
    has_digit = any(char.isdigit() for char in token)
    if has_letter and has_digit and len(token) >= _MIN_CODE_CHARS:
        return token
    return None


def _same_device(part: str, name: str) -> bool:
    """Si una parte solo repite el nombre («Apple iPhone 13» junto a «APPLE IPHONE 13»)."""
    return part.upper() == name.upper() or name.upper().endswith(part.upper())
