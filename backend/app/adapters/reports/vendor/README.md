# MapLibre para el reporte HTML interactivo

El reporte HTML (ADR-0005) es **un solo archivo** que se abre sin servidor. Por eso lleva MapLibre GL JS adentro: `render.py` lee estos archivos y los mete en la página.

Es la **misma versión** que usa el frontend (`frontend/package.json`, `maplibre-gl` 6.14.0), copiada sin cambios de `frontend/node_modules/maplibre-gl/` el 02/12/2026.

## Manifiesto

| Archivo | Origen (paquete `maplibre-gl@6.14.0`) | SHA-256 |
|---|---|---|
| `maplibre-gl.mjs` | `dist/maplibre-gl.mjs` | `244d36122c1398da3a8259817cc6d71e04321afe6404f32606b4b6c6cc4f26fb` |
| `maplibre-gl-worker.mjs` | `dist/maplibre-gl-worker.mjs` | `5f1e2f0e1624082b7e88a06e4c86085992b0f8c02929801e552f3f7a119856a9` |
| `maplibre-gl.css` | `dist/maplibre-gl.css` | `bacba6a85a867fcf602f2ff88331b8acf7edf3fbd063a519888cfbff39970193` |
| `LICENSE-maplibre.txt` | `LICENSE.txt` | `ee5fc05a0677eaf69601d2c7db0d9ecd6cc27c3abc1d0733bc9ed34707cf8ef2` |

## Licencia

BSD de 3 cláusulas (`LICENSE-maplibre.txt`). Permite redistribuirlo dentro de otro archivo si va el aviso de copyright, que ya trae el propio `maplibre-gl.mjs` en su primer comentario.

## Cómo se mete en la página

MapLibre 6 se publica solo como módulo (`export {…}`). `render.py` (`classic_script`) lo convierte en un script normal, que se puede abrir desde `file://`:

- `export {…}` pasa a ser `globalThis.maplibregl = {…}`;
- `import.meta.url` pasa a ser `document.baseURI`.

El worker va aparte, como texto, convertido en script clásico (`classic_worker`: se le quita su único `export {…}`). La página lo pone en una URL `data:` que acaba en `.cjs` y se la da a MapLibre con `setWorkerUrl`. Con esa terminación MapLibre arranca un worker clásico (lo baja con `fetch` y lo vuelve `blob:`), y desde `file://` Chrome sí lo deja correr; un worker módulo desde `blob:null` lo rechaza y el mapa se queda sin dibujar. Así no se pide ningún archivo.

## Para actualizarlo

1. Sube la versión en `frontend/package.json` (con su propio commit, como dice la especificación §5.4).
2. Copia los mismos tres archivos y la licencia desde `frontend/node_modules/maplibre-gl/`.
3. Anota las huellas nuevas (`sha256sum *.mjs *.css LICENSE-maplibre.txt`).
4. Corre `make test`: las pruebas de `test_report_render.py` revisan que la conversión siga funcionando y que MapLibre siga arrancando un worker clásico cuando la URL acaba en `.cjs`.
