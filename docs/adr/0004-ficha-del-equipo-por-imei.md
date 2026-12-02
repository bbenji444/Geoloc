# ADR-0004: Ficha del equipo por IMEI con fuentes públicas y gratuitas

- **Estado:** propuesto (01/12/2026), para revisión de Benji.
- **Fase:** F7.

## Contexto

Benji (01/12/2026) pidió que, al tocar el **IMEI** en una ficha de resultado, se vea la **foto del teléfono** y sus **características**: marca, modelo, año, pantalla, procesador, memoria, cámaras, batería, red y bandas, sistema operativo. Condiciones:

- los datos salen **de internet y gratis** (sin llaves de pago);
- **solo sale el TAC** (los primeros 8 dígitos del IMEI), nunca el IMEI completo;
- nada de saltarse CAPTCHAs, Cloudflare u otra protección anti-bots; tráfico mínimo y User-Agent honesto;
- el IMEI no va en ningún log.

El TAC (3GPP TS 23.003) identifica marca y modelo y es el mismo para millones de equipos: por sí solo no identifica a una persona. Aun así, se decidió que ni siquiera el TAC salga a internet cuando no hace falta.

Un TAC no dice nada útil por sí mismo: primero hay que saber **qué modelo es** (TAC → marca y modelo) y luego **cómo es ese modelo** (modelo → características y foto). Son dos problemas con fuentes distintas.

## Decisión

### 1. TAC → marca y modelo: la lista pública *tac-database*, guardada en la base

- Fuente: `tac_full.csv` de [MoazEb/tac-database](https://github.com/MoazEb/tac-database), **licencia MIT**. El 01/12/2026: 275 847 TAC, 12.5 MB, columnas `Brand,TAC,SPECS`. Junta la base de Osmocom, listas de operadores y contribuciones.
- Se baja **completa una sola vez** y se guarda en PostgreSQL (`device_tacs`). Se refresca en segundo plano cada `DEVICE_TAC_REFRESH_DAYS` (30) días; si el refresco falla, sigue la lista anterior.
- Así **el TAC nunca sale a internet**: la búsqueda TAC → modelo es una consulta a nuestra base.
- Ejemplo real (TAC del ejemplo de Benji): `35194922` → «SAMSUNG GALAXY S25 ULTRA, Samsung SM-S938B, SM-S938B, 2025» → Samsung Galaxy S25 Ultra, clave SM-S938B, 2025.

### 2. Modelo → características y foto: Wikimedia (Wikidata, Wikipedia en inglés, Commons)

Con el **nombre del modelo** (no el TAC), se consulta:

1. **Wikidata** `wbsearchentities` + `wbgetentities`: el elemento del modelo (etiqueta o alias exacto y una descripción de teléfono o tableta), su foto (P18) y su artículo en Wikipedia.
2. Si Wikidata no lo tiene, **Wikipedia** `list=search`, con una regla estricta: todas las palabras del título deben estar en el nombre del modelo, con al menos dos palabras, 60 % de cobertura y los números presentes. Así «Galaxy S25» no se confunde con «Galaxy S24».
3. **Wikipedia** `action=parse&section=0`: el *infobox* del artículo. De él se leen las características y se agrupan en secciones (General, Pantalla, Procesador, Memoria, Cámaras, Batería, Red y conectividad, Sistema, Sensores y sonido). Los artículos de serie («Samsung Galaxy S25» cubre S25, S25+ y S25 Ultra) traen renglones por variante en negritas; se quedan solo los del modelo pedido.
4. **Commons** `imageinfo`: una miniatura de 640 px de la foto (en `thumb.wikimedia.org`) con su **autor y licencia**, que se muestran en la ficha porque CC BY-SA lo exige. Si no hay P18, se usa `pageimages` con `pilicense=free`.

Los datos de Wikipedia son CC BY-SA; la ficha muestra de dónde salió cada dato, con su enlace.

### 3. Caché por TAC en PostgreSQL

- Migración `0007` (después de `0005`): tablas `device_tac_lists`, `device_tacs` y `device_profiles` (la ficha armada y la foto en `bytea`, única por TAC). Sin RLS: no guardan datos personales ni el IMEI.
- Vigencia: 180 días una ficha con características (`DEVICE_CACHE_DAYS`); 7 días una ficha sin características o un TAC que no está en la lista (`DEVICE_PARTIAL_CACHE_DAYS`), y antes si llega una lista más nueva.
- Si Wikimedia no responde, la ficha sale **a medias** (marca, modelo y año de la lista) y **no se guarda**, para reintentar en la siguiente consulta.
- La foto se sirve desde nuestra API por el **id de la ficha** (`GET /api/v1/devices/images/{id}`), no por IMEI ni por TAC. El navegador nunca habla con Wikimedia.

### 4. Forma del código (hexagonal)

- Dominio `domain/devices.py`: `tac_of`, `CachePolicy`, `DeviceProfile`, errores propios.
- Puertos `application/ports/device_catalog.py`: `TacListPort`, `TacDirectoryPort`, `DeviceCatalogPort`, `DeviceCachePort`.
- Caso de uso `LookUpDevice`: un candado por TAC (dos analistas con el mismo TAC esperan una sola búsqueda).
- Adaptadores `adapters/devices/`: `CatalogHttp` con timeout, reintentos con *backoff* exponencial (respeta `Retry-After` hasta 10 s), límite de concurrencia (2) y tope de tamaño; `TacDatabaseList`; `WikimediaCatalog`.
- API: `POST /api/v1/devices/lookup` con el IMEI **en el cuerpo**.

### 5. No hace falta un IMEI sintético

Ninguna fuente elegida pide un IMEI de 15 dígitos: la lista se baja completa y Wikimedia se consulta por nombre. Por eso no se implementó el IMEI sintético (TAC + relleno + dígito de Luhn) que permitía la instrucción. Si en el futuro se agrega una fuente que lo exija, se genera ahí, en su adaptador.

## Alternativas consideradas

| Fuente | Qué da | Por qué no |
| --- | --- | --- |
| **GSMArena** | Las fichas más completas y fotos de todos los modelos | Su búsqueda está detrás de un CAPTCHA (Cloudflare Turnstile) y sus términos prohíben reusar el contenido sin permiso escrito; su `license.xml` (RSL) prohíbe el uso por IA. Saltarlo está prohibido. |
| **PhoneDB** | Fichas técnicas muy detalladas | Sus datos tienen licencia comercial. |
| **imei.info** | TAC → modelo y ficha | Sus términos solo dan derecho «temporal, personal y no comercial» de ver; su consulta de IMEI usa reCAPTCHA y pide el IMEI completo. |
| **Osmocom tacdb** | TAC → modelo (CC BY-SA) | Unos 22 500 TAC, casi todos ya incluidos en *tac-database* (solo 5 no lo estaban); su certificado HTTPS no coincide con el dominio y solo funciona por HTTP sin cifrar. |
| **API de azharimm (phone-specs)** | Fichas de GSMArena en JSON | Ya no funciona; además reempaquetaba GSMArena. |
| **devicespecifications.com** | Fichas | Contenido propietario. |
| **Consultar el TAC en línea en cada búsqueda** | Siempre al día | Saca el TAC a internet en cada consulta; la lista completa en la base evita eso y es más rápida. |

## Consecuencias

- **Lo bueno:**
  - Gratis, sin llaves, con fuentes de licencia libre y crédito visible.
  - El IMEI nunca sale del servidor; el TAC tampoco (se resuelve en la base); a Wikimedia solo va el nombre del modelo.
  - Rápido después de la primera vez (caché por TAC).
- **Cobertura y modelos raros:**
  - La lista TAC cubre bien los teléfonos de marca hasta 2025. Un TAC que no está muestra «Modelo no encontrado».
  - Wikipedia tiene artículo para los modelos más vendidos (gamas altas de Samsung, Apple, Google, Xiaomi, etc.). Muchos de gama baja o regionales **no tienen artículo**. Por ejemplo, el 01/12/2026 «Redmi Note 14S» y «Motorola WEBB25» no tenían ficha. Para esos, la ficha muestra marca, modelo, clave del fabricante, año y variante (de la lista TAC), **sin foto ni características**.
  - Los valores de las características vienen **en inglés**, como los da Wikipedia («Li-ion 5000 mAh», «Android 15 with One UI 7»). Las etiquetas sí están en español. Traducir los valores queda fuera.
  - Los datos de un infobox pueden venir mezclados entre variantes cuando el artículo no los separa con negritas; la ficha lo muestra tal cual con la fuente.
- **Riesgos:**
  - *tac-database* es el proyecto de una sola persona en GitHub. Si desaparece o deja de actualizarse, la lista guardada en la base sigue funcionando; la URL se cambia en `DEVICE_TAC_LIST_URL` por otra copia o por un *fork* propio.
  - Wikimedia limita a quien hace muchas peticiones seguidas (se observó un 429 tras unas 8 peticiones rápidas). Por eso la concurrencia es 2, hay reintentos con espera, se respeta `Retry-After` y todo queda en caché. Si aun así no responde, la ficha sale a medias y se reintenta después.
  - La primera consulta tras instalar baja la lista (~12.5 MB, unos segundos); las siguientes no.
- **Configuración:** todo en variables `DEVICE_*` de `.env.example`.
