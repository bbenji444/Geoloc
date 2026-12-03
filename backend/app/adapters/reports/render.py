"""``ReportDocumentsPort``: el reporte de un caso en PDF y en HTML interactivo (ADR-0005).

Adaptado de ``render.py`` del reporte del monitor (``monitor-noticias@a745797``):
la misma plantilla Jinja con todo el texto escapado, las mismas fuentes
locales y el PDF con WeasyPrint sin acceso a internet. Lo que cambia:

- **PDF:** ``templates/case_report.html.j2`` con ``report.css`` del monitor
  (sin cambios) más ``case-report.css``. El mapa es el SVG de
  ``track_map.py`` y la portada lleva la red de ``cover.py``. «¿Dónde pasó
  más tiempo?» es el mapa de calor de ``track_map.heat_svg`` con los sitios
  de ``dwell.py``.
- **HTML interactivo** (el monitor no tiene uno así): ``interactive.html.j2``
  con su CSS y su script, MapLibre adentro (``vendor/``) y los datos en
  JSON (``interactive.py``). Un solo archivo que se abre sin servidor.

Lo único que entra a la plantilla sin escapar son los SVG (mapa y red, que
se arman aquí solo con cifras y etiquetas propias), el CSS y los scripts del
repositorio, y el JSON ya escapado.

WeasyPrint solo lee archivos locales (las fuentes) y ``data:`` (la foto del
equipo): nunca descarga nada de internet.

No hace: no decide qué va en el reporte (``GenerateReports``).
"""

import base64
from datetime import date
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup
from weasyprint import CSS, HTML
from weasyprint.text.fonts import FontConfiguration
from weasyprint.urls import URLFetcher

from app.adapters.reports.basemap import TileFetcher
from app.adapters.reports.cover import network_svg
from app.adapters.reports.dwell import MAX_DWELL_HOURS, TOP_PLACES, places
from app.adapters.reports.embedded_tiles import embed_tiles
from app.adapters.reports.interactive import (
    classic_script,
    classic_worker,
    embed_fonts,
    inline_safe,
    payload,
    payload_json,
)
from app.adapters.reports.labels import (
    SOURCE_LABEL,
    coords_text,
    distance_text,
    hours_text,
    mexico_datetime,
    mexico_seconds,
    mexico_time,
    phone_text,
    source_name,
    speed_text,
    status_name,
)
from app.adapters.reports.track_map import heat_svg, track_svg
from app.adapters.reports.view import device_title, number_views, subtitle
from app.application.ports.reports import ReportData
from app.domain.cases import TrackSummary
from app.domain.devices import DeviceImage
from app.domain.schedule import format_time

TEMPLATES_DIR = Path(__file__).parent / "templates"
FONTS_DIR = Path(__file__).parent / "fonts"
VENDOR_DIR = Path(__file__).parent / "vendor"
PDF_TEMPLATE = "case_report.html.j2"
HTML_TEMPLATE = "interactive.html.j2"
MONITOR_STYLESHEET = TEMPLATES_DIR / "report.css"
CASE_STYLESHEET = TEMPLATES_DIR / "case-report.css"
WEB_STYLESHEET = TEMPLATES_DIR / "interactive.css"
WEB_SCRIPT = TEMPLATES_DIR / "interactive.js"
MAPLIBRE_MODULE = VENDOR_DIR / "maplibre-gl.mjs"
MAPLIBRE_WORKER = VENDOR_DIR / "maplibre-gl-worker.mjs"
MAPLIBRE_STYLESHEET = VENDOR_DIR / "maplibre-gl.css"
# Con este nombre queda MapLibre en la página (el mismo de su versión UMD).
MAPLIBRE_GLOBAL = "maplibregl"
# Cuántos grupos de características de la ficha caben en el PDF por equipo
# (pantalla, procesador, memoria, cámaras…): más ya no cabe junto a la foto.
MAX_DEVICE_SECTIONS = 6
# WeasyPrint solo lee las fuentes (file:) y la foto del equipo (data:).
_ALLOWED_PROTOCOLS = frozenset({"file", "data"})
_SECONDS_PER_HOUR = 3600


def paragraphs(text: str) -> list[str]:
    """Separa un texto en párrafos por las líneas en blanco (del monitor).

    Args:
        text: Las notas de la carpeta.

    Returns:
        Los párrafos sin espacios sobrantes.
    """
    return [p.strip() for p in text.split("\n\n") if p.strip()]


def span_hours(summary: TrackSummary) -> float | None:
    """Horas entre la primera y la última consulta con coordenadas de un número."""
    if summary.started_at is None or summary.ended_at is None:
        return None
    return (summary.ended_at - summary.started_at).total_seconds() / _SECONDS_PER_HOUR


def data_uri(image: DeviceImage) -> str:
    """La foto del equipo como ``data:`` (WeasyPrint no pide nada afuera)."""
    return f"data:{image.media_type};base64,{base64.b64encode(image.content).decode('ascii')}"


def times_text(times: tuple[int, ...]) -> str:
    """Las horas de un seguimiento («09:00 · 11:00 · 13:00»)."""
    return " · ".join(format_time(minutes) for minutes in times)


def iso_date(value: str) -> str:
    """Una fecha ``AAAA-MM-DD`` como «07/12/2026»."""
    return date.fromisoformat(value).strftime("%d/%m/%Y")


def headline(data: ReportData) -> str:
    """La conclusión de una línea bajo «¿Qué hay en este reporte?»."""
    totals = data.totals
    if totals.points == 0:
        return "Todavía no hay consultas que cuenten para este reporte."
    parts = [
        f"{totals.points} {'consulta' if totals.points == 1 else 'consultas'}",
        f"{totals.located} con ubicación",
    ]
    if totals.located > 1:
        parts.append(f"{distance_text(totals.distance_m)} recorridos en {hours_text(totals.hours)}")
    return ", ".join(parts) + "."


def companies(data: ReportData) -> str:
    """Las compañías que respondieron, en orden fijo («Telcel · Altán»)."""
    used = {point.source for number in data.numbers for point in number.points}
    return " · ".join(label for source, label in SOURCE_LABEL.items() if source in used)


class ReportRenderer:
    """Convierte un ``ReportData`` en PDF o en HTML interactivo."""

    def __init__(self, tiles: TileFetcher | None = None) -> None:
        """Prepara las plantillas y los recursos una sola vez (se reutilizan).

        Args:
            tiles: De dónde bajar las calles del mapa del PDF y del HTML
                (``basemap.HttpTiles``); sin él, el plano táctico solo.
        """
        self._tiles = tiles
        self._env = Environment(
            loader=FileSystemLoader(TEMPLATES_DIR),
            autoescape=select_autoescape(["html", "j2"]),
            trim_blocks=True,
            lstrip_blocks=True,
        )
        filters = {
            "mx_datetime": mexico_datetime,
            "mx_seconds": mexico_seconds,
            "mx_time": mexico_time,
            "distance": distance_text,
            "speed": speed_text,
            "hours": hours_text,
            "phone": phone_text,
            "source_name": source_name,
            "status_name": status_name,
            "paragraphs": paragraphs,
            "span_hours": span_hours,
            "data_uri": data_uri,
            "device_title": device_title,
            "times": times_text,
            "iso_date": iso_date,
        }
        self._env.filters.update(filters)
        self._pdf_css = (
            MONITOR_STYLESHEET.read_text(encoding="utf-8")
            + "\n"
            + CASE_STYLESHEET.read_text(encoding="utf-8")
        )
        self._web_css = embed_fonts(WEB_STYLESHEET.read_text(encoding="utf-8"))
        self._web_script = inline_safe(WEB_SCRIPT.read_text(encoding="utf-8"))
        self._maplibre = classic_script(
            MAPLIBRE_MODULE.read_text(encoding="utf-8"), MAPLIBRE_GLOBAL
        )
        self._maplibre_worker = classic_worker(MAPLIBRE_WORKER.read_text(encoding="utf-8"))
        self._maplibre_css = MAPLIBRE_STYLESHEET.read_text(encoding="utf-8")

    def pdf(self, data: ReportData) -> bytes:
        """El reporte en PDF (A4).

        Tarda alrededor de un segundo: quien lo llame desde código asíncrono
        debe correrlo en un hilo aparte.

        Args:
            data: Lo que lleva el reporte.

        Returns:
            Los bytes del PDF.
        """
        views = number_views(data)
        map_svg = track_svg(views, self._tiles)
        ranked = places(views)
        heat = heat_svg(views, ranked, self._tiles)
        html = self._env.get_template(PDF_TEMPLATE).render(
            data=data,
            views=views,
            top_places=ranked[:TOP_PLACES],
            dwell_cap=hours_text(MAX_DWELL_HOURS),
            subtitle=subtitle(data),
            headline=headline(data),
            companies=companies(data),
            coords=coords_text,
            max_device_sections=MAX_DEVICE_SECTIONS,
            # SVG armados aquí solo con cifras y etiquetas propias.
            map_svg=Markup(map_svg) if map_svg else None,  # noqa: S704 — SVG propio, sin texto externo
            heat_svg=Markup(heat) if heat else None,  # noqa: S704 — SVG propio, sin texto externo
            network_svg=Markup(network_svg(data.code)),  # noqa: S704 — SVG propio, sin texto externo
        )
        fonts = FontConfiguration()
        fetcher = URLFetcher(allowed_protocols=_ALLOWED_PROTOCOLS)
        stylesheet = CSS(
            string=self._pdf_css,
            base_url=f"{FONTS_DIR.as_uri()}/",
            font_config=fonts,
            url_fetcher=fetcher,
        )
        document = HTML(string=html, base_url=f"{FONTS_DIR.as_uri()}/", url_fetcher=fetcher)
        pdf: bytes = document.write_pdf(stylesheets=[stylesheet], font_config=fonts)
        return pdf

    def html(self, data: ReportData) -> str:
        """El reporte como un solo archivo HTML interactivo.

        Tarda unos segundos la primera vez que se pide una zona (baja sus
        calles, ``embedded_tiles.py``): quien lo llame desde código asíncrono
        debe correrlo en un hilo aparte.

        Args:
            data: Lo que lleva el reporte.

        Returns:
            La página completa, con MapLibre, las fuentes, las calles de la
            zona y los datos adentro: no pide nada a internet al abrirse.
        """
        located = [
            (stop.point.lat, stop.point.lng)
            for view in number_views(data)
            for stop in view.stops
            if stop.point.lat is not None and stop.point.lng is not None
        ]
        tiles = embed_tiles(located, self._tiles) if self._tiles else None
        return self._env.get_template(HTML_TEMPLATE).render(
            data=data,
            subtitle=subtitle(data),
            # Recursos del repositorio y el JSON ya escapado (payload_json).
            css=Markup(self._web_css),  # noqa: S704 — CSS propio del repositorio
            maplibre_css=Markup(self._maplibre_css),  # noqa: S704 — CSS de MapLibre (vendor/)
            maplibre=Markup(self._maplibre),  # noqa: S704 — MapLibre de vendor/, revisado por inline_safe
            maplibre_worker=Markup(self._maplibre_worker),  # noqa: S704 — worker de vendor/, revisado por inline_safe
            script=Markup(self._web_script),  # noqa: S704 — script propio del repositorio
            payload=Markup(payload_json(payload(data, tiles))),  # noqa: S704 — JSON con < > & escapados
        )
