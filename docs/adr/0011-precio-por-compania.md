# ADR-0011: Precio por compañía y una sola compañía por consulta

- **Estado:** aceptado (07/12/2026), por pedido de Benji. Reemplaza en el ADR-0010 el «1 crédito por consulta» y el cobro del modo de las dos compañías.
- **Fase:** F5.

## Contexto

Benji (07/12/2026):

> «La sección de créditos debe de estar configurada de tal forma que nosotros podamos editar cuánto cuesta cada consulta… cuánto va a costar una consulta Telcel, una consulta al TAN. Debes de añadir nuevas compañías por si en el futuro yo quiero tener AT&T o alguna otra cosa y yo poder editar los costos. También al momento de confirmar cada petición debe de venir cuántos créditos se les van a descontar de su saldo. Ahorita yo te dije que es 1 por consulta, pero pues ten en cuenta que esto puede cambiar en el futuro… Desde ahí mismo nosotros podemos aceptar y denegar créditos y recargarle créditos a los demás. Hazme todo un panel bien estructurado.»

Y sobre el modo que preguntaba a Telcel y Altán a la vez:

> «No se pueden consultar las 2 al mismo tiempo, para eso nosotros previamente ya definimos qué compañía es y no estresamos al sistema.»

## Decisión

1. **Un precio por compañía** (migración 0014, tabla `credit_prices`): clave (`fuente_a`, `fuente_b` o la que sale del nombre de una nueva: «AT&T» → `att`), nombre (único sin importar mayúsculas, hasta 40 caracteres) y precio de 0 a 1 000 créditos. Arranca con Telcel y Altán a 1, lo que se cobraba antes.
   - **0 es gratis:** no se revisa ni se cobra.
   - Una compañía sin precio cuesta `CREDITS_PER_LOOKUP` (1).
   - Todos leen los precios (la pantalla los necesita para avisar); cambiarlos es solo del superusuario o del sistema (seguridad por filas).
2. **Compañías nuevas «Sin conectar»:** se pueden agregar y ponerles precio, pero no se consultan hasta que exista su adaptador. Las conectadas (Telcel y Altán) no se pueden quitar (409 `credit_price_conflict`).
3. **Una sola compañía por consulta:** `POST /lookups` exige `source` (422 sin ella). El caso de uso conserva el camino de las dos a la vez solo por si llegara de algún lado; si llegara, cuesta lo de la más cara.
4. **Cobro:** al responder la compañía (con o sin ubicación, o «no está») se descuenta **el precio de esa compañía** en ese momento. Errores y cancelaciones siguen sin cobrar.
5. **Revisión antes de preguntar:** el saldo tiene que alcanzar para esta consulta más lo que costarán las que la persona tiene en curso, cada una con el precio de su compañía.
6. **Rutas nuevas:**
   - `GET /credits/prices` → `{items: [{code, name, cost, connected}]}` (cualquier persona);
   - `POST /credits/prices` `{name, cost}` (201), `PUT /credits/prices/{code}` `{cost}`, `DELETE /credits/prices/{code}` (204), solo superusuarios;
   - `POST /credits/users/{id}/top-up` `{amount}`: **recargar** suma al saldo (el `PUT /credits/users/{id}` sigue para dejar una cantidad exacta).
7. **Bitácora:** `credit.price_added`, `credit.price_changed` (antes y después), `credit.price_removed` y `credit.topped_up` (antes y después).
8. **La pantalla:**
   - cada confirmación (Localizar, volver a buscar, reintentar, automáticas y «Seguir» de Casos) dice «Esto descontará N créditos de tu saldo (consultas × precio, compañía)», cuántos quedarán, que esa compañía no cobra, o que al superusuario no se le descuentan;
   - «Mis créditos» dice lo que cuesta cada compañía conectada;
   - «Accesos → Créditos» queda en secciones: resumen (solicitudes pendientes, créditos en saldos, personas sin créditos), precio por consulta (cambiar, agregar y quitar compañías), solicitudes (Aprobar y Rechazar), saldo de cada persona («Recargar» suma; «Ajustar» deja una cantidad exacta) e historial.

## Alternativas consideradas

- **Un solo precio para todas:** se descartó; Benji quiere que Telcel y Altán puedan costar distinto.
- **Precio guardado en el `.env`:** se descartó; cambiarlo pediría reiniciar el servicio y no quedaría en la bitácora.
- **Seguir ofreciendo las dos compañías a la vez:** se descartó por lo que dijo Benji: la compañía se sabe antes y así no se estresa al sistema.

## Consecuencias

- Un cambio de precio vale desde la siguiente consulta; lo ya cobrado no cambia.
- Agregar una compañía no la conecta: hace falta su adaptador y su clave en `LookupSource`.
- Quien llame a `POST /lookups` sin `source` (scripts viejos) recibe 422.
