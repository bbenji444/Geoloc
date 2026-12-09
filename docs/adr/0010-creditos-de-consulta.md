# ADR-0010: Créditos de consulta

- **Estado:** aceptado (07/12/2026), por pedido de Benji. Pantalla y servidor listos. El «1 crédito por consulta» y el cobro del modo de las dos compañías los reemplaza el [ADR-0011](0011-precio-por-compania.md) (precio por compañía, una sola compañía por consulta).
- **Fase:** F5.

## Contexto

Benji (07/12/2026):

> «Vamos a empezar a ocupar créditos. […] cada consulta se va a hacer que se gaste un crédito. Nosotros tenemos que tener la opción como superadministradores o superusuarios, en poder modificar estos créditos a cada usuario. Los superusuarios tienen créditos infinitos, pero los usuarios van a estar limitados acorde a lo que nosotros pongamos, y ellos desde su panel de usuarios normales pueden comprar más créditos. Deja la interfaz funcionando, o sea el frontend, y ahorita lo ajustamos al backend.»

Y respondió a las preguntas:

- **Comprar** = pedirle créditos a un superusuario, que aprueba o rechaza; el pago se arregla por fuera.
- **Gasta** toda consulta que respondió la compañía (con o sin ubicación). Un error de la compañía o una consulta cancelada no gastan.
- **Sin créditos:** no deja buscar y lo dice; las automáticas se saltan la corrida y avisan.
- **Una persona nueva** empieza en 0: un superusuario le asigna los créditos.

## Decisión

1. **La pantalla:**
   - la cápsula de la sesión muestra una moneda con el saldo («∞» al superusuario), ámbar con 10 o menos y roja en 0;
   - al tocarla abre «Mis créditos»: el saldo, cómo se gastan, los paquetes (50, 100, 250 y 500) u otra cantidad con una nota, y las solicitudes con su estado;
   - Localizar no deja buscar con 0 créditos ni con menos créditos que números, y ofrece «Pedir más créditos»;
   - «Accesos → Créditos» (solo superusuarios) tiene las solicitudes pendientes (Aprobar y Rechazar), el saldo de cada persona para cambiarlo y las solicitudes ya resueltas.
2. **El contrato que se propone al servidor** (`services/credits.ts`):
   - `GET /credits/me` → `{balance, unlimited, requests[]}`;
   - `POST /credits/requests` `{amount, note}`;
   - `GET /credits/requests` (superusuario);
   - `POST /credits/requests/{id}/approve` y `/reject` (superusuario);
   - `GET /credits/users` → `{items: [{userId, balance}]}` (superusuario);
   - `PUT /credits/users/{id}` `{balance}` (superusuario).
3. **Modo demostración:** mientras el servidor responda 404 en esas rutas, todo corre en la memoria de la pestaña con datos de ejemplo, y la pantalla lo dice. Al recargar se pierde.
4. **Quien decide es el servidor.** La pantalla solo frena y avisa; el servidor revisa y cobra:
   - **antes de preguntar a la compañía** (`RunLookup.prepare`) revisa que alcancen los créditos para esta consulta y las que la persona aún tiene en curso (una lista de 30 con 10 créditos no lanza las 30). Sin créditos responde **409 `insufficient_credits`** y no gasta un lugar del freno por minuto;
   - **al responder la compañía** (con o sin ubicación, o «no está») descuenta 1 crédito en una sola sentencia que nunca baja de 0. En modo automático (Telcel y Altán a la vez) se cobra una sola vez. Un error de la compañía o una cancelación no cobran. Si el cobro fallara, la consulta no se pierde (queda en la bitácora y en el log, sin el número);
   - **las búsquedas automáticas** pasan por la misma revisión: sin créditos la corrida queda «fallida» con el motivo y se manda el aviso por correo;
   - los superusuarios no se revisan ni se cobran.
5. **La base** (migración 0013): `user_credits` (saldo por persona, `CHECK balance >= 0`; sin fila es 0) y `credit_requests` (cantidad de 1 a 100 000, nota de hasta 120, pendiente, aprobada o rechazada). Seguridad por filas: cada quien lee lo suyo y crea solo sus solicitudes pendientes; cambiar saldos y decidir es del superusuario o del sistema. Aprobar solo cambia una solicitud que sigue pendiente, así que dos superusuarios no la aprueban dos veces.
6. **Bitácora:** `credit.requested`, `credit.approved`, `credit.rejected` y `credit.balance_set` (con el saldo antes y después), en el grupo «Accesos».
7. **En vivo:** cada aviso de consulta vuelve a pedir los créditos, así el saldo baja solo también cuando corre una automática.

## Alternativas consideradas

- **Pago dentro de la aplicación:** se descartó; Benji prefiere que el pago sea por fuera.
- **Esperar al servidor para hacer la pantalla:** Benji pidió verla primero.

## Consecuencias

- Las cuentas que ya existían empiezan en 0 (también «prueba»). Un superusuario tiene que asignarles saldo en «Accesos → Créditos», o no podrán buscar ni correrán sus automáticas.
- Con el servidor ya respondiendo, la pantalla deja el modo demostración sola.
