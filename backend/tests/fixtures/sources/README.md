# Respuestas grabadas de las fuentes

Un archivo por fuente: `fuente_a.json` (Telcel) y `fuente_b.json` (Altán). Cada llave es un
identificador de ejemplo y su valor, la respuesta de la fuente:

- un objeto: la fuente conoce el identificador (con o sin coordenadas);
- `"unavailable"`: la fuente falla (sirve para probar el aviso de error);
- si el identificador no está en el archivo: «Sin resultados».

**Todo es de ejemplo y anonimizado** (CLAUDE.md §7): ni identificadores ni
coordenadas de consultas reales. Los números `555 000 00xx` y `556 000 00xx`
son ficticios; la pantalla solo acepta números de 10 dígitos.

Los nombres de campo (`label`, `recordCode`, `sectorCode`, `carrierCode`,
`lat`, `lng`, `externalUrl`) son provisionales. VERIFICAR: el formato crudo
real se confirma con una respuesta del servicio interno (especificación,
sección 7.3); cuando llegue, se graba aquí tal cual y solo cambia
`app/adapters/sources/fixture_source.py`.

Los usa la API con `SOURCE_MODE=fixture` (el único modo por ahora) y las
pruebas.

| Identificador | Fuente | Caso |
|---|---|---|
| `REF-1001` o `5550000001` | fuente_a (Telcel) | con coordenadas (Ciudad de México) |
| `REF-1002` o `5550000002` | fuente_a (Telcel) | coordenadas vacías → «Sin coordenadas» |
| `REF-1003` o `5550000003` | fuente_a (Telcel) | 0, 0 → «Sin coordenadas» |
| `REF-FALLA` o `5550000099` | fuente_a (Telcel) | la fuente falla |
| `REF-2001` o `5560000001` | fuente_b (Altán) | coordenadas como texto (Guadalajara) |
| `REF-2002` o `5560000002` | fuente_b (Altán) | coordenadas nulas → «Sin coordenadas» |
| cualquier otro | las dos | «Sin resultados» |
