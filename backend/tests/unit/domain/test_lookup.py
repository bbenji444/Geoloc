"""Reglas de la consulta: identificador, coordenadas y formato normalizado."""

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
    status_of,
    text_value,
)

FULL = SourceRecord(
    label="Nodo Principal A3522",
    record_code="024449030",
    sector_code="595",
    carrier_code="334-20",
    lat=19.4234,
    lng=-99.1252,
    external_url="https://example.org/punto/1",
)


def test_el_identificador_se_limpia_de_espacios() -> None:
    assert normalized_query("  REF-1001 \n") == "REF-1001"


@pytest.mark.parametrize("raw", ["", "   ", "x" * (MAX_QUERY_LENGTH + 1)])
def test_identificador_vacio_o_demasiado_largo(raw: str) -> None:
    with pytest.raises(InvalidRequestError):
        normalized_query(raw)


@pytest.mark.parametrize(
    ("lat", "lng", "expected"),
    [
        (19.4234, -99.1252, (19.4234, -99.1252)),
        ("19.4234", " -99.1252 ", (19.4234, -99.1252)),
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
    [("  595 ", "595"), (595, "595"), ("", None), ("  ", None), (None, None), (True, None)],
)
def test_textos_limpios(value: object, expected: str | None) -> None:
    assert text_value(value) == expected


def test_con_coordenadas_trae_todo_y_queda_found() -> None:
    location = normalize("REF-1001", LookupSource.A, FULL)

    assert location.label == "Nodo Principal A3522"
    assert location.record_code == "024449030"
    assert location.sector_code == "595"
    assert location.carrier_code == "334-20"
    assert (location.lat, location.lng) == (19.4234, -99.1252)
    assert location.external_url == "https://example.org/punto/1"
    assert status_of(location) is LookupStatus.FOUND


def test_sin_coordenadas_quedan_las_dos_en_none_y_sin_enlace() -> None:
    record = SourceRecord(label="Nodo sin punto", lat="", lng=None, external_url=None)

    location = normalize("REF-1002", LookupSource.B, record)

    assert location.lat is None
    assert location.lng is None
    assert location.external_url is None
    assert location.has_coordinates is False
    assert status_of(location) is LookupStatus.FOUND_WITHOUT_COORDINATES


def test_cero_cero_cuenta_como_sin_coordenadas() -> None:
    location = normalize("REF-1003", LookupSource.A, SourceRecord(lat=0, lng=0))

    assert (location.lat, location.lng) == (None, None)
    assert status_of(location) is LookupStatus.FOUND_WITHOUT_COORDINATES


def test_sin_enlace_de_la_fuente_se_arma_con_las_coordenadas() -> None:
    location = normalize("REF-1001", LookupSource.A, SourceRecord(lat=19.4234, lng=-99.1252))

    assert location.external_url == "https://www.google.com/maps?q=19.4234,-99.1252"


@pytest.mark.parametrize("url", ["http://example.org", "javascript:alert(1)", "  "])
def test_solo_se_aceptan_enlaces_https(url: str) -> None:
    location = normalize("REF-1002", LookupSource.A, SourceRecord(external_url=url))

    assert location.external_url is None


def test_sin_resultado_queda_not_found() -> None:
    assert status_of(None) is LookupStatus.NOT_FOUND
