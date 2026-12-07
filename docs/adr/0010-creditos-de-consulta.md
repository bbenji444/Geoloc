# ADR-0010: Créditos de consulta

- **Estado:** propuesto (07/12/2026), por pedido de Benji. La pantalla ya está; el servidor falta.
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
4. **Quien decide es el servidor.** La pantalla solo frena y avisa; el cobro y la revisión del saldo antes de consultar (también en las automáticas) los hará el servidor.

## Alternativas consideradas

- **Pago dentro de la aplicación:** se descartó; Benji prefiere que el pago sea por fuera.
- **Esperar al servidor para hacer la pantalla:** Benji pidió verla primero.

## Consecuencias

- Falta en el servidor:
  - una tabla de saldos y otra de solicitudes, con migración;
  - las rutas de arriba;
  - descontar un crédito al responder la compañía;
  - rechazar la consulta sin saldo;
  - saltar y avisar en las automáticas.
- Las cuentas viejas empezarán en 0 al encender los créditos. Hay que asignarles saldo antes, o dejarán de poder buscar.
