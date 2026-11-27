# Plan para mejorar la precisión de la ubicación

Benji, 27/11/2026: el punto que da la API queda cerca de donde está el teléfono, pero nunca en el lugar exacto. Este plan busca la causa y la forma de acercarnos lo más posible con estadística y con pruebas planeadas, no con prueba y error suelta.

Estado: E1 hecha y E2 respondida (27/11/2026, sección 8). Falta la posición real de E1 para medir el error; lo siguiente se decide con eso.

## 1. La causa principal

La API no ubica al teléfono: devuelve la posición de la **antena (celda)** que lo atiende en ese momento (`CELLID`, `LAC`, `LATITUD`, `LONGITUD`). El teléfono puede estar en cualquier punto de lo que cubre esa antena. El error es, casi entero, la distancia entre la antena y el teléfono.

Primera evidencia (27/11/2026): estando en el mismo lugar, a Benji lo atendieron dos antenas distintas en dos consultas, y sus puntos quedaron a unos 2.5 km uno del otro. Que cambie la antena es justo lo que permite combinar consultas (sección 3, punto 5).

En LTE el Cell ID se lee como «sitio × 256 + sector» (regla general, por confirmar con datos): dice qué torre es y cuál de sus antenas.

## 2. Factores, del más al menos importante

| # | Factor | Peso | ¿Se corrige? |
|---|---|---|---|
| 1 | Método: posición por celda (antena, no aparato) | Dominante: de cientos de metros (ciudad) a varios km | Solo con más datos o con otro método del operador |
| 2 | Sectores: cada sitio tiene 3 o más antenas apuntando a un lado; el teléfono está «enfrente» del sector | Error sistemático, siempre hacia el mismo lado | Sí, aprendiendo hacia dónde apunta cada sector |
| 3 | Qué antena lo toma: no siempre la más cercana (carga de la red, banda de 700/850 MHz que llega lejos, interiores, edificios, rebotes, piso) | Mucha variación entre consultas | En parte, combinando consultas |
| 4 | Hora del día: con más tráfico la red reparte teléfonos a otras antenas | Media | Se mide (se anota la hora) |
| 5 | Terreno: valle, cerros, túneles | Media-baja | Lo absorbe la calibración por celda |
| 6 | Base de datos del operador: posición con 4 decimales (~11 m) o desactualizada | Baja, salvo errores raros | Detectable con pruebas |
| 7 | Aparato y señal | Baja | — |
| 8 | Clima: la lluvia afecta frecuencias muy altas, no LTE | Casi nula | Solo se registra |

## 3. Estrategia estadística (de lo simple a lo avanzado)

1. **Medir antes de corregir.** Cada prueba guarda lo que dijo la API y dónde estaba de verdad el teléfono (su GPS, aceptado solo con precisión de 30 m o mejor). Con eso: error en metros (haversine) y rumbo de la antena a la persona.
2. **Radio honesto.** El círculo de hoy es «1 km de referencia», supuesto. Se cambia por el radio que de verdad contiene al 68% y al 95% de las posiciones reales, por tipo de zona.
3. **Corrección por celda (el «polígono» de Benji).** Por antena se acumula dónde estaban los teléfonos que atendió; el centro de esas posiciones estima mejor que la torre (el método de las bases colectivas de antenas).
4. **Sector como abanico.** Con el rumbo de las observaciones (estadística circular, von Mises) se estima hacia dónde apunta cada sector: el área pasa de círculo a abanico, más chico y del lado correcto.
5. **Combinar consultas («Afinar»).** Si la persona no se mueve, consultas repetidas caen en antenas distintas; la posición probable está donde se cruzan sus zonas (promedio ponderado por la confianza de cada una, con su elipse de error). Si los puntos están demasiado lejos entre sí, se movió y no se combinan.
6. **Después:** descartar con el mapa base zonas donde no puede haber nadie (parques, panteones, agua) y seguir a quien se mueve con un filtro de partículas.

## 4. Pruebas

Siempre con la compañía elegida (Telcel para números Telcel), no en automático: así no se hacen llamadas de Altán de más. Solo números del equipo, con su consentimiento.

| Prueba | Qué responde | Consultas aprox. |
|---|---|---|
| E1. Mismo lugar, 5 veces en una hora | ¿El punto es fijo por antena (error sistemático) o varía? ¿Cuánto cambia la antena? | 5 |
| E2. Mismo sitio, sectores distintos | ¿La API da la torre (mismo punto en todos los sectores) o el centro de cada sector? | sale de E1 y E3 |
| E3. 2–3 personas × 8–10 lugares conocidos × 2 horarios | Distribución real del error y radio calibrado | 40–60 |
| E4. Un lugar fijo, 8 consultas espaciadas | ¿Cuánto mejora combinar consultas contra una sola? | 8 |

- **Regla para parar:** cuando la mediana del error deje de moverse más de un 10% al agregar datos.
- **Metas:** que el círculo mostrado contenga de verdad al 68% de las posiciones reales, y que «Afinar» reduzca el área al menos a la mitad frente a una sola consulta.

## 5. Lo que habría que construir (con aprobación, después de E1)

- **Modo calibración** (solo equipo): consultar el propio número y guardar, con permiso, el GPS del teléfono como verdad. Tabla aparte, solo números de prueba con consentimiento y borrado programado.
- **Script de análisis:** errores, mapa de observaciones, tabla de radios y sectores calibrados.
- **En la pantalla:** radio calibrado (68% / 95%), abanico cuando se conozca el sector, y «Afinar» (N consultas en X minutos, combinadas).

## 6. Riesgos

- **Privacidad:** se guarda la ubicación real del equipo. Consentimiento por escrito, acceso solo de superusuario y borrado programado.
- **Muestra sesgada:** si solo se prueba en casa y oficina, la corrección por celda solo sirve ahí.
- **Costo:** cada consulta tarda hasta 4 minutos y hay un tope por minuto.
- **Servicios externos** (OpenCelliD, geolocalización de Google): mandarían datos de celdas a un tercero. Por el contexto de fiscalía, no sin una decisión explícita.

## 7. Preguntas abiertas

1. **La más importante:** ¿el proveedor de la API puede dar algo más que la celda (avance de tiempo, potencia de señal, antenas vecinas o posición por GPS asistido del operador)? Cualquiera baja el error de cientos de metros a decenas, más que toda la estadística.
2. ¿Quiénes hacen las pruebas, con qué números y con su consentimiento?
3. ¿Se aprueba guardar la ubicación real del equipo para calibrar?
4. ¿Cuántas consultas al día se pueden gastar en pruebas?

## 8. Bitácora de pruebas

Los resultados van aquí, resumidos y sin números de teléfono ni coordenadas de personas.

| Prueba | Fecha | Resultado |
|---|---|---|
| E1 | 27/11/2026 | 5 consultas a Telcel cada 12 min (14:10–15:00), mismo lugar, mismo número del equipo. Las 5 con punto; tardaron de 33 a 92 s (mediana 46 s). **3 celdas distintas de 2 torres:** torre A sector 4 (×2), torre A sector 1 (×2), torre B sector 1 (×1). **La misma celda siempre da exactamente el mismo punto:** el error dentro de una celda es fijo (sistemático), no ruido, así que se puede corregir por celda. Entre los dos sectores de la torre A hay ~345 m; entre torres, ~2.5 km. Falta la posición real (GPS) para medir el error de cada una. |
| E2 | 27/11/2026 | Respondida con E1: dos sectores del mismo sitio dan coordenadas distintas (~345 m), así que la API da una posición por sector, no una sola por torre. Eso permite el abanico por sector (sección 3, punto 4). |
