"""El formato crudo de las respuestas de Telcel y Altán, en un solo lugar.

Lo usan la fuente de prueba (``fixture_source.py``) y la real
(``http_source.py``): las dos reciben el mismo JSON y lo traducen igual a
``SourceRecord``.

Los nombres se confirmaron con una respuesta real de cada compañía (Benji,
26/11/2026). Todos los valores llegan como texto. Altán no trae ``IMEI``: la
llave que falta queda en ``None``. ``NUMERO_OBJETIVO`` no se copia: el número
ya es la consulta.

No hace: no limpia los valores (``domain/lookup.py``) ni llama a nadie.
"""

from collections.abc import Mapping

from app.domain.lookup import SourceRecord

# Nombre en SourceRecord → nombre crudo en la respuesta. VERIFICAR: cómo
# llegaría el radio (hoy no viene en ninguna); «RADIO» solo existe en las
# respuestas grabadas, para probar el círculo de cobertura.
RAW_FIELDS = {
    "cell_id": "CELLID",
    "lac": "LAC",
    "mcc": "MCC",
    "mnc": "MNC",
    "imei": "IMEI",
    "device_model": "MODELO",
    "lat": "LATITUD",
    "lng": "LONGITUD",
    "radius_m": "RADIO",
    "external_url": "GOOGLE_MAPS",
}


def has_data(answer: Mapping[str, object]) -> bool:
    """Si la respuesta trae al menos un dato del dispositivo o de la antena.

    Un objeto sin ninguno de los campos conocidos (``{}``, o uno con solo un
    mensaje de error) cuenta como «no encontrado».
    """
    return any(answer.get(raw) not in (None, "") for raw in RAW_FIELDS.values())


def to_record(answer: Mapping[str, object]) -> SourceRecord:
    """Traduce una respuesta cruda a ``SourceRecord``, sin limpiar los valores."""
    return SourceRecord(**{field: answer.get(raw) for field, raw in RAW_FIELDS.items()})
