# Respuestas grabadas de la ficha del equipo

Respuestas **públicas** de las fuentes de la ficha del equipo por IMEI
(ADR-0004), grabadas el 01/12/2026 para que las pruebas no salgan a internet
(`httpx2.MockTransport`). No traen datos de ninguna consulta: solo modelos de
teléfono y TAC que ya están publicados.

| Archivo | De dónde |
|---|---|
| `tac_full_muestra.csv` | Ocho renglones de `tac_full.csv` (proyecto *tac-database*, MIT), con los casos raros del formato: TAC sin ceros a la izquierda, renglón de sección, año pegado a la clave, nombre comercial después de la clave. El primero es el TAC del ejemplo de Benji. |
| `wikidata_search_s25_ultra.json` | `wbsearchentities` de Wikidata con «Samsung Galaxy S25 Ultra». |
| `wikidata_entity_s25_ultra.json` | `wbgetentities` del elemento Q131860835 (nombre, foto P18 y artículo de Wikipedia). |
| `wikipedia_parse_s25.json` | `action=parse` (sección 0) del artículo «Samsung Galaxy S25», al que redirige «Samsung Galaxy S25 Ultra»: el cuadro de la serie completa. |
| `wikipedia_parse_iphone_17_pro.json` | `action=parse` (sección 0) del artículo «iPhone 17 Pro», grabado el 02/12/2026: listas dentro del cuadro (capacidades seguidas de «NVMe», colores con muestra, SIM por región). |
| `commons_imageinfo_s25_ultra.json` | `prop=imageinfo` de Commons para la foto (640 px, autor y licencia CC BY-SA 4.0). |

Wikidata y Wikipedia publican su contenido con licencias libres (CC0 y
CC BY-SA). Para volver a grabarlas basta repetir las mismas peticiones con
el User-Agent de `DEVICE_CATALOG_USER_AGENT`.
