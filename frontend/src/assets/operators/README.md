# Logos de las compañías

Los logos de Telcel y Altán que el localizador pone en lugar de su nombre
(historial, fichas, lista de lo que se ve, selector de compañía,
«Automáticas», «Búsquedas» del equipo y el historial de Casos). Los usa
`components/ui/CarrierLogo.tsx`; los estilos están en `styles/operadores.css`.

| Archivo      | Origen                                                                                | Recorte                                                                    | SHA-256                                                            | Tamaño     |
| ------------ | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------- |
| `telcel.svg` | Imagen que pasó Benji el 03/12/2026 (logo completo azul con las rayas, 2000 × 440 px) | Solo la palabra «telcel», sin las rayas (a 10 px de alto no se distinguen) | `4f41db97ed1c40dfd3dbf6034854465dda729c502e3e8a3d0d5784c471f3f6d6` | 1614 bytes |
| `altan.svg`  | Imagen que pasó Benji el 03/12/2026 (logo rojo con puntos y «La red de todos»)        | Los puntos a la altura de la palabra y «Altán», sin «La red de todos»      | `7f4a71f886d66ea44b3a0912867943abe601bc4b70a08a90220ce3d2196c9167` | 3131 bytes |

**Cómo se hicieron:** vectorizados en la máquina (Python con Pillow y NumPy,
sin descargar nada): se separó la tinta del fondo, se siguió el borde de cada
figura, se suavizó y se simplificó con Douglas-Peucker. El resultado es un
solo trazo con los colores de marca medidos en las imágenes. Telcel va en
blanco, porque se pinta sobre su pastilla azul (Benji, 03/12/2026: le gustó
más la versión de letras blancas sobre azul); Altán en rojo `#c01d25`.
Fondo transparente. La de Altán venía de
una imagen chica (259 × 120 px); se amplió y suavizó antes de trazarla.

Pesan menos de 4 KB, así que Vite los mete en el JavaScript (no hay una
petición aparte que pueda fallar). Si aun así la imagen no carga, se escribe
el nombre.

Para revisar que no cambiaron:

```bash
sha256sum src/assets/operators/*.svg
```
