"""Ficha del equipo por IMEI: qué teléfono es, cómo se ve y qué trae.

Al tocar el IMEI en una ficha, el analista ve la foto del teléfono y sus
características (Benji, 01/12/2026). Aquí viven las reglas que no dependen de
internet ni de la base (ADR-0004):

- del IMEI **solo se usa el TAC** (los primeros 8 dígitos), que dice marca y
  modelo y es el mismo para millones de equipos. El IMEI completo nunca sale
  del servidor ni se guarda en la caché;
- la ficha (``DeviceProfile``) se guarda por TAC y se vuelve a pedir a
  internet solo cuando ya es vieja (``CachePolicy``);
- los nombres de las listas TAC llegan en mayúsculas («SAMSUNG GALAXY S25
  ULTRA»); ``display_name`` los deja legibles.

No hace: no descarga nada (``adapters/devices``) ni guarda nada
(``adapters/persistence/device_repository.py``).
"""

import re
from dataclasses import dataclass
from datetime import datetime, timedelta

from app.domain.errors import InvalidRequestError, NotFoundError, ServiceUnavailableError

# Un TAC son 8 dígitos (3GPP TS 23.003, sección 6.2.1).
TAC_LENGTH = 8
# Largo aceptado del IMEI ya sin espacios ni guiones: 15 dígitos (IMEI con su
# dígito verificador), 14 (sin él, como lo reportan algunas redes) o 16
# (IMEISV, con versión de software). Los tres empiezan con el TAC.
_IMEI_LENGTHS = frozenset({14, 15, 16})
# Lo que se quita antes de revisar: quien copia un IMEI de una etiqueta suele
# traer espacios, guiones, diagonales o puntos.
_IMEI_SEPARATORS = re.compile(r"[\s\-/.]")
_DIGITS = re.compile(r"[0-9]+")

_INVALID_IMEI = "El IMEI debe tener 15 dígitos (se aceptan 14 o 16)."

# Palabras que se escriben siempre en mayúsculas o con su forma de marca; el
# resto de las palabras sin dígitos se escribe «Así».
_KEEP_UPPER = frozenset(
    {"ZTE", "LG", "TCL", "HTC", "HMD", "BLU", "OPPO", "LTE", "FE", "SE", "XL", "NFC", "TV", "II"}
)
_BRAND_SPELLING = {"IPHONE": "iPhone", "IPAD": "iPad", "IPOD": "iPod", "VIVO": "vivo"}


class InvalidImeiError(InvalidRequestError):
    """El IMEI no tiene la forma de un IMEI (responde 422)."""

    code = "invalid_imei"


class DeviceCatalogUnavailableError(ServiceUnavailableError):
    """No se pudo bajar de internet lo que hacía falta (responde 503).

    Lo lanzan los adaptadores cuando la fuente no responde a tiempo, responde
    con error o algo que no se entiende. Si ya se sabe la marca y el modelo,
    el caso de uso no la deja llegar a la pantalla: muestra la ficha a medias.
    """

    code = "device_catalog_unavailable"


class DeviceImageNotFoundError(NotFoundError):
    """No hay foto guardada con ese id (responde 404)."""

    code = "device_image_not_found"


def tac_of(imei: str) -> str:
    """El TAC (los primeros 8 dígitos) de un IMEI escrito por el analista.

    Args:
        imei: El IMEI tal como viene de la ficha; puede traer espacios,
            guiones o puntos.

    Returns:
        Los 8 dígitos del TAC.

    Raises:
        InvalidRequestError: Si, sin separadores, no son 14, 15 o 16 dígitos.

    Example:
        >>> tac_of("35-194922-123456-7")
        '35194922'
    """
    digits = _IMEI_SEPARATORS.sub("", imei)
    if not _DIGITS.fullmatch(digits) or len(digits) not in _IMEI_LENGTHS:
        raise InvalidImeiError(_INVALID_IMEI)
    return digits[:TAC_LENGTH]


def is_tac(value: str) -> bool:
    """Si un texto es un TAC bien formado (8 dígitos)."""
    return len(value) == TAC_LENGTH and _DIGITS.fullmatch(value) is not None


def display_name(text: str) -> str:
    """Un nombre de las listas TAC, legible.

    Las listas escriben todo en mayúsculas. Se pasa cada palabra a «Así»,
    salvo las que llevan dígitos (``S25``, ``5G``), las siglas conocidas y
    las marcas con su forma propia (``iPhone``). Si el texto ya trae
    minúsculas, se respeta tal cual.

    Args:
        text: El nombre como viene en la lista.

    Returns:
        El nombre para mostrar.

    Example:
        >>> display_name("SAMSUNG GALAXY S25 ULTRA")
        'Samsung Galaxy S25 Ultra'
        >>> display_name("APPLE IPHONE 13")
        'Apple iPhone 13'
    """
    cleaned = " ".join(text.split())
    if cleaned != cleaned.upper():
        return cleaned
    return " ".join(_word(word) for word in cleaned.split(" "))


def _word(word: str) -> str:
    if word in _BRAND_SPELLING:
        return _BRAND_SPELLING[word]
    if word in _KEEP_UPPER or any(char.isdigit() for char in word):
        return word
    return word.capitalize()


@dataclass(frozen=True, slots=True)
class TacEntry:
    """Un TAC de las listas públicas: de qué marca y modelo es.

    Attributes:
        tac: Los 8 dígitos.
        brand: La marca como viene en la lista («SAMSUNG»).
        name: El nombre comercial («SAMSUNG GALAXY S25 ULTRA»).
        model_code: La clave del fabricante («SM-S938B»), si la trae.
        year: Año de salida, si lo trae.
        variant: Lo demás que dice la lista («Global Model», «China Model»).
        source: De qué lista salió (para dar el crédito).
    """

    tac: str
    brand: str
    name: str
    model_code: str | None = None
    year: int | None = None
    variant: str | None = None
    source: str = ""


@dataclass(frozen=True, slots=True)
class SpecItem:
    """Una característica: «Pantalla» → «6.9 in, 3120 × 1440».

    Attributes:
        label: El nombre en español.
        value: El valor como lo da la fuente (puede venir en inglés).
    """

    label: str
    value: str


@dataclass(frozen=True, slots=True)
class SpecSection:
    """Un grupo de características («Cámaras», «Batería»…).

    Attributes:
        title: El nombre del grupo.
        items: Sus características, en el orden en que se leen.
    """

    title: str
    items: tuple[SpecItem, ...]


@dataclass(frozen=True, slots=True)
class SourceRef:
    """De dónde salió un dato, para dar el crédito.

    Attributes:
        name: El nombre de la fuente («Wikipedia»).
        url: La página de donde salió, si hay una.
    """

    name: str
    url: str | None = None


@dataclass(frozen=True, slots=True)
class ImageCredit:
    """Autor y licencia de la foto (las de Wikimedia Commons lo exigen).

    Attributes:
        author: Quién la tomó, en texto.
        license: La licencia corta («CC BY-SA 4.0»).
        url: La página de la foto en Commons.
    """

    author: str | None = None
    license: str | None = None
    url: str | None = None


@dataclass(frozen=True, slots=True)
class DeviceImage:
    """La foto ya descargada, lista para guardarla y servirla.

    Attributes:
        content: Los bytes de la imagen.
        media_type: Su tipo (``image/jpeg``, ``image/png``, ``image/webp``).
    """

    content: bytes
    media_type: str


@dataclass(frozen=True, slots=True)
class DeviceDetails:
    """Lo que el catálogo de internet sabe de un modelo.

    Attributes:
        title: El nombre del modelo según la fuente (mejor escrito que el
            de la lista TAC), si lo encontró.
        sections: Las características por grupo.
        sources: Las páginas de donde salieron.
        image_url: De dónde bajar la foto (solo Wikimedia), si hay una.
        image_credit: Autor y licencia de esa foto.
    """

    title: str | None
    sections: tuple[SpecSection, ...] = ()
    sources: tuple[SourceRef, ...] = ()
    image_url: str | None = None
    image_credit: ImageCredit | None = None


@dataclass(frozen=True, slots=True)
class DeviceProfile:
    """La ficha del equipo que ve el analista, guardada por TAC.

    Attributes:
        tac: Los 8 dígitos (nunca el IMEI completo).
        found: Si el TAC está en las listas públicas.
        fetched_at: Cuándo se armó (UTC).
        brand: La marca, legible.
        name: El modelo, legible.
        model_code: La clave del fabricante.
        year: Año de salida.
        variant: Variante según la lista TAC («Global Model»).
        sections: Las características por grupo.
        sources: De dónde salió cada dato.
        image_credit: Autor y licencia de la foto, si hay foto.
        has_image: Si hay foto guardada.
        complete: ``False`` si el catálogo de internet no respondió y la
            ficha solo trae lo de la lista TAC. No se guarda: la siguiente
            consulta vuelve a intentar.
        profile_id: El id en la caché (el de la foto); ``None`` si no se guardó.
    """

    tac: str
    found: bool
    fetched_at: datetime
    brand: str | None = None
    name: str | None = None
    model_code: str | None = None
    year: int | None = None
    variant: str | None = None
    sections: tuple[SpecSection, ...] = ()
    sources: tuple[SourceRef, ...] = ()
    image_credit: ImageCredit | None = None
    has_image: bool = False
    complete: bool = True
    profile_id: int | None = None


@dataclass(frozen=True, slots=True)
class CachePolicy:
    """Cuándo una ficha guardada ya es vieja y se vuelve a pedir a internet.

    Attributes:
        keep_found: Cuánto vale una ficha con características (un modelo no
            cambia; solo se refresca por si la fuente mejoró).
        keep_partial: Cuánto vale una ficha sin características o un TAC que
            no está en las listas (puede aparecer en la siguiente versión).
    """

    keep_found: timedelta
    keep_partial: timedelta

    def is_fresh(
        self, profile: DeviceProfile, now: datetime, list_loaded_at: datetime | None = None
    ) -> bool:
        """Si la ficha guardada todavía sirve.

        Args:
            profile: La ficha de la caché.
            now: La hora actual (UTC).
            list_loaded_at: Cuándo se cargó la lista TAC. Un TAC que no estaba
                se vuelve a buscar si la lista se cargó después de la ficha.

        Returns:
            ``True`` si se puede responder sin ir a internet.
        """
        age = now - profile.fetched_at
        if not profile.complete:
            return False
        if not profile.found:
            newer_list = list_loaded_at is not None and list_loaded_at > profile.fetched_at
            return not newer_list and age < self.keep_partial
        if not profile.sections:
            return age < self.keep_partial
        return age < self.keep_found


def profile_from(  # noqa: PLR0913 — lo que junta la ficha, por nombre (*)
    entry: TacEntry,
    details: DeviceDetails | None,
    *,
    fetched_at: datetime,
    has_image: bool,
    complete: bool,
    list_source: SourceRef,
) -> DeviceProfile:
    """Junta lo de la lista TAC y lo del catálogo en la ficha.

    Args:
        entry: El TAC en la lista.
        details: Lo que dio el catálogo; ``None`` si no conoce el modelo o no
            respondió.
        fetched_at: Cuándo (UTC).
        has_image: Si se pudo bajar la foto.
        complete: Si el catálogo respondió (aunque no conociera el modelo).
        list_source: El crédito de la lista TAC.

    Returns:
        La ficha lista para guardarla.
    """
    title = details.title if details and details.title else None
    return DeviceProfile(
        tac=entry.tac,
        found=True,
        fetched_at=fetched_at,
        brand=display_name(entry.brand),
        name=title or display_name(entry.name),
        model_code=entry.model_code,
        year=entry.year,
        variant=entry.variant,
        sections=details.sections if details else (),
        sources=(list_source, *(details.sources if details else ())),
        image_credit=details.image_credit if details and has_image else None,
        has_image=has_image,
        complete=complete,
    )
