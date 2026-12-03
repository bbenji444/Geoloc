# ADR-0006: Búsquedas automáticas cada X minutos y con rango de fechas

- **Estado:** propuesto (02/12/2026). Lo pidió Benji; falta que apruebe los detalles marcados abajo (el mínimo de 10 minutos, el tope por fecha y el corte en la medianoche del último día).
- **Fase:** F7 (ajuste de la F6).
- **Amplía:** el punto 1 del [ADR-0002](0002-busquedas-automaticas.md) (el horario). Lo demás del ADR-0002 sigue igual.

## Contexto

Benji (02/12/2026):

> «Actualmente tenemos a qué hora me gustaría que se hiciera, y puedo agregar varias horas, pero también quiero opciones como intervalo de cada 20 minutos, cada 30, etcétera, y que pongamos un intervalo de fechas, por ejemplo, desde el 4 de diciembre hasta el 8 de diciembre, porque actualmente solo me deja activarlo desde que lo hago hasta finalizarlo. […] Lo que tenemos actualmente de los días está bien, pero quiero que el usuario tenga muchas opciones. Por ejemplo, quiero que haga 6 geolocalizaciones del día jueves cada 30 minutos a partir de las 2 de la tarde.»

El ADR-0002 había elegido horas fijas, como el monitor: hasta 8 al día, con al menos 60 minutos entre ellas, y había descartado «cada N horas» porque con horas fijas «se sabe de antemano cuántas consultas va a gastar». Con esas reglas el ejemplo de Benji no se puede armar: 14:00 y 14:30 están a menos de 60 minutos.

La búsqueda corría desde que se guardaba hasta su fecha de fin (obligatoria, a 30 días o menos).

## Decisión

1. **Dos formas de elegir las horas** (`schedule_mode`):
   - **Horas fijas** (`times`): lo de la F6, sin cambios (hasta 8 al día y al menos 60 minutos entre ellas).
   - **Cada X minutos** (`interval`): una hora de inicio, cada cuánto (10, 15, 20, 30, 45, 60, 90 o 120 minutos en la pantalla, o cualquier otro de 10 a 720) y hasta cuándo: **por cantidad** («6 consultas») o **por hora de fin** («hasta las 16:30»). Una hora de fin antes que la de inicio es del día siguiente (de 22:00 a 02:00).
2. **Días como ahora** (L a D; ninguno = todos). En cada X minutos, el día es el **día en que arranca la serie**: «los jueves desde las 23:30 cada 30 minutos, 3 veces» corre el jueves a las 23:30 y el viernes a las 00:00 y 00:30.
3. **Rango de fechas opcional:** «Desde» (nuevo, `starts_on`) y «Hasta» (la fecha de fin de siempre). Sin «Desde», corre desde que se guarda, como antes. El rango vale para la **fecha de cada corrida**: antes del «Desde» o después del «Hasta» no corre ninguna. Al pasar el «Hasta» se apaga sola, igual que antes. *Por confirmar:* una serie que cruza la medianoche del último día se corta ahí.
4. **Topes:**
   - El intervalo más corto es de **10 minutos**, el margen del reloj (`DUE_GRACE`): con menos, dos corridas caerían dentro del mismo margen y un reloj atrasado lanzaría las dos juntas; además, una consulta real tarda de 30 s a 4 min. *Por confirmar.*
   - Una búsqueda de cada X minutos hace **hasta 48 consultas al día** (el tope del superusuario) y su serie cabe en un día (cantidad × intervalo ≤ 24 horas).
   - El tope de la persona (12 al día; superusuario, 48) se suma ahora **por fecha** (la fecha con más consultas de hoy a 30 días), no por día de la semana: con rangos de fechas, dos búsquedas que no coinciden en fechas no se suman. Cada corrida cuenta en su fecha. *Por confirmar.*
   - Una búsqueda prendida tiene que tener al menos una corrida por hacer (al crearla, al cambiar su regla o al volver a prenderla).
5. **Cómo se guarda** (migración `0009`, solo agrega): `schedule_mode` (por omisión `times`, así las de antes no cambian), `interval_start`, `interval_minutes`, `interval_count`, `interval_end` y `starts_on`. En cada X minutos, `times` se sigue llenando con las horas del día que salen de la regla, para que lo que ya la lee (la carpeta de un caso, sus reportes) siga sabiendo a qué horas corre. La base vuelve a revisar los topes.
6. **Un solo cálculo de las corridas:** `domain/automatic_plan.py` (`RunPlan`) dice la siguiente, las que faltan, la más reciente que ya llegó y cuántas caen en una fecha. Lo usan la tarjeta, el tope y el reloj. La pantalla repite el mismo cálculo (`ui/automaticPlan.ts`) para la vista previa, con los mismos ejemplos en sus pruebas; quien decide es el servidor.
7. **Vista previa antes de guardar:** el formulario dice la regla en palabras («Los jueves, cada 30 minutos de 14:00 a 16:30 (6 consultas), hasta el 31/12/2026») y las próximas consultas («jue 03/12: 14:00, 14:30, 15:00…»), con el total y el tope a la vista.

## Alternativas consideradas

- **Guardar solo `times` (convertir el intervalo en horas fijas).** Es lo que hace «Seguir cada X minutos» de los casos. No sirve para una serie que pasa de la medianoche con días elegidos (las 00:00 del jueves no son la madrugada del viernes) ni recuerda si se eligió cantidad u hora de fin al editar. Se guarda la regla y, además, las horas del día.
- **Un intervalo mínimo de 1 o 5 minutos.** Una consulta real tarda hasta 4 minutos y el reloj revisa cada minuto con 10 de margen: se encimarían.
- **Seguir sumando el tope por día de la semana.** Es más sencillo, pero con rangos de fechas castiga a quien programa dos búsquedas en semanas distintas.
- **Que el rango se aplique al día en que arranca la serie.** Correría una consulta el día después del «Hasta», cuando la búsqueda ya se ve como «Terminó».
- **Una expresión tipo cron.** Es lo más flexible, pero los analistas no la leen sin capacitación.

## Consecuencias

- El punto 1 del ADR-0002 queda ampliado: las horas fijas siguen igual, y «cada N minutos», que se había descartado, entra con su gasto a la vista antes de guardar.
- La API acepta y regresa `mode`, `interval` (`start`, `everyMinutes`, `count` o `until`; regresa también `last` y `crossesMidnight`) y `startsOn`. Sin `mode`, se entiende `times`: lo que se mandaba antes sigue funcionando.
- La migración `0009` es aditiva. Mientras la API de la máquina siga con el código de antes, no conviene editar desde su pantalla una búsqueda de cada X minutos: el código viejo no conoce la regla y solo cambiaría sus horas.
- Las pruebas del cálculo cubren el ejemplo de Benji, el rango del 4 al 8, el cruce de medianoche, los topes y un cambio de horario (la Ciudad de México ya no tiene, pero el cálculo trabaja con hora de pared y no se rompe si lo hubiera).
- El correo de aviso y el reporte por correo no cambian: dicen la hora de la corrida, no la regla.
