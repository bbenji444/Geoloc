# Respuestas grabadas de las fuentes

Un archivo por fuente: `fuente_a.json` (Telcel) y `fuente_b.json` (Altán). Cada
llave es un número de ejemplo y su valor, la respuesta de la fuente:

- un objeto: la fuente conoce el número (con o sin coordenadas);
- una lista de objetos: cada consulta contesta con el siguiente y al final
  vuelve a empezar (el número demo «se mueve»);
- `"unavailable"`: la fuente falla (sirve para probar el aviso de error);
- si el número no está en el archivo: «Sin resultados».

**Todo es inventado** (CLAUDE.md §7): números `555 000 00xx` y `556 000 00xx`,
IMEI, cell ID y LAC ficticios, y coordenadas de lugares públicos. Ningún dato
sale de una consulta real.

El formato (nombres de campo, todo como texto) es el de una respuesta real de
Telcel que mostró Benji el 26/11/2026: `CELLID`, `IMEI`, `LAC`, `LATITUD`,
`LONGITUD`, `MCC`, `MNC`, `NUMERO_OBJETIVO`, `MODELO` y `GOOGLE_MAPS`.
Altán (respuesta real que mostró Benji el 26/11/2026) usa los mismos nombres
pero **no trae `IMEI`**, y `MODELO` viene como «Equipo (sistema)», por ejemplo
`iPhone (iOS 26.0.0)`.
VERIFICAR: `RADIO` no viene en ninguna de las dos; está aquí solo para probar
el círculo de cobertura si algún día la API lo envía.

Los usa la API con `SOURCE_MODE=fixture` y las pruebas. Con
`SOURCE_MODE=http`, los números de `SOURCE_TEST_NUMBERS` (de fábrica
`5550000001`, `5550000004`, `5550006666` y `5560000001`, los que traen
punto) contestan
con lo de aquí sin ir a la compañía: son los números de prueba para ver la
animación sin gastar consultas.

| Número | Compañía | Caso |
|---|---|---|
| `5550000001` | Telcel | con coordenadas (Zócalo, CDMX) |
| `5550000002` | Telcel | coordenadas vacías → «Sin coordenadas» |
| `5550000003` | Telcel | 0, 0 → «Sin coordenadas» |
| `5550000004` | Telcel | con coordenadas y radio de 850 m |
| `5550000099` | Telcel | la fuente falla |
| `5550006666` | Telcel | **número demo** de la presentación (Benji, 02/12/2026): Samsung Galaxy S23 (IMEI `357189436666663`; era un iPhone 17 Pro Max, Benji pidió el S23 el mismo día), cada consulta en el siguiente de 5 puntos del Centro: Garibaldi, Torre Latinoamericana, La Ciudadela, Monumento a la Revolución y Plaza Río de Janeiro |
| `5560000001` | Altán | con coordenadas (Guadalajara) |
| `5560000002` | Altán | coordenadas nulas → «Sin coordenadas» |
| cualquier otro | las dos | «Sin resultados» |
