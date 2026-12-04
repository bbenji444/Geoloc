# Respuestas grabadas de las fuentes

Un archivo por fuente: `fuente_a.json` (Telcel) y `fuente_b.json` (Altán). Cada
llave es un número de ejemplo y su valor, la respuesta de la fuente:

- un objeto: la fuente conoce el número (con o sin coordenadas);
- una lista de objetos: cada consulta contesta con el siguiente y al final
  vuelve a empezar (el número demo «se mueve»);
- `"unavailable"`: la fuente falla (sirve para probar el aviso de error);
- si el número no está en el archivo: «Sin resultados».

**Todo es inventado** (CLAUDE.md §7): números `555 000 xxxx` y `556 000 00xx`,
IMEI (con el TAC del modelo y una serie inventada), cell ID y LAC
ficticios, y coordenadas de lugares públicos. Ningún dato sale de una
consulta real.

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
`5550000001`, `5550000004`, `5550006666`, `5550007777`, `5550008888`,
`5550009999` y `5560000001`, los que traen punto) contestan con lo de aquí sin ir a la
compañía: son los números de prueba para ver la animación sin gastar
consultas. **Cualquier otro número es una consulta real, pagada.**

| Número | Compañía | Caso |
|---|---|---|
| `5550000001` | Telcel | con coordenadas (Zócalo, CDMX) |
| `5550000002` | Telcel | coordenadas vacías → «Sin coordenadas» |
| `5550000003` | Telcel | 0, 0 → «Sin coordenadas» |
| `5550000004` | Telcel | con coordenadas y radio de 850 m |
| `5550000099` | Telcel | la fuente falla |
| `5550006666` | Telcel | **número demo** de la presentación (Benji, 02/12/2026): Samsung Galaxy S23 (IMEI `357189436666663`; era un iPhone 17 Pro Max, Benji pidió el S23 el mismo día), cada consulta en el siguiente de 8 puntos, del Centro a la Escandón: Garibaldi, Torre Latinoamericana, La Ciudadela, Monumento a la Revolución, Plaza Río de Janeiro y (desde el 03/12/2026, para la carpeta «Demo final») Mercado Medellín, Metro Chilpancingo y Metro Patriotismo |
| `5550007777` | Telcel | carpeta «Demo final» (Benji, 03/12/2026): iPhone 15 (IMEI `352852877777779`, TAC del iPhone 15 A3090 con serie inventada), 8 puntos del Centro sur a la Doctores y la Obrera que cierran cerca de donde empiezan: Plaza Tlaxcoaque, Metro Balderas, Arena México, Centro Médico Nacional Siglo XXI, Hospital General, Metro Obrera, Metro San Antonio Abad y Metro Pino Suárez |
| `5550008888` | Telcel | carpeta «Demo final» (Benji, 03/12/2026): Moto G54 5G (IMEI `353361268888889`, TAC del Moto G54 5G XT2343-2 con serie inventada; era un Moto G84, pero el G84 no tiene artículo en Wikipedia y su ficha salía sin foto ni datos, Benji, 03/12/2026), 8 puntos de la San Rafael por Reforma a la Roma Norte: Metro San Cosme, Insurgentes y Sullivan, Ángel de la Independencia, Torre Mayor, Metro Sevilla, Colima y Salamanca, Glorieta de Insurgentes y Génova y Hamburgo |
| `5550009999` | Altán | carpeta «Demo final» (Benji, 03/12/2026, en lugar de «YO»): Redmi Note 13 (Android 14), sin IMEI como toda respuesta de Altán, 8 puntos de la Narvarte a la Del Valle y San Pedro de los Pinos: Metro Etiopía, Metro Eugenia, Parque de los Venados, Metro Zapata, Parque Hundido, WTC, Metro San Antonio y Metro San Pedro de los Pinos |
| `5560000001` | Altán | con coordenadas (Guadalajara) |
| `5560000002` | Altán | coordenadas nulas → «Sin coordenadas» |
| cualquier otro | las dos | «Sin resultados» |
