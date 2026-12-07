# Registros de decisiones de arquitectura (ADR)

Cada archivo documenta **una** decisión importante: el contexto, lo que se decidió, las alternativas y sus consecuencias.
Sirven para que alguien nuevo entienda _por qué_ el proyecto es como es, no solo _cómo_.

## Reglas

- Nombre: `NNNN-titulo-en-minusculas.md`, numeración consecutiva.
- Secciones obligatorias: Contexto, Decisión, Alternativas consideradas y Consecuencias.
- Un ADR aceptado no se reescribe: si la decisión cambia, se crea uno nuevo que lo reemplaza y se marca el anterior como "reemplazado por ADR-XXXX".
- Cualquier cambio a la tabla de stack de la especificación (sección 5.4) requiere un ADR.
- Las decisiones heredadas del Monitor de Noticias están listadas en la especificación (sección 14); solo se escribe un ADR aquí si este módulo se aparta de ellas.

## Índice

| ADR | Título | Estado |
| --- | --- | --- |
| [0001](0001-copiar-piezas-del-monitor.md) | Copiar las piezas visuales y de acceso del monitor en lugar de un paquete compartido | Aceptado |
| [0002](0002-busquedas-automaticas.md) | Búsquedas automáticas con un reloj dentro de la API | Aceptado (ampliado por ADR-0006) |
| [0003](0003-carpetas-de-casos.md) | Carpetas de casos y trayecto armado con las consultas guardadas | Aceptado |
| [0004](0004-ficha-del-equipo-por-imei.md) | Ficha del equipo por IMEI con fuentes públicas y gratuitas | Propuesto |
| [0005](0005-reportes-de-casos.md) | Reportes de casos y consultas en PDF y HTML interactivo | Aceptado |
| [0006](0006-automaticas-cada-x-minutos-y-rango-de-fechas.md) | Búsquedas automáticas cada X minutos y con rango de fechas | Propuesto |
| [0007](0007-avisos-en-vivo.md) | Avisos en vivo para que la pantalla se actualice sola | Propuesto |
| [0008](0008-numeros-prendidos-por-persona.md) | Los números prendidos de cada carpeta se guardan en el servidor, por persona | Propuesto |
| [0009](0009-automaticas-desde-hasta-y-cada-cuanto.md) | Búsquedas automáticas «desde, hasta y cada cuánto», sin topes | Propuesto |
| [0010](0010-creditos-de-consulta.md) | Créditos de consulta | Aceptado (precios: ADR-0011) |
| [0011](0011-precio-por-compania.md) | Precio por compañía y una sola compañía por consulta | Aceptado |
