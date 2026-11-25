# ADR-0001: Copiar las piezas del monitor en lugar de un paquete compartido

- **Estado:** aceptado (25/11/2026). Benji: «apruebo las tres recomendaciones».
- **Fase:** F0.

## Contexto

El módulo nuevo tiene que verse y comportarse igual que el Monitor de Noticias: el mismo globo, las mismas animaciones, los mismos botones, los mismos textos y el mismo acceso por llave detrás del gateway de Oráculo. Benji (25/11/2026): «tiene que estar homologado con el resto de los módulos… que ocupemos los mismos botones, textos, etc.».

Todo eso ya existe en `../monitor-noticias`:

- **Globo:** `frontend/src/map/`, unas 3,500 líneas con pruebas.
- **Kit de interfaz:** `frontend/src/components/ui/` (`HudButton`, `HudPanel`, `HudSelect`, `HudChip`, `HudDock`…).
- **Estilos:** `hud.css` y `mando.css`.
- **Acceso:** el frontend y el backend de usuarios, llaves, gateway y freno de intentos.

El monitor:

- **Está en producción** desde el 20/11/2026, en la VM 108, detrás de Oráculo.
- **No tiene sus piezas separadas.** Viven dentro de su aplicación y algunas conocen conceptos de noticias, por ejemplo `newsLayers.ts` o los filtros del Centro de mando.

Hay dos formas de reutilizarlas.

## Decisión

**Copiar** las piezas al repositorio nuevo. Tres condiciones hacen que la copia se pueda rastrear:

1. **Copia sin cambios, en su propio commit.** El mensaje lleva una línea `Origen: monitor-noticias@<commit> <ruta>` por grupo de piezas. Cualquier adaptación va en un commit aparte, así el diff separa lo que es del monitor de lo que es nuestro.
   - **La línea `Origen:` no se escribe dentro de los archivos.** Así cada archivo queda idéntico byte por byte al del monitor y se puede comprobar con su huella.
   - **Ese commit no compila solo.** Las piezas no levantan sin el esqueleto, que llega en los commits siguientes. Es la única excepción a la regla de `CLAUDE.md` 4.2 de que cada commit compile y pase pruebas por sí solo, y se acepta porque el valor de ese commit es que el diff muestre la copia pura.
2. **Inventario vivo** en `docs/piezas-del-monitor.md`. Por cada pieza dice:
   - el archivo;
   - el commit de origen;
   - su huella SHA-256 al copiarla;
   - si se adaptó y por qué.
3. **Se copia con `git archive` del commit `a745797`** (rama `feat/f12-gateway-oraculo` del monitor). Así se lee el historial sin cambiar la rama ni los archivos de trabajo del monitor.
   - **Por qué ese commit y no `develop` (`508ef0c`):** `develop` todavía no tiene los 18 commits de acceso del 20/11/2026 (una sola llave por persona, cerrar sesión con Oráculo, freno de intentos detrás del gateway), y esos commits son los que funcionan hoy con Oráculo.
   - Las copias siguientes salen del commit de `develop` que corra en la VM, una vez que esos cambios se integren.

**No se modifica nada del monitor** (`CLAUDE.md`, sección 3).

**Cuándo se revisa:** al cerrar cada fase del monitor, se comparan las piezas del inventario contra su origen y se decide si se traen los cambios, cada uno con su commit.

## Alternativas consideradas

### Paquete compartido

Sacar las piezas a un paquete propio (por ejemplo `@oraculo/hud` y `@oraculo/globo` en un repositorio o *workspace* aparte) que usen los dos módulos.

- **Pros:**
  - una sola fuente de verdad: un arreglo en el botón llega a los dos módulos;
  - escala mejor si después hay un tercer o cuarto módulo con el mismo aspecto.
- **Contras:**
  - **toca el monitor en producción:** hay que mover su código al paquete, cambiar sus importaciones y volver a desplegarlo;
  - primero hay que separar las piezas de lo que conocen de noticias, un refactor grande antes de escribir una línea del módulo nuevo;
  - suma infraestructura que hoy no existe: dónde se publica el paquete, cómo se versiona y cómo lo instala la VM sin internet abierto;
  - un cambio pensado para un módulo puede romper el otro sin que nadie lo note.
- **Se descartó por ahora:** el costo y el riesgo se pagan hoy, y el beneficio solo aparece con más módulos o con cambios frecuentes al kit.

### Importar directo desde la carpeta del monitor

Por ejemplo, un alias de Vite a `../monitor-noticias/frontend/src/components/ui`.

- **Pros:** sin copia y sin paquete.
- **Contras:**
  - acopla los repositorios a la estructura de carpetas de la PC;
  - en la VM habría que clonar también el monitor;
  - cualquier cambio en el monitor rompe el módulo nuevo sin aviso.
- **Se descartó:** es lo peor de las dos opciones anteriores.

### Reescribir las piezas desde cero

- **Contras:** es justo lo que pide no hacer la homologación, y tira miles de líneas ya probadas.
- **Se descartó.**

## Consecuencias

- **Arranque rápido sin riesgo para el monitor:** el módulo nuevo se construye sin tocar producción.
- **Código duplicado:** un arreglo en un `HudButton` del monitor no llega solo aquí. El inventario y la revisión por fase son el control. Si la revisión se olvida, los dos módulos se ven distintos con el tiempo.
- **Cuándo pasar al paquete compartido:** si aparece un **tercer módulo** con el mismo aspecto, o si las revisiones encuentran cambios en el kit **más de una vez por mes**, conviene ese paso. Se haría con un ADR nuevo que reemplace a este, y el inventario dirá exactamente qué mover.
- **Licencias:** las piezas son del mismo equipo, pero el mapa base (Protomaps/OpenStreetMap) y las texturas NASA llevan su atribución. `map/attribution.ts` se copia con ellas.
