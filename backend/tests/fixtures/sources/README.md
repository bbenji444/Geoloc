# Respuestas grabadas de las fuentes

Un archivo por fuente (`fuente_a.json`, `fuente_b.json`). Cada llave es un
identificador de ejemplo y su valor, la respuesta de la fuente:

- un objeto: la fuente conoce el identificador (con o sin coordenadas);
- `"unavailable"`: la fuente falla (sirve para probar el aviso de error);
- si el identificador no está en el archivo: «Sin resultados».

**Todo es de ejemplo y anonimizado** (CLAUDE.md §7): ni identificadores ni
coordenadas de consultas reales.

Los nombres de campo (`label`, `recordCode`, `sectorCode`, `carrierCode`,
`lat`, `lng`, `externalUrl`) son provisionales. VERIFICAR: el formato crudo
real se confirma con una respuesta del servicio interno (especificación,
sección 7.3); cuando llegue, se graba aquí tal cual y solo cambia
`app/adapters/sources/fixture_source.py`.

Los usa la API con `SOURCE_MODE=fixture` (el único modo por ahora) y las
pruebas.

| Identificador | Fuente | Caso |
|---|---|---|
| `REF-1001` | fuente_a | con coordenadas (Ciudad de México) |
| `REF-1002` | fuente_a | coordenadas vacías → «Sin coordenadas» |
| `REF-1003` | fuente_a | 0, 0 → «Sin coordenadas» |
| `REF-FALLA` | fuente_a | la fuente falla |
| `REF-2001` | fuente_b | coordenadas como texto (Guadalajara) |
| `REF-2002` | fuente_b | coordenadas nulas → «Sin coordenadas» |
| cualquier otro | las dos | «Sin resultados» |
