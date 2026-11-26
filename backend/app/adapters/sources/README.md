# Fuentes del servicio interno

Aquí, y solo aquí, se conoce el formato crudo de las fuentes (CLAUDE.md §6.1).
Cada adaptador implementa `LookupSourcePort` (`application/ports/lookup_source.py`):
recibe la fuente (`fuente_a` o `fuente_b`) y el identificador y devuelve un
`SourceRecord` sin limpiar, o `None` si la fuente no lo conoce. La limpieza
(coordenadas, textos, enlace) es del dominio (`domain/lookup.py`).

- `fixture_source.py`: respuestas grabadas de `backend/tests/fixtures/sources/`.
  Es el que usa la API con `SOURCE_MODE=fixture` (el único modo por ahora).
- `__init__.py`: `build_lookup_source`, que elige el adaptador según `SOURCE_MODE`.

El adaptador HTTP llega cuando se confirme el contrato real (especificación,
sección 7.3); leerá `SOURCE_A_*`, `SOURCE_B_*`, `SOURCE_TIMEOUT_SECONDS` y
`SOURCE_MAX_RETRIES` del `.env`.
