# Fuentes del servicio interno

Aquí, y solo aquí, se conoce el formato crudo de las fuentes (CLAUDE.md §6.1).
Cada adaptador implementa `LookupSourcePort` (`application/ports/lookup_source.py`):
recibe la fuente (`fuente_a` o `fuente_b`) y el identificador y devuelve un
`SourceRecord` sin limpiar, o `None` si la fuente no lo conoce. La limpieza
(coordenadas, textos, enlace) es del dominio (`domain/lookup.py`).

- `raw_format.py`: los nombres crudos de Telcel y Altán y cómo se traducen.
- `fixture_source.py`: respuestas grabadas de `backend/tests/fixtures/sources/`
  (`SOURCE_MODE=fixture`, el modo por defecto).
- `http_source.py`: el servicio real (`SOURCE_MODE=http`). Lee `SOURCE_A_*`,
  `SOURCE_B_*`, `SOURCE_TIMEOUT_SECONDS`, `SOURCE_MAX_RETRIES` y
  `SOURCE_MAX_CONCURRENCY` del `.env`. El token y el número van en la URL del
  servicio: esa URL nunca se escribe en un log.
- `simulated_source.py`: con `SOURCE_MODE=http`, los números de
  `SOURCE_TEST_NUMBERS` contestan con su respuesta grabada tras
  `SOURCE_TEST_DELAY_SECONDS`, sin ir a la compañía (para ver la animación sin
  gastar consultas).
- `__init__.py`: `build_lookup_source`, que elige el adaptador según `SOURCE_MODE`.
