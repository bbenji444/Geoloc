"""Cómo se leen las filas de ``lookups`` para el historial, también las viejas.

``result`` se guardó con la forma de ``Location`` de cada momento: las filas
de antes traen campos que ya no existen o les faltan otros.
"""

from datetime import UTC, datetime
from typing import Any

from app.adapters.persistence.lookup_history_repository import record_of
from app.domain.lookup import LookupSource, LookupStatus

WHEN = datetime(2026, 11, 26, 9, 30, tzinfo=UTC)


def _row(**overrides: Any) -> dict[str, Any]:
    row: dict[str, Any] = {
        "id": 7,
        "created_at": WHEN,
        "source": "fuente_b",
        "query": "5560000001",
        "status": "found",
        "result": {
            "query": "5560000001",
            "source": "fuente_b",
            "cell_id": "26012164",
            "lac": "101",
            "mcc": "334",
            "mnc": "140",
            "imei": None,
            "device_model": "iPhone",
            "lat": 20.6767,
            "lng": -103.3475,
            "radius_m": 850,
            "external_url": "https://www.google.com/maps?q=20.6767,-103.3475",
        },
        "duration_ms": 83000,
    }
    row.update(overrides)
    return row


def test_lee_una_fila_completa() -> None:
    record = record_of(_row())

    assert record.lookup_id == 7
    assert record.created_at == WHEN
    assert record.source is LookupSource.B
    assert record.status is LookupStatus.FOUND
    assert record.duration_ms == 83000
    assert record.result is not None
    assert (record.result.lat, record.result.lng) == (20.6767, -103.3475)
    assert record.result.radius_m == 850.0
    assert record.result.cell_id == "26012164"
    assert record.result.imei is None


def test_una_fila_vieja_ignora_campos_que_ya_no_existen_y_rellena_los_que_faltan() -> None:
    old = {
        "query": "5550000001",
        "source": "a",
        "label": "Antena centro",
        "record_code": "X1",
        "cell_id": "123",
        "lat": 19.43,
        "lng": -99.13,
    }

    record = record_of(_row(source="fuente_a", result=old))

    assert record.result is not None
    # La compañía sale de la columna, no del JSON viejo («a»).
    assert record.result.source is LookupSource.A
    assert record.result.radius_m is None
    assert record.result.mnc is None
    assert record.result.cell_id == "123"


def test_media_coordenada_o_texto_en_vez_de_numero_no_es_un_punto() -> None:
    record = record_of(_row(result={"lat": 19.4, "lng": None}))
    texto = record_of(_row(result={"lat": "19.4", "lng": "-99.1"}))

    assert record.result is not None
    assert (record.result.lat, record.result.lng) == (None, None)
    assert texto.result is not None
    assert (texto.result.lat, texto.result.lng) == (None, None)


def test_sin_datos_no_hay_resultado() -> None:
    record = record_of(_row(status="not_found", result=None))

    assert record.status is LookupStatus.NOT_FOUND
    assert record.result is None
