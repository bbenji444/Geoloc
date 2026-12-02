"""Características y foto de un modelo, de Wikimedia (ADR-0004).

Implementa ``DeviceCatalogPort`` con tres APIs públicas, gratuitas y sin
llave, hechas para que otros programas las consulten:

1. **Wikidata** (``wbsearchentities`` y ``wbgetentities``): busca el modelo por
   nombre y da su nombre bien escrito, su foto oficial en Commons (P18) y su
   artículo de Wikipedia en inglés.
2. **Wikipedia en inglés** (``action=parse``): el cuadro del artículo con
   pantalla, procesador, memoria, cámaras, batería, redes… (``infobox.py``).
   Si Wikidata no conoce el modelo, se busca el artículo directamente
   (``list=search``) y solo se acepta uno cuyo título sea el modelo.
3. **Wikimedia Commons** (``prop=imageinfo``): una versión de 640 px de la
   foto, con su autor y licencia (se muestran junto a la foto).

Solo viajan marca y modelo (nunca un IMEI ni un TAC). Respuestas revisadas el
01/12/2026 con el Galaxy S25 Ultra (``tests/fixtures/devices/``).

Por qué no otras fuentes: GSMArena y PhoneDB prohíben reutilizar sus datos
sin permiso (y GSMArena protege su buscador con un CAPTCHA); imei.info solo
da permiso de ver sus páginas, personal y no comercial (ADR-0004).

No hace: no guarda nada ni decide cuándo preguntar (``LookUpDevice``).
"""

import re
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any
from urllib.parse import quote, urlsplit

from app.adapters.devices.http import CatalogHttp
from app.adapters.devices.infobox import sections_from_infobox
from app.domain.devices import (
    DeviceCatalogUnavailableError,
    DeviceDetails,
    DeviceImage,
    ImageCredit,
    SourceRef,
    SpecSection,
    TacEntry,
    display_name,
)

# Ancho de la foto que se pide a Commons: la ficha la muestra a unos 320 px y
# así se ve nítida en pantallas de doble densidad.
IMAGE_WIDTH_PX = 640
# Cuántos resultados revisar en cada búsqueda: el bueno sale entre los
# primeros; más es tráfico de sobra.
_SEARCH_LIMIT = "7"
# Un título de Wikipedia se acepta si cubre al menos esta parte de las
# palabras del modelo («Samsung Galaxy S25» para «… S25 Ultra»: 3 de 4).
_MIN_TITLE_COVERAGE = 0.6
_MIN_TITLE_WORDS = 2
# Lo que dice la descripción de Wikidata de un teléfono o tableta.
_DEVICE_WORDS = ("phone", "smartphone", "mobile", "tablet", "iphone", "device", "teléfono")
_IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
# Las fotos solo se bajan de los servidores de Wikimedia: la dirección viene
# de una respuesta de internet y no debe poder apuntar a otro lado.
_IMAGE_HOST_SUFFIX = ".wikimedia.org"
# «5G»/«4G»/«LTE» al final: Wikipedia suele tener un solo artículo para las
# dos versiones de un modelo.
_NETWORK_SUFFIX = re.compile(r"\s+(?:5G|4G|LTE)$", re.IGNORECASE)
_TITLE_EXTRAS = re.compile(r"\s*\(.*?\)|\bseries\b", re.IGNORECASE)
_WORDS = re.compile(r"[a-z0-9+]+")

_NOT_IMAGE = "El catálogo de equipos no entregó una imagen."
_BAD_IMAGE_URL = "La dirección de la foto no es de Wikimedia."


@dataclass(frozen=True, slots=True)
class WikimediaEndpoints:
    """Las direcciones de las APIs (``DEVICE_WIKIDATA_API_URL`` y compañía).

    Attributes:
        wikidata_api: La API de Wikidata.
        wikipedia_api: La API de Wikipedia en inglés.
        commons_api: La API de Commons.
    """

    wikidata_api: str
    wikipedia_api: str
    commons_api: str

    def wikipedia_page(self, title: str) -> str:
        """La página de un artículo, para el crédito."""
        base = self.wikipedia_api.removesuffix("/w/api.php")
        return f"{base}/wiki/{quote(title.replace(' ', '_'))}"

    def wikidata_page(self, item_id: str) -> str:
        """La página de un elemento de Wikidata, para el crédito."""
        base = self.wikidata_api.removesuffix("/w/api.php")
        return f"{base}/wiki/{item_id}"


@dataclass(frozen=True, slots=True)
class _Item:
    item_id: str
    label: str | None
    image_file: str | None
    article: str | None


class WikimediaCatalog:
    """``DeviceCatalogPort`` sobre Wikidata, Wikipedia y Commons.

    Args:
        http: El cliente educado de las fuentes públicas.
        endpoints: Las direcciones de las APIs.
        max_image_bytes: Tope de tamaño de la foto.
    """

    def __init__(
        self, http: CatalogHttp, endpoints: WikimediaEndpoints, *, max_image_bytes: int
    ) -> None:
        self._http = http
        self._urls = endpoints
        self._max_image_bytes = max_image_bytes

    async def describe(self, entry: TacEntry) -> DeviceDetails | None:
        """Ver ``DeviceCatalogPort.describe``."""
        names = model_names(entry)
        item = await self._find_item(names)
        article = item.article if item else None
        if article is None:
            article = await self._find_article(names)
        if item is None and article is None:
            return None
        sources: list[SourceRef] = []
        sections: tuple[SpecSection, ...] = ()
        if article is not None:
            title, html = await self._lead_html(article)
            sections = sections_from_infobox(html, names[0])
            sources.append(SourceRef("Wikipedia", self._urls.wikipedia_page(title)))
            article = title
        if item is not None:
            sources.append(SourceRef("Wikidata", self._urls.wikidata_page(item.item_id)))
        image_file = item.image_file if item else None
        if image_file is None and article is not None:
            image_file = await self._page_image(article)
        image_url, credit = await self._image_info(image_file) if image_file else (None, None)
        return DeviceDetails(
            title=item.label if item else None,
            sections=sections,
            sources=tuple(sources),
            image_url=image_url,
            image_credit=credit,
        )

    async def fetch_image(self, url: str) -> DeviceImage:
        """Ver ``DeviceCatalogPort.fetch_image``."""
        parts = urlsplit(url)
        host = parts.hostname or ""
        if parts.scheme != "https" or not host.endswith(_IMAGE_HOST_SUFFIX):
            raise DeviceCatalogUnavailableError(_BAD_IMAGE_URL)
        content, kind = await self._http.get_bytes(url, max_bytes=self._max_image_bytes)
        if kind not in _IMAGE_TYPES or not content:
            raise DeviceCatalogUnavailableError(_NOT_IMAGE)
        return DeviceImage(content=content, media_type=kind)

    async def _find_item(self, names: list[str]) -> _Item | None:
        for name in names:
            body = await self._http.get_json(
                self._urls.wikidata_api,
                {
                    "action": "wbsearchentities",
                    "search": name,
                    "language": "en",
                    "uselang": "en",
                    "type": "item",
                    "limit": _SEARCH_LIMIT,
                    "format": "json",
                },
            )
            item_id = pick_item(body, names)
            if item_id:
                return await self._item(item_id)
        return None

    async def _item(self, item_id: str) -> _Item:
        body = await self._http.get_json(
            self._urls.wikidata_api,
            {
                "action": "wbgetentities",
                "ids": item_id,
                "props": "labels|claims|sitelinks",
                "languages": "es|en",
                "sitefilter": "enwiki",
                "format": "json",
            },
        )
        entity = _dig(body, "entities", item_id)
        labels = _dig(entity, "labels")
        label = _dig(labels, "es", "value") or _dig(labels, "en", "value")
        image = _dig(entity, "claims", "P18", 0, "mainsnak", "datavalue", "value")
        article = _dig(entity, "sitelinks", "enwiki", "title")
        return _Item(
            item_id=item_id,
            label=label if isinstance(label, str) else None,
            image_file=image if isinstance(image, str) else None,
            article=article if isinstance(article, str) else None,
        )

    async def _find_article(self, names: list[str]) -> str | None:
        body = await self._http.get_json(
            self._urls.wikipedia_api,
            {
                "action": "query",
                "list": "search",
                "srsearch": names[0],
                "srnamespace": "0",
                "srlimit": _SEARCH_LIMIT,
                "format": "json",
                "formatversion": "2",
            },
        )
        hits = _dig(body, "query", "search") or []
        titles = [hit.get("title") for hit in hits if isinstance(hit, dict)]
        return next(
            (title for title in titles if isinstance(title, str) and title_fits(title, names)),
            None,
        )

    async def _lead_html(self, article: str) -> tuple[str, str]:
        body = await self._http.get_json(
            self._urls.wikipedia_api,
            {
                "action": "parse",
                "page": article,
                "prop": "text",
                "section": "0",
                "redirects": "1",
                "disablelimitreport": "1",
                "disableeditsection": "1",
                "format": "json",
                "formatversion": "2",
            },
        )
        title = _dig(body, "parse", "title")
        html = _dig(body, "parse", "text")
        return (title if isinstance(title, str) else article, html if isinstance(html, str) else "")

    async def _page_image(self, article: str) -> str | None:
        body = await self._http.get_json(
            self._urls.wikipedia_api,
            {
                "action": "query",
                "titles": article,
                "prop": "pageimages",
                "piprop": "name",
                # Solo fotos con licencia libre (no las de «uso justo»).
                "pilicense": "free",
                "redirects": "1",
                "format": "json",
                "formatversion": "2",
            },
        )
        name = _dig(body, "query", "pages", 0, "pageimage")
        return name if isinstance(name, str) else None

    async def _image_info(self, file_name: str) -> tuple[str | None, ImageCredit | None]:
        body = await self._http.get_json(
            self._urls.commons_api,
            {
                "action": "query",
                "titles": f"File:{file_name}",
                "prop": "imageinfo",
                "iiprop": "url|mime|extmetadata",
                "iiurlwidth": str(IMAGE_WIDTH_PX),
                "iiextmetadatafilter": "Artist|LicenseShortName",
                "format": "json",
                "formatversion": "2",
            },
        )
        info = _dig(body, "query", "pages", 0, "imageinfo", 0)
        if not isinstance(info, dict):
            return None, None
        url = info.get("thumburl") or info.get("url")
        artist = _dig(info, "extmetadata", "Artist", "value")
        license_name = _dig(info, "extmetadata", "LicenseShortName", "value")
        page = info.get("descriptionurl")
        credit = ImageCredit(
            author=strip_html(artist) if isinstance(artist, str) else None,
            license=license_name if isinstance(license_name, str) else None,
            url=page if isinstance(page, str) else None,
        )
        return (url if isinstance(url, str) else None), credit


def model_names(entry: TacEntry) -> list[str]:
    """Los nombres con que se busca un modelo, del más exacto al más general.

    Args:
        entry: El TAC en la lista.

    Returns:
        El nombre legible; sin la marca al principio si la trae («iPhone 13»
        para «APPLE IPHONE 13»), y sin «5G»/«4G» al final.

    Example:
        >>> model_names(TacEntry("35104463", "APPLE", "APPLE IPHONE 13"))
        ['Apple iPhone 13', 'iPhone 13']
    """
    full = display_name(entry.name)
    brand = display_name(entry.brand)
    names = [full]
    if full.lower().startswith(f"{brand.lower()} "):
        names.append(full[len(brand) + 1 :])
    for name in list(names):
        shorter = _NETWORK_SUFFIX.sub("", name)
        if shorter != name:
            names.append(shorter)
    return list(dict.fromkeys(names))


def _words(text: str) -> list[str]:
    return _WORDS.findall(text.lower())


def pick_item(body: Any, names: list[str]) -> str | None:
    """El elemento de Wikidata que es el modelo, de entre los resultados.

    Se acepta solo si su nombre (o el alias con que coincidió) es exactamente
    uno de los nombres buscados y su descripción habla de un teléfono, una
    tableta o un dispositivo: «iPhone 13 Pro» no sirve para «iPhone 13».

    Args:
        body: La respuesta de ``wbsearchentities``.
        names: Los nombres buscados (``model_names``).

    Returns:
        El id («Q131860835»), o ``None``.
    """
    wanted = {" ".join(_words(name)) for name in names}
    hits = body.get("search") if isinstance(body, dict) else None
    for hit in hits or []:
        if not isinstance(hit, dict):
            continue
        texts = [hit.get("label"), _dig(hit, "match", "text")]
        same = any(isinstance(text, str) and " ".join(_words(text)) in wanted for text in texts)
        description = str(hit.get("description") or "").lower()
        if same and any(word in description for word in _DEVICE_WORDS):
            item_id = hit.get("id")
            return item_id if isinstance(item_id, str) else None
    return None


def title_fits(title: str, names: list[str]) -> bool:
    """Si un título de Wikipedia es el artículo del modelo (o de su serie).

    Todas sus palabras tienen que estar en el nombre del modelo, tener al
    menos dos, cubrir al menos el 60 % del nombre y traer las palabras con
    dígitos (el número de modelo): «Samsung Galaxy S25» sirve para el S25
    Ultra; «Samsung Galaxy S series» o «Samsung» no.

    Args:
        title: El título del resultado.
        names: Los nombres buscados.

    Returns:
        ``True`` si se acepta.
    """
    words = _words(_TITLE_EXTRAS.sub(" ", title))
    if len(words) < _MIN_TITLE_WORDS:
        return False
    for name in names:
        model = _words(name)
        numbered = {word for word in model if any(char.isdigit() for char in word)}
        if (
            set(words) <= set(model)
            and numbered <= set(words)
            and len(words) / len(model) >= _MIN_TITLE_COVERAGE
        ):
            return True
    return False


class _TextOnly(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def strip_html(html: str) -> str:
    """El texto de un fragmento HTML (el autor de una foto viene como enlace)."""
    parser = _TextOnly()
    parser.feed(html)
    parser.close()
    return " ".join("".join(parser.parts).split())


def _dig(value: Any, *path: str | int) -> Any:
    """Baja por un JSON sin tronar si falta un nivel."""
    for key in path:
        if isinstance(key, int):
            if not isinstance(value, list) or len(value) <= key:
                return None
        elif not isinstance(value, dict):
            return None
        value = value[key] if isinstance(key, int) else value.get(key)
    return value
