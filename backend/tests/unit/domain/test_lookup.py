"""Reglas de la consulta: número, coordenadas de la antena, radio y formato normalizado."""

import pytest

from app.domain.errors import InvalidRequestError
from app.domain.lookup import (
    MAX_QUERY_LENGTH,
    LookupSource,
    LookupStatus,
    SourceRecord,
    coordinates,
    normalize,
    normalized_query,
    radius,
    status_of,
    text_value,
)

# Con el formato de una respuesta real de Telcel (todo llega como texto), con
# valores inventados.
FULL = SourceRecord(
    cell_id="10000001",
    lac="101",
    mcc="334",
    mnc="20",
    imei="035000000000001",
    device_model="Apple Inc Apple iPhone 15 (A0000)",
    lat="19.432608",
    lng="-99.133209",
    external_url="https://www.google.com/maps?q=19.432608,-99.133209",
)


def test_el_numero_se_limpia_de_espacios() -> None:
    assert normalized_query("  5550000001 \n") == "5550000001"


@pytest.mark.parametrize("raw", ["", "   ", "x" * (MAX_QUERY_LENGTH + 1)])
def test_numero_vacio_o_demasiado_largo(raw: str) -> None:
    with pytest.raises(InvalidRequestError):
        normalized_query(raw)


@pytest.mark.parametrize(
    ("lat", "lng", "expected"),
    [
        (19.4234, -99.1252, (19.4234, -99.1252)),
        ("19.416148", " -99.10086 ", (19.416148, -99.10086)),
        (19, -99, (19.0, -99.0)),
        (90, 180, (90.0, 180.0)),
        (0, -99.1252, (0.0, -99.1252)),
    ],
)
def test_coordenadas_validas(lat: object, lng: object, expected: tuple[float, float]) -> None:
    assert coordinates(lat, lng) == expected


@pytest.mark.parametrize(
    ("lat", "lng"),
    [
        (None, None),
        ("", ""),
        ("  ", "  "),
        (19.4234, None),
        (None, -99.1252),
        ("", -99.1252),
        ("norte", -99.1252),
        (90.1, -99.1252),
        (19.4234, -180.5),
        (float("nan"), -99.1252),
        (float("inf"), -99.1252),
        (True, -99.1252),
        ([19.4], -99.1252),
        (0, 0),
        ("0", "0.0"),
        (0.0, -0.0),
    ],
)
def test_sin_coordenadas_nunca_se_vuelve_cero_cero(lat: object, lng: object) -> None:
    assert coordinates(lat, lng) is None


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("850", 850.0),
        (1200, 1200.0),
        ("0", None),
        (-5, None),
        ("", None),
        (None, None),
        (60_000, None),
    ],
)
def test_el_radio_solo_vale_si_es_positivo_y_razonable(
    value: object, expected: float | None
) -> None:
    assert radius(value) == expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [("  20 ", "20"), (334, "334"), ("", None), ("  ", None), (None, None), (True, None)],
)
def test_textos_limpios(value: object, expected: str | None) -> None:
    assert text_value(value) == expected


def test_con_coordenadas_trae_todo_y_queda_found() -> None:
    location = normalize("5550000001", LookupSource.A, FULL)

    assert location.cell_id == "10000001"
    assert location.lac == "101"
    assert (location.mcc, location.mnc) == ("334", "20")
    # El IMEI llega como texto: conserva el cero de la izquierda.
    assert location.imei == "035000000000001"
    assert location.device_model == "Apple Inc Apple iPhone 15 (A0000)"
    assert (location.lat, location.lng) == (19.432608, -99.133209)
    assert location.radius_m is None
    assert location.external_url == "https://www.google.com/maps?q=19.432608,-99.133209"
    assert status_of(location) is LookupStatus.FOUND


def test_con_radio_lo_conserva() -> None:
    location = normalize(
        "5550000004", LookupSource.A, SourceRecord(lat=19.4, lng=-99.1, radius_m="850")
    )

    assert location.radius_m == 850.0


def test_sin_coordenadas_quedan_las_dos_en_none_sin_enlace_ni_radio() -> None:
    record = SourceRecord(imei="350000000000002", lat="", lng=None, radius_m="900", external_url="")

    location = normalize("5550000002", LookupSource.B, record)

    assert location.lat is None
    assert location.lng is None
    assert location.radius_m is None
    assert location.external_url is None
    assert location.imei == "350000000000002"
    assert location.has_coordinates is False
    assert status_of(location) is LookupStatus.FOUND_WITHOUT_COORDINATES


def test_cero_cero_cuenta_como_sin_coordenadas_y_no_deja_su_enlace() -> None:
    # La fuente arma su enlace con las mismas coordenadas: también apunta a 0, 0.
    record = SourceRecord(lat="0", lng="0", external_url="https://www.google.com/maps?q=0,0")

    location = normalize("5550000003", LookupSource.A, record)

    assert (location.lat, location.lng) == (None, None)
    assert location.external_url is None
    assert status_of(location) is LookupStatus.FOUND_WITHOUT_COORDINATES


def test_sin_enlace_de_la_fuente_se_arma_con_las_coordenadas() -> None:
    location = normalize("5550000001", LookupSource.A, SourceRecord(lat=19.4234, lng=-99.1252))

    assert location.external_url == "https://www.google.com/maps?q=19.4234,-99.1252"


@pytest.mark.parametrize("url", ["http://example.org", "javascript:alert(1)", "  "])
def test_solo_se_aceptan_enlaces_https(url: str) -> None:
    record = SourceRecord(lat=19.4234, lng=-99.1252, external_url=url)

    location = normalize("5550000002", LookupSource.A, record)

    # En lugar del enlace raro se arma uno con las coordenadas.
    assert location.external_url == "https://www.google.com/maps?q=19.4234,-99.1252"


def test_sin_resultado_queda_not_found() -> None:
    assert status_of(None) is LookupStatus.NOT_FOUND
