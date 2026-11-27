"""Fuente de prueba: responde con las respuestas grabadas de cada fuente.

Implementa ``LookupSourcePort`` sin llamar al servicio interno. Lee
``<carpeta>/<fuente>.json`` (por defecto ``backend/tests/fixtures/sources/``,
ver su README): cada llave es un identificador de ejemplo y su valor, lo que
respondería la fuente.

Es el único lugar, junto con el futuro adaptador HTTP, que conoce los
nombres de campo crudos (CLAUDE.md §6.1). ``NUMERO_OBJETIVO`` no se copia:
el número ya es la consulta.

No hace: no limpia los valores (``domain/lookup.py``) ni guarda nada.
"""

import json
from pathlib import Path

from app.domain.lookup import (
    LookupSource,
    SourceNotConfiguredError,
    SourceRecord,
    SourceUnavailableError,
)

# Nombre en SourceRecord → nombre crudo en la respuesta. Confirmados con una
# respuesta real de Telcel y otra de Altán (Benji, 26/11/2026). Todos llegan
# como texto. Altán no trae IMEI: la llave que falta queda en None.
# VERIFICAR: cómo llegaría el radio (hoy no viene en ninguna).
_RAW_FIELDS = {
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
# Valor grabado que simula una fuente caída.
UNAVAILABLE = "unavailable"
_NOT_CONFIGURED = "Falta la respuesta grabada de la fuente."
_UNAVAILABLE = "La fuente no respondió; intenta de nuevo en un momento."


class FixtureLookupSource:
    """``LookupSourcePort`` con respuestas grabadas.

    Args:
        directory: Carpeta con un ``<fuente>.json`` por fuente.
    """

    def __init__(self, directory: Path) -> None:
        self._directory = directory

    def _answers(self, source: LookupSource) -> dict[str, object]:
        path = self._directory / f"{source.value}.json"
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise SourceNotConfiguredError(_NOT_CONFIGURED, source=source) from error
        if not isinstance(data, dict):
            raise SourceNotConfiguredError(_NOT_CONFIGURED, source=source)
        return data

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        """Ver ``LookupSourcePort.fetch``.

        Raises:
            SourceNotConfiguredError: Si falta el archivo o no es un objeto JSON.
            SourceUnavailableError: Si la respuesta grabada es ``"unavailable"``
                o no es un objeto.
        """
        # Se lee en cada consulta: son archivos chicos y así un cambio a mano
        # se ve sin reiniciar la API.
        answer = self._answers(source).get(query)
        if answer is None:
            return None
        if answer == UNAVAILABLE or not isinstance(answer, dict):
            raise SourceUnavailableError(_UNAVAILABLE, source=source)
        return SourceRecord(**{field: answer.get(raw) for field, raw in _RAW_FIELDS.items()})
