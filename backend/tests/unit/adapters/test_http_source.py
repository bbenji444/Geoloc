"""Fuente real (``HttpLookupSource``) con un servicio falso: nunca llama al de verdad.

Las respuestas tienen el formato real de Telcel y Altán con valores
inventados (CLAUDE.md §7). El token y la ruta también son inventados.
"""

import asyncio
import json
import logging
from collections.abc import Callable

import httpx2
import pytest
from pydantic import ValidationError

from app.adapters.sources import build_lookup_source
from app.adapters.sources.http_source import HttpLookupSource, altan_endpoint, telcel_endpoint
from app.core.config import Settings
from app.domain.lookup import LookupSource, SourceNotConfiguredError, SourceUnavailableError

pytestmark = pytest.mark.anyio

TOKEN = "token-de-prueba"
DIAL = "5500000000"
TELCEL_URL = "http://servicio.test:5000/telcel"
ALTAN_URL = "http://servicio.test:5000/altan/full"
TELCEL_ANSWER = {
    "CELLID": "10000001",
    "IMEI": "350000000000001",
    "LAC": "101",
    "LATITUD": "19.432608",
    "LONGITUD": "-99.133209",
    "MCC": "334",
    "MNC": "20",
    "NUMERO_OBJETIVO": "5550000001",
    "MODELO": "Apple Inc Apple iPhone 15 (A0000)",
    "GOOGLE_MAPS": "https://www.google.com/maps?q=19.432608,-99.133209",
}
ALTAN_ANSWER = {
    "CELLID": "20000001",
    "LAC": "201",
    "LATITUD": "20.676700",
    "LONGITUD": "-103.347500",
    "MCC": "334",
    "MNC": "140",
    "NUMERO_OBJETIVO": "5560000001",
    "MODELO": "iPhone (iOS 26.0.0)",
    "GOOGLE_MAPS": "https://www.google.com/maps?q=20.676700,-103.347500",
}

Handler = Callable[[httpx2.Request], httpx2.Response]


def source_with(handler: Handler, **options: int) -> HttpLookupSource:
    client = httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    return HttpLookupSource(
        client,
        {
            LookupSource.A: telcel_endpoint(TELCEL_URL, TOKEN),
            LookupSource.B: altan_endpoint(ALTAN_URL, TOKEN, DIAL),
        },
        timeout_seconds=5,
        max_retries=options.get("max_retries", 2),
        max_concurrency=options.get("max_concurrency", 10),
    )


def answer(body: object, status: int = 200) -> Handler:
    return lambda _request: httpx2.Response(status, json=body)


async def test_telcel_manda_token_y_number() -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, json=TELCEL_ANSWER)

    record = await source_with(handler).fetch(LookupSource.A, "5550000001")

    assert record is not None
    assert record.imei == "350000000000001"
    assert (record.lat, record.lng) == ("19.432608", "-99.133209")
    request = seen[0]
    assert request.method == "GET"
    assert str(request.url).startswith(TELCEL_URL)
    assert dict(request.url.params) == {"token": TOKEN, "number": "5550000001"}


async def test_altan_manda_el_numero_a_marcar_y_el_objetivo() -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, json=ALTAN_ANSWER)

    record = await source_with(handler).fetch(LookupSource.B, "5560000001")

    assert record is not None
    assert record.imei is None
    assert record.mnc == "140"
    assert dict(seen[0].url.params) == {
        "token": TOKEN,
        "numero_a_marcar": DIAL,
        "numero_objetivo": "5560000001",
    }


async def test_un_token_con_simbolos_viaja_bien_codificado() -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, json=TELCEL_ANSWER)

    client = httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    source = HttpLookupSource(
        client,
        {LookupSource.A: telcel_endpoint(TELCEL_URL, "abc2024$&x")},
        timeout_seconds=5,
        max_retries=0,
        max_concurrency=1,
    )

    await source.fetch(LookupSource.A, "5550000001")

    # El «&» del token no parte el parámetro en dos.
    assert seen[0].url.params["token"] == "abc2024$&x"
    assert seen[0].url.params["number"] == "5550000001"


@pytest.mark.parametrize(
    "handler",
    [
        answer({}),
        answer({"error": "sin datos"}),
        answer({"CELLID": "", "LATITUD": None}),
        answer([]),
        answer({"mensaje": "no encontrado"}, status=404),
    ],
)
async def test_sin_datos_es_no_encontrado(handler: Handler) -> None:
    assert await source_with(handler).fetch(LookupSource.A, "5550000001") is None


async def test_una_lista_toma_el_primer_resultado() -> None:
    record = await source_with(answer([TELCEL_ANSWER])).fetch(LookupSource.A, "5550000001")

    assert record is not None
    assert record.cell_id == "10000001"


# Lo que respondió Altán el 27/11/2026 a un número de Telcel (consulta de
# diagnóstico autorizada por Benji): un 500 que en realidad dice «no lo tengo».
NO_CELL_ANSWER = {"status": "error", "error_code": "NO_CELL"}


@pytest.mark.parametrize("source", [LookupSource.A, LookupSource.B])
async def test_sin_celda_es_no_encontrado_aunque_venga_con_500(source: LookupSource) -> None:
    assert await source_with(answer(NO_CELL_ANSWER, status=500)).fetch(source, "5560000001") is None


async def test_otro_codigo_de_error_es_falla_y_el_log_dice_cual(
    caplog: pytest.LogCaptureFixture,
) -> None:
    handler = answer({"status": "error", "error_code": "MODEM_BUSY"}, status=500)

    with caplog.at_level(logging.WARNING), pytest.raises(SourceUnavailableError):
        await source_with(handler).fetch(LookupSource.B, "5560000001")

    [warning] = [r for r in caplog.records if r.message == "La fuente respondió con error"]
    assert getattr(warning, "error_code", None) == "MODEM_BUSY"
    assert getattr(warning, "status", None) == 500


async def test_un_codigo_raro_no_llega_al_log(caplog: pytest.LogCaptureFixture) -> None:
    # Si el servicio pusiera el número o algo largo en el código, no se copia.
    handler = answer({"error_code": "sin celda para 5560000001"}, status=500)

    with caplog.at_level(logging.WARNING), pytest.raises(SourceUnavailableError):
        await source_with(handler).fetch(LookupSource.B, "5560000001")

    [warning] = [r for r in caplog.records if r.message == "La fuente respondió con error"]
    assert getattr(warning, "error_code", None) is None
    assert "5560000001" not in caplog.text


@pytest.mark.parametrize("status", [401, 403])
async def test_token_rechazado(status: int) -> None:
    with pytest.raises(SourceNotConfiguredError) as caught:
        await source_with(answer({}, status)).fetch(LookupSource.A, "5550000001")

    assert "token" in caught.value.message


@pytest.mark.parametrize(
    "handler",
    [
        answer({}, status=500),
        answer({}, status=502),
        lambda _r: httpx2.Response(200, text="<html>error</html>"),
        answer("texto"),
    ],
)
async def test_error_del_servicio(handler: Handler) -> None:
    with pytest.raises(SourceUnavailableError) as caught:
        await source_with(handler).fetch(LookupSource.B, "5560000001")

    assert caught.value.source is LookupSource.B


async def test_tiempo_agotado_no_se_repite() -> None:
    calls = 0

    def handler(request: httpx2.Request) -> httpx2.Response:
        nonlocal calls
        calls += 1
        raise httpx2.ReadTimeout("lento", request=request)

    with pytest.raises(SourceUnavailableError) as caught:
        await source_with(handler).fetch(LookupSource.B, "5560000001")

    assert calls == 1
    assert "tiempo máximo" in caught.value.message


async def test_sin_conexion_se_reintenta_y_luego_avisa(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    def handler(request: httpx2.Request) -> httpx2.Response:
        nonlocal calls
        calls += 1
        raise httpx2.ConnectError("sin ruta", request=request)

    async def no_wait(_seconds: float) -> None:
        return None

    # Sin esperar de verdad entre reintentos.
    monkeypatch.setattr(asyncio, "sleep", no_wait)

    with pytest.raises(SourceUnavailableError) as caught:
        await source_with(handler, max_retries=2).fetch(LookupSource.A, "5550000001")

    assert calls == 3
    assert "comunicarse" in caught.value.message


async def test_si_conecta_al_segundo_intento_responde(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    def handler(request: httpx2.Request) -> httpx2.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise httpx2.ConnectError("sin ruta", request=request)
        return httpx2.Response(200, json=TELCEL_ANSWER)

    async def no_wait(_seconds: float) -> None:
        return None

    monkeypatch.setattr(asyncio, "sleep", no_wait)

    assert await source_with(handler).fetch(LookupSource.A, "5550000001") is not None


async def test_los_errores_no_llevan_la_url_ni_el_token(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ReadTimeout(f"lento {request.url}", request=request)

    caplog.set_level(logging.DEBUG)
    with pytest.raises(SourceUnavailableError) as caught:
        await source_with(handler).fetch(LookupSource.A, "5550000001")

    error = caught.value
    # Sin la excepción original encadenada (llevaría la URL completa).
    assert error.__cause__ is None
    assert error.__suppress_context__ is True
    for text in (str(error), json.dumps(error.details), caplog.text):
        assert TOKEN not in text
        assert "5550000001" not in text


async def test_respeta_el_tope_de_consultas_simultaneas() -> None:
    running = 0
    peak = 0

    async def handler(_request: httpx2.Request) -> httpx2.Response:
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.01)
        running -= 1
        return httpx2.Response(200, json=TELCEL_ANSWER)

    client = httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    source = HttpLookupSource(
        client,
        {LookupSource.A: telcel_endpoint(TELCEL_URL, TOKEN)},
        timeout_seconds=5,
        max_retries=0,
        max_concurrency=2,
    )

    await asyncio.gather(*(source.fetch(LookupSource.A, f"555000000{n}") for n in range(6)))

    assert peak == 2


async def test_el_token_no_sale_en_la_representacion() -> None:
    assert TOKEN not in repr(telcel_endpoint(TELCEL_URL, TOKEN))
    assert DIAL not in repr(altan_endpoint(ALTAN_URL, TOKEN, DIAL))


def http_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "auth_mode": "dev",
        "source_mode": "http",
        "source_a_base_url": TELCEL_URL,
        "source_a_token": TOKEN,
        "source_b_base_url": ALTAN_URL,
        "source_b_token": TOKEN,
        "source_b_dial_number": DIAL,
    }
    values.update(overrides)
    return Settings.model_validate(values)


async def test_la_configuracion_arma_la_fuente_real() -> None:
    client = httpx2.AsyncClient(transport=httpx2.MockTransport(answer(ALTAN_ANSWER)))

    # Sin números de prueba, la fuente real tal cual.
    built = build_lookup_source(http_settings(source_test_numbers=""), client)

    assert isinstance(built, HttpLookupSource)
    assert await built.fetch(LookupSource.B, "5560000001") is not None


def test_en_modo_http_faltan_valores() -> None:
    with pytest.raises(ValidationError, match="SOURCE_B_DIAL_NUMBER"):
        http_settings(source_b_dial_number=None)


def test_el_tiempo_de_espera_tiene_tope() -> None:
    with pytest.raises(ValidationError):
        http_settings(source_timeout_seconds=901)


def test_modo_http_sin_cliente_no_arranca() -> None:
    with pytest.raises(ValueError, match="cliente"):
        build_lookup_source(http_settings())
