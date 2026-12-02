# `adapters/devices`: la ficha del equipo en internet

Qué teléfono es un IMEI, cómo se ve y qué trae (ADR-0004). Solo se usa el TAC (los primeros 8 dígitos); el IMEI completo nunca llega aquí.

| Archivo | Qué hace |
| --- | --- |
| `http.py` | `CatalogHttp`: el cliente educado de las fuentes públicas. Timeout, reintentos con espera ante 429/5xx (respeta `Retry-After`), límite de concurrencia, tope de tamaño y User-Agent honesto. |
| `tac_list.py` | `TacDatabaseList`: baja y lee el CSV completo de *tac-database* (TAC → marca, modelo, clave, año). |
| `wikimedia.py` | `WikimediaCatalog`: con el nombre del modelo busca en Wikidata y Wikipedia, lee el infobox y trae la foto de Commons con su autor y licencia. |
| `infobox.py` | Convierte el infobox HTML de Wikipedia en secciones con etiquetas en español; en artículos de serie se queda con la variante pedida. |
| `__init__.py` | `build_device_lookup`: arma el caso de uso con estos adaptadores y la caché de PostgreSQL. |

Lo que se guarda (lista TAC, fichas y fotos) vive en `adapters/persistence/device_repository.py`. La configuración son las variables `DEVICE_*` de `.env.example`.

Pruebas: `tests/unit/adapters/test_device_sources.py` y `test_device_infobox.py`, con respuestas grabadas en `tests/fixtures/devices/` y `httpx2.MockTransport` (sin red).
