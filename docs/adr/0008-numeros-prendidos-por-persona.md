# ADR-0008: Los números prendidos de cada carpeta se guardan en el servidor, por persona

- **Estado:** propuesto (05/12/2026), pendiente de la revisión de Benji.
- **Fase:** F7 (ajuste).

## Contexto

En «Números del caso» cada número tiene un ojo para prenderlo o apagarlo en el mapa del trayecto, y uno de ellos es el principal (el que sigue la cámara). Hasta ahora eso vivía solo en la memoria de la pestaña (`store/cases.ts`): al recargar la página, o al salir de la carpeta y volver, quedaba prendido solo el principal.

Benji (05/12/2026): «Lo que yo quiero para cada usuario es que si antes de salir de la carpeta dejaste prendido, por ejemplo, el morado y el rojo, cuando vuelvas a entrar estén prendidos esos dos. Si dejé prendidos todos, van a estar todos.»

Dos reglas pesan:

- El navegador no guarda números (especificación, sección 8): `localStorage` no puede llevar la lista de prendidos.
- El superusuario ve las carpetas de todos, pero solo para leer (ADR-0003). Lo que él prenda en la carpeta de otra persona no debe cambiar lo que ve la dueña.

## Decisión

1. **Se guarda en PostgreSQL, por persona y por carpeta** (migración `0011`, tabla `case_shown_numbers`): una fila por número prendido, con `user_id` de quien mira y `watching` en el principal (a lo más uno por persona y carpeta, con un índice único parcial). Sin filas es «nunca se guardó».
2. **El número se apunta por su id** (`case_numbers.id`), sin repetir el teléfono. La llave foránea es doble, `(case_number_id, case_id)` → `case_numbers (id, case_id)`, para que la carpeta de la fila sea siempre la del número, con `ON DELETE CASCADE`: quitar un número de la carpeta lo apaga en la vista de todas las personas. Volver a agregarlo crea otro renglón, así que entra apagado.
3. **Seguridad por filas: cada quien lee y escribe solo las suyas**, también el superusuario. Nadie necesita leer la vista de otra persona.
4. **API:** `GET /cases/{id}/view` y `PUT /cases/{id}/view` con `{shown, watching}` en el cuerpo (nunca en la URL). `PUT` reemplaza la vista entera; los números que ya no están en la carpeta se ignoran. Vale en carpetas cerradas y ajenas (las que la persona puede ver). Como no cambia el caso, **no va a la bitácora ni deja aviso en vivo** (ADR-0007). Dos guardados de la misma persona y carpeta a la vez se turnan con un candado de la transacción (`pg_advisory_xact_lock`).
5. **En la pantalla:** al abrir la carpeta se pide la vista y se prende lo guardado (los números que ya no existen se ignoran; si no queda ninguno, el principal). Cada cambio del ojo o del principal se guarda medio segundo después del último toque, y al salir de la carpeta si quedó uno pendiente. Si guardar falla, no se avisa ni se rompe nada: lo elegido se queda en la memoria de la pestaña. Si leer la vista falla, la carpeta abre como antes (solo el principal) y esa visita no guarda, para no pisar lo guardado con lo de fábrica.

## Alternativas consideradas

- **`localStorage`.** Lo más sencillo y sin migración, pero guarda números en el navegador (sección 8), no sigue a la persona a otra computadora y no distingue entre personas que comparten equipo.
- **Guardar la vista en la carpeta (`cases`).** Una sola vista por carpeta: el superusuario le cambiaría lo que ve a la dueña, y no se podría guardar en una carpeta ajena (solo la dueña cambia `cases`).
- **Guardar los teléfonos prendidos en un arreglo (`text[]`) por persona y carpeta.** Una fila en lugar de varias, pero repite los números, no se limpia sola al quitar uno y la base no puede revisar que pertenezcan a la carpeta.
- **Incluir la vista en `GET /cases/{id}`.** Ahorra una petición, pero la carpeta se vuelve a pedir con cada aviso en vivo y cada minuto; la vista solo se necesita al abrirla. Por separado, su caché y su guardado no se mezclan con los cambios de la carpeta.

## Consecuencias

- Al volver a una carpeta (o al recargar), cada persona ve prendidos los números que dejó. El superusuario conserva su propia vista en las carpetas ajenas.
- Una petición más al abrir una carpeta y un `PUT` por ráfaga de cambios del ojo. No hay tráfico mientras nadie toca nada.
- Dos pestañas de la misma persona en la misma carpeta: gana el último guardado; la otra pestaña lo verá la próxima vez que abra la carpeta.
- Los colores elegidos y el periodo siguen solo en la memoria de la pestaña; si Benji los quiere recordar igual, cabrían en la misma tabla o en una hermana.
- **Al integrar:** aplicar la migración `0011` a la base de desarrollo (`make migrate`).
