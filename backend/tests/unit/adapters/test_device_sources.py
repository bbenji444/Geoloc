"""Fuentes públicas de la ficha del equipo, con respuestas grabadas (sin red).

``httpx2.MockTransport`` contesta con lo grabado en ``tests/fixtures/devices``
(README ahí). Revisa la lista TAC, Wikimedia y el cliente educado.
"""

import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx2
import pytest
from sqlalchemy.ext.asyncio import create_async_engine

from app.adapters.devices import build_device_lookup
from app.adapters.devices.http import CatalogHttp
from app.adapters.devices.tac_list import TacDatabaseList, parse_row, parse_tac_csv
from app.adapters.devices.wikimedia import (
    WikimediaCatalog,
    WikimediaEndpoints,
    model_names,
    pick_item,
    strip_html,
    title_fits,
)
from app.application.use_cases.device_lookup import LookUpDevice
from app.core.config import Settings
from app.domain.devices import DeviceCatalogUnavailableError, TacEntry

pytestmark = pytest.mark.anyio

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "devices"
USER_AGENT = "localizador-pruebas/1.0 (pruebas)"
TAC_URL = "https://raw.example.org/tac_full.csv"
ENDPOINTS = WikimediaEndpoints(
    wikidata_api="https://www.wikidata.org/w/api.php",
    wikipedia_api="https://en.wikipedia.org/w/api.php",
    commons_api="https://commons.wikimedia.org/w/api.php",
)
S25_ULTRA = TacEntry("35194922", "SAMSUNG", "SAMSUNG GALAXY S25 ULTRA", "SM-S938B", 2025)
JPEG = b"\xff\xd8\xff\xe0 foto de prueba"

Handler = Callable[[httpx2.Request], httpx2.Response]


def _fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def _http(handler: Handler, *, max_retries: int = 0) -> CatalogHttp:
    client = httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    return CatalogHttp(
        client,
        user_agent=USER_AGENT,
        timeout_seconds=5,
        max_retries=max_retries,
        max_concurrency=2,
    )


# --- Lista TAC ---------------------------------------------------------------


def test_lee_la_muestra_de_la_lista_tac() -> None:
    text = (FIXTURES / "tac_full_muestra.csv").read_text(encoding="utf-8")
    entries = {entry.tac: entry for entry in parse_tac_csv(text)}
    assert len(entries) == 7
    s25 = entries["35194922"]
    assert (s25.brand, s25.name, s25.model_code, s25.year, s25.variant) == (
        "SAMSUNG",
        "SAMSUNG GALAXY S25 ULTRA",
        "SM-S938B",
        2025,
        None,
    )
    # Sin ceros a la izquierda en el archivo; solo la marca en la primera parte.
    alcatel = entries["01485800"]
    assert (alcatel.name, alcatel.model_code, alcatel.year) == ("ALCATEL A5 LED", None, None)
    # Año pegado a la clave.
    moto = entries["35953980"]
    assert (moto.model_code, moto.year) == ("XT2553-1", 2025)
    # Primero marca y clave, después el nombre comercial.
    huawei = entries["86946607"]
    assert (huawei.name, huawei.model_code) == ("Huawei nova 14", "TLR-AL00")
    assert entries["86302407"].variant == "Global Model"
    assert entries["49502220"].name == "Nokia 1620"


@pytest.mark.parametrize("blank", ["N/A", "n/a", "NA", "-", "Unknown"])
def test_un_relleno_no_es_una_variante(blank: str) -> None:
    # La lista pone «N/A» donde no hay variante; la ficha mostraba «Variante N/A».
    entry = parse_row(["APPLE", "35000000", f"APPLE IPHONE 17 PRO, A3522, {blank}, 2025"])
    assert entry is not None
    assert (entry.model_code, entry.variant, entry.year) == ("A3522", None, 2025)


def test_un_tac_repetido_se_queda_con_el_primero() -> None:
    text = "Brand,TAC,SPECS\nA,35000000,A UNO\nB,35000000,B DOS\n"
    (entry,) = parse_tac_csv(text)
    assert entry.name == "A UNO"


@pytest.mark.parametrize(
    "row",
    [["OLD_PHONES", "", ""], ["X", "123", "X MODELO"], ["X", "35000000", ""], ["X", "35000000"]],
)
def test_salta_renglones_que_no_son_un_tac(row: list[str]) -> None:
    assert parse_row(row) is None


def test_un_encabezado_desconocido_es_un_formato_que_no_se_reconoce() -> None:
    with pytest.raises(DeviceCatalogUnavailableError):
        parse_tac_csv("tac,name\n35000000,X\n")


def test_acepta_la_marca_bom_al_principio() -> None:
    (entry,) = parse_tac_csv("﻿Brand,TAC,SPECS\nX,35000000,X UNO\n")
    assert entry.tac == "35000000"


async def test_baja_la_lista_con_user_agent_honesto() -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, content=(FIXTURES / "tac_full_muestra.csv").read_bytes())

    tac_list = TacDatabaseList(_http(handler), TAC_URL, "https://example.org/proyecto")
    entries = await tac_list.download()
    assert len(entries) == 7
    assert seen[0].headers["User-Agent"] == USER_AGENT
    assert tac_list.credit.url == "https://example.org/proyecto"


# --- Wikimedia ---------------------------------------------------------------


def _wikimedia_handler(
    calls: list[httpx2.Request], *, overrides: dict[str, httpx2.Response] | None = None
) -> Handler:
    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(request)
        params = request.url.params
        action = params.get("action", "")
        detail = (params.get("list") or params.get("prop") or "") if action == "query" else ""
        key = f"{action}:{detail}"
        if overrides and key in overrides:
            return overrides[key]
        host = request.url.host
        if host in {"upload.wikimedia.org", "thumb.wikimedia.org"}:
            return httpx2.Response(200, content=JPEG, headers={"Content-Type": "image/jpeg"})
        answers = {
            "wbsearchentities:": "wikidata_search_s25_ultra.json",
            "wbgetentities:": "wikidata_entity_s25_ultra.json",
            "parse:": "wikipedia_parse_s25.json",
            "query:imageinfo": "commons_imageinfo_s25_ultra.json",
        }
        if key not in answers:
            return httpx2.Response(404)
        return httpx2.Response(200, json=_fixture(answers[key]))

    return handler


async def test_arma_las_caracteristicas_y_la_foto_del_s25_ultra() -> None:
    calls: list[httpx2.Request] = []
    catalog = WikimediaCatalog(
        _http(_wikimedia_handler(calls)), ENDPOINTS, max_image_bytes=1_000_000
    )
    details = await catalog.describe(S25_ULTRA)
    assert details is not None
    assert details.title == "Samsung Galaxy S25 Ultra"
    battery = {item.label: item.value for section in details.sections for item in section.items}
    assert battery["Batería"] == "Li-ion 5000 mAh"
    assert [source.name for source in details.sources] == ["Wikipedia", "Wikidata"]
    assert details.sources[0].url == "https://en.wikipedia.org/wiki/Samsung_Galaxy_S25"
    assert details.sources[1].url == "https://www.wikidata.org/wiki/Q131860835"
    assert details.image_url is not None
    assert details.image_url.startswith("https://thumb.wikimedia.org/")
    assert details.image_credit is not None
    assert details.image_credit.author == "Alvis Jean"
    assert details.image_credit.license == "CC BY-SA 4.0"
    # Solo viajó el modelo: ningún TAC ni IMEI en las peticiones.
    assert all("35194922" not in str(call.url) for call in calls)
    assert all(call.headers["User-Agent"] == USER_AGENT for call in calls)
    image = await catalog.fetch_image(details.image_url)
    assert image.content == JPEG
    assert image.media_type == "image/jpeg"


async def test_si_wikidata_no_lo_conoce_busca_el_articulo_en_wikipedia() -> None:
    calls: list[httpx2.Request] = []
    search = {
        "query": {"search": [{"title": "Samsung Galaxy S series"}, {"title": "Samsung Galaxy S25"}]}
    }
    overrides = {
        "wbsearchentities:": httpx2.Response(200, json={"search": []}),
        "query:search": httpx2.Response(200, json=search),
        "query:pageimages": httpx2.Response(
            200,
            json={
                "query": {
                    "pages": [{"pageimage": "Samsung Galaxy S25 Ultra Titanium Silverblue.jpg"}]
                }
            },
        ),
    }
    catalog = WikimediaCatalog(
        _http(_wikimedia_handler(calls, overrides=overrides)), ENDPOINTS, max_image_bytes=1_000_000
    )
    details = await catalog.describe(S25_ULTRA)
    assert details is not None
    assert details.title is None
    assert [source.name for source in details.sources] == ["Wikipedia"]
    assert details.sections
    assert details.image_url is not None
    parse = next(call for call in calls if call.url.params.get("action") == "parse")
    assert parse.url.params["page"] == "Samsung Galaxy S25"


async def test_un_modelo_que_nadie_conoce_no_trae_ficha() -> None:
    calls: list[httpx2.Request] = []
    overrides = {
        "wbsearchentities:": httpx2.Response(200, json={"search": []}),
        "query:search": httpx2.Response(200, json={"query": {"search": [{"title": "Motorola"}]}}),
    }
    catalog = WikimediaCatalog(
        _http(_wikimedia_handler(calls, overrides=overrides)), ENDPOINTS, max_image_bytes=1_000
    )
    entry = TacEntry("35953980", "MOTOROLA", "MOTOROLA WEBB25", "XT2553-1", 2025)
    assert await catalog.describe(entry) is None


@pytest.mark.parametrize(
    "url",
    [
        "http://upload.wikimedia.org/foto.jpg",
        "https://example.org/foto.jpg",
        "https://wikimedia.org.example.org/foto.jpg",
    ],
)
async def test_solo_baja_fotos_de_wikimedia(url: str) -> None:
    catalog = WikimediaCatalog(_http(_wikimedia_handler([])), ENDPOINTS, max_image_bytes=1_000)
    with pytest.raises(DeviceCatalogUnavailableError):
        await catalog.fetch_image(url)


async def test_rechaza_lo_que_no_es_imagen_o_pesa_demasiado() -> None:
    def html(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(
            200, text="<html>CAPTCHA</html>", headers={"Content-Type": "text/html"}
        )

    catalog = WikimediaCatalog(_http(html), ENDPOINTS, max_image_bytes=1_000)
    with pytest.raises(DeviceCatalogUnavailableError):
        await catalog.fetch_image("https://upload.wikimedia.org/foto.jpg")
    big = WikimediaCatalog(_http(_wikimedia_handler([])), ENDPOINTS, max_image_bytes=4)
    with pytest.raises(DeviceCatalogUnavailableError):
        await big.fetch_image("https://upload.wikimedia.org/foto.jpg")


def test_nombres_para_buscar() -> None:
    assert model_names(TacEntry("1", "APPLE", "APPLE IPHONE 13")) == [
        "Apple iPhone 13",
        "iPhone 13",
    ]
    assert model_names(TacEntry("1", "SAMSUNG", "SAMSUNG GALAXY A15 5G")) == [
        "Samsung Galaxy A15 5G",
        "Galaxy A15 5G",
        "Samsung Galaxy A15",
        "Galaxy A15",
    ]


def test_elige_solo_el_elemento_que_es_el_modelo() -> None:
    body = {
        "search": [
            {"id": "Q1", "label": "iPhone 13 Pro", "description": "smartphone by Apple"},
            {"id": "Q2", "label": "iPhone 13", "description": "15th generation of the iPhone"},
        ]
    }
    assert pick_item(body, ["Apple iPhone 13", "iPhone 13"]) == "Q2"
    song = {"search": [{"id": "Q3", "label": "iPhone 13", "description": "song"}]}
    assert pick_item(song, ["iPhone 13"]) is None
    assert pick_item({"error": "x"}, ["iPhone 13"]) is None


@pytest.mark.parametrize(
    ("title", "fits"),
    [
        ("Samsung Galaxy S25", True),
        ("Samsung Galaxy S25 Ultra", True),
        ("Samsung Galaxy S series", False),
        ("Samsung", False),
        ("Samsung Galaxy S24", False),
        ("Samsung Galaxy", False),
    ],
)
def test_acepta_solo_titulos_del_modelo(title: str, fits: bool) -> None:
    assert title_fits(title, ["Samsung Galaxy S25 Ultra"]) is fits


def test_quita_el_html_del_autor() -> None:
    assert (
        strip_html('<a href="//commons.wikimedia.org/wiki/User:X">Alvis  Jean</a>') == "Alvis Jean"
    )


# --- Cliente educado ---------------------------------------------------------


async def test_reintenta_si_le_piden_ir_mas_despacio() -> None:
    answers = [
        httpx2.Response(429, headers={"Retry-After": "0"}),
        httpx2.Response(200, json={"ok": True}),
    ]

    def handler(request: httpx2.Request) -> httpx2.Response:
        return answers.pop(0)

    assert await _http(handler, max_retries=1).get_json(ENDPOINTS.wikidata_api, {}) == {"ok": True}


async def test_tras_los_reintentos_avisa_sin_la_direccion_completa() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(503)

    with pytest.raises(DeviceCatalogUnavailableError) as error:
        await _http(handler, max_retries=1).get_json(ENDPOINTS.wikidata_api, {"search": "x"})
    assert error.value.details == {"servidor": "www.wikidata.org"}
    assert error.value.__cause__ is None


async def test_sin_conexion_es_catalogo_no_disponible() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("sin red", request=request)

    with pytest.raises(DeviceCatalogUnavailableError):
        await _http(handler).get_json(ENDPOINTS.wikidata_api, {})


async def test_un_404_no_se_reintenta() -> None:
    calls: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(request)
        return httpx2.Response(404)

    with pytest.raises(DeviceCatalogUnavailableError):
        await _http(handler, max_retries=3).get_json(ENDPOINTS.wikidata_api, {})
    assert len(calls) == 1


async def test_algo_que_no_es_json_es_un_formato_que_no_se_reconoce() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(200, text="<html>no</html>")

    with pytest.raises(DeviceCatalogUnavailableError):
        await _http(handler).get_json(ENDPOINTS.wikidata_api, {})


async def test_se_arma_con_la_configuracion() -> None:
    # Un engine sin conectar: armar no toca la base ni la red.
    engine = create_async_engine("postgresql+psycopg://nadie@localhost/nada")
    async with httpx2.AsyncClient() as client:
        lookup = build_device_lookup(
            Settings(auth_mode="dev"), engine, client, clock=lambda: datetime.now(UTC)
        )
        assert isinstance(lookup, LookUpDevice)
    await engine.dispose()
