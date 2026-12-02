"""Reglas de la vista de búsquedas de todos (``domain/team_lookups.py``)."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

import pytest

from app.domain.errors import InvalidRequestError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.team_lookups import (
    MAX_PAGE_SIZE,
    MAX_RANGE_DAYS,
    LookupOrigin,
    PersonSummary,
    TeamLookupFilters,
    page_size,
)

MEXICO_CITY = ZoneInfo("America/Mexico_City")


def test_sin_filtros_pide_todos_los_estados_conocidos() -> None:
    assert TeamLookupFilters().status_values == tuple(s.value for s in LookupStatus)
    assert TeamLookupFilters(statuses=(LookupStatus.FOUND,)).status_values == ("found",)


def test_el_rango_de_dias_es_en_hora_de_la_ciudad_de_mexico() -> None:
    filters = TeamLookupFilters(date_from=date(2026, 12, 1), date_to=date(2026, 12, 1))

    since, until = filters.window(MEXICO_CITY)

    # Medianoche en la Ciudad de México son las 06:00 en UTC (sin horario de verano).
    assert since == datetime(2026, 12, 1, 6, tzinfo=UTC)
    assert until == datetime(2026, 12, 2, 6, tzinfo=UTC)


def test_sin_fechas_no_hay_limite() -> None:
    assert TeamLookupFilters().window(MEXICO_CITY) == (None, None)
    since, until = TeamLookupFilters(date_to=date(2026, 12, 1)).window(MEXICO_CITY)
    assert since is None
    assert until == datetime(2026, 12, 2, 6, tzinfo=UTC)


def test_hasta_antes_de_desde_es_un_error_claro() -> None:
    with pytest.raises(InvalidRequestError, match="anterior"):
        TeamLookupFilters(date_from=date(2026, 12, 2), date_to=date(2026, 12, 1))


def test_un_rango_de_mas_de_un_anio_es_un_error() -> None:
    start = date(2025, 1, 1)
    TeamLookupFilters(date_from=start, date_to=date(2025, 12, 31))
    with pytest.raises(InvalidRequestError, match=str(MAX_RANGE_DAYS)):
        TeamLookupFilters(date_from=start, date_to=date(2026, 1, 2))


def test_la_auditoria_lleva_solo_los_filtros_usados() -> None:
    assert TeamLookupFilters().audit_details() == {}
    filters = TeamLookupFilters(
        user_id=7,
        statuses=(LookupStatus.SOURCE_ERROR, LookupStatus.NOT_FOUND),
        source=LookupSource.A,
        date_from=date(2026, 11, 1),
        date_to=date(2026, 11, 30),
        digits="5550",
        origin=LookupOrigin.AUTOMATIC,
    )

    assert filters.audit_details() == {
        "persona": 7,
        "estados": ["source_error", "not_found"],
        "compania": "fuente_a",
        "desde": "2026-11-01",
        "hasta": "2026-11-30",
        "numero": "5550",
        "origen": "automatic",
    }


def _summary(total: int, found: int) -> PersonSummary:
    return PersonSummary(
        user_id=1,
        username="ana",
        display_name="Ana",
        total=total,
        found=found,
        without_coordinates=0,
        not_found=total - found,
        errors=0,
        cancelled=0,
        automatic=0,
        last_at=datetime(2026, 12, 1, tzinfo=UTC),
    )


def test_el_porcentaje_de_exito_cuenta_solo_las_que_trajeron_punto() -> None:
    assert _summary(4, 1).success_rate == 0.25
    assert _summary(0, 0).success_rate == 0.0


def test_el_tamano_de_pagina_se_acota() -> None:
    assert page_size(0) == 1
    assert page_size(30) == 30
    assert page_size(10_000) == MAX_PAGE_SIZE
