# ADR-0009: Búsquedas automáticas «desde, hasta y cada cuánto», sin topes

- **Estado:** propuesto (06/12/2026), por pedido de Benji; falta que lo revise en desarrollo.
- **Fase:** F5 (ajuste de la F6 y la F7).
- **Reemplaza:** en la pantalla, los dos modos del [ADR-0006](0006-automaticas-cada-x-minutos-y-rango-de-fechas.md) (horas fijas y cada X minutos) y todos los topes del [ADR-0002](0002-busquedas-automaticas.md) y del ADR-0006. Las búsquedas ya guardadas con esos modos siguen funcionando igual.

## Contexto

Benji (06/12/2026):

> «Mi jefe quería hacer una automatización a las 23:19 y otra a las 23:23 y le aparecía error, que porque el mínimo intervalo era de 60 minutos. […] Me tiene que permitir hacer lo que yo quiera en el sistema. O sea, no hay un mínimo, ni un máximo, ni nada. […] Me dijeron que así está muy saturado de botones y todo. Y es confuso para el cliente. […] Nada más va a haber una fecha inicial, una fecha final y cada cuánto tiempo quieres que se haga la automatización y ya, así de sencillo.»

El error venía de las horas fijas: al menos 60 minutos entre dos horas y hasta 8 al día (ADR-0002, copiado del monitor). Además había otros topes: cada X minutos de 1 a 720 y hasta 48 al día, 12 consultas al día por persona (48 el superusuario) y la fecha de fin a 30 días o menos. Y la pantalla tenía días de la semana, dos modos, horas como fichas, «tras N consultas» u «hora de fin» y el rango de fechas.

## Decisión

1. **Una sola regla en la pantalla** (`schedule_mode = every`): **inicio** (fecha y hora), **fin** (fecha y hora) y **cada cuánto** (un número en minutos, horas o días). La primera consulta es al inicio y luego una cada vez que pasa ese tiempo, mientras no pase del fin; el fin no tiene que caer en una corrida (de 10:00 a 10:50 cada 20 son 10:00, 10:20 y 10:40). Todo en hora de la Ciudad de México.
2. **Sin topes:** ni de horas al día, ni de minutos entre consultas, ni de consultas al día por persona, ni de días hacia adelante. Solo se pide lo que hace falta para que la regla tenga sentido:
   - cada cuánto es de **al menos 1 minuto** (el reloj corre cada minuto; menos no se puede);
   - el fin **no es antes** del inicio;
   - prendida, le queda **al menos una consulta** por hacer.
3. **Las de antes siguen igual:** el servidor sigue aceptando y corriendo `times` e `interval` (sin sus topes); al editar una de ellas, el formulario la abre con hoy en las fechas y sin horas, y al guardarla queda como `every`.
4. **Cómo se guarda** (migración `0012`, sin columnas nuevas): inicio = `starts_on` + `interval_start` (minuto del día), fin = `ends_on` + `interval_end`, cada cuánto = `interval_minutes` (pasa a `integer`: cada 30 días son 43 200 minutos), `interval_count` vacío y `times` con la hora del inicio. La base revisa las mismas tres reglas.
5. **Un solo cálculo:** `EveryPlan` en `domain/automatic_plan.py` (la siguiente, las que faltan, la más reciente que ya llegó y cuántas caen en una fecha) lo usan la tarjeta y el reloj. La pantalla repite la cuenta en `ui/automaticEvery.ts` solo para el resumen («2 consultas en total · primera: hoy 23:19 · última: hoy 23:23»); quien decide es el servidor.
6. **Cuántas al día** se sigue mostrando arriba de «Automáticas» («Llevas N consultas al día programadas»), solo como dato.

## Alternativas consideradas

- **Bajar los topes en vez de quitarlos** (por ejemplo, 1 minuto entre horas fijas): resolvía el caso del jefe pero no el pedido («no hay un mínimo, ni un máximo, ni nada») ni lo saturado de la pantalla.
- **Mantener los dos modos y agregar el tercero:** más botones, justo lo que se pidió quitar.
- **Columnas nuevas `starts_at` y `ends_at` (`timestamp`):** más claro en la base, pero obliga a migrar o duplicar lo que ya leen la carpeta de un caso y sus reportes. Con las columnas de la 0010 basta.

## Consecuencias

- El jefe puede programar a las 23:19 y a las 23:23 (de 23:19 a 23:23 cada 4 minutos) o cada minuto todo un día.
- **Riesgo de gasto:** sin tope, una búsqueda cada minuto durante un mes son 43 200 consultas reales. La confirmación sigue diciendo el total antes de guardar, y cada corrida queda en la bitácora.
- Una consulta tarda de 30 s a 4 min: con «cada minuto», varias pueden correr a la vez. El freno de las fuentes (límite de concurrencia) sigue igual.
- El margen del reloj (`DUE_GRACE`, 10 minutos) sigue igual: si el reloj se atrasa, corre solo la más reciente de las que se le pasaron; las demás quedan como omitidas.
