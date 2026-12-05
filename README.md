# localizador (nombre provisional)

Módulo de Oráculo que ubica en el globo 3D lo que devuelve un servicio REST interno. Es hermano del Monitor de Noticias (`../monitor-noticias`): mismo stack, mismo globo, mismos botones y el mismo acceso por llave detrás del gateway de Oráculo.

- **Qué construimos:** [docs/ESPECIFICACION.md](docs/ESPECIFICACION.md).
- **Cómo trabajamos:** [CLAUDE.md](CLAUDE.md).
- **Qué se trajo del monitor y por qué:** [docs/piezas-del-monitor.md](docs/piezas-del-monitor.md) y [ADR-0001](docs/adr/0001-copiar-piezas-del-monitor.md).

## Arranque desde cero (PC con Windows + WSL)

Todo se ejecuta desde PowerShell, en esta carpeta.

1. **Instala lo necesario y crea la base propia.** La primera vez crea `.env` a partir de `.env.example` y genera una contraseña al azar para la base, que se guarda solo en `.env`.
   ```bash
   wsl make bootstrap
   ```
2. **Trae los geodatos del globo** desde el monitor (~1.5 GB, solo los lee):
   ```bash
   wsl make geo-copiar
   ```
3. **Crea las tablas:**
   ```bash
   wsl make migrate
   ```
4. **Levanta todo:**
   ```bash
   wsl make up
   ```
5. **Abre** <http://localhost:8081>.

## Convive con el monitor

Los dos proyectos corren a la vez en la misma PC y se apagan por separado. Cada uno tiene sus propios procesos y puertos:

| | Monitor de Noticias | Este módulo |
|---|---|---|
| PostgreSQL | 5432 (clúster del sistema) | 5433 (directorio propio en `/var/lib/localizador/pg`) |
| Redis | 6379 (servicio del sistema) | 6380 (proceso propio, llaves con prefijo `localizador:`) |
| API | 8000 | 8001 |
| nginx | 8080 (servicio del sistema) | 8081 (proceso propio) |
| Vite (desarrollo) | 5173 | 5174 |

El `make down` del monitor apaga los servicios del sistema (`service postgresql|redis-server|nginx stop`). Por eso este módulo no usa ninguno de ellos: `scripts/dev/servicios.sh` explica cómo.

## Comandos

`wsl make` sin argumentos muestra la lista. Los principales están en [CLAUDE.md](CLAUDE.md), sección 9.

## Carpeta de ejemplo para la presentación

```bash
wsl make demo-final
```

Crea (o rehace, con el mismo id) la carpeta de casos **«Demo final»** en la base de desarrollo, a nombre de la persona del modo dev: los números de prueba `5550006666` (Galaxy S23), `5550007777` (iPhone 15) y `5550008888` (Moto G54 5G), cada uno con 8 consultas del martes 01/12/2026 entre las 09:00 y las 13:40 por el Centro, la Doctores, Reforma y la Roma. Las consultas salen de las respuestas grabadas (`backend/tests/fixtures/sources/`): no llama a Telcel ni a Altán ni a la API, y no toca otras carpetas ni los números que agregues a mano a la carpeta. También arma la ficha de cada equipo (foto y características; solo sale el nombre del modelo a Wikimedia) para que el reporte de la carpeta la traiga. Detalles en `backend/scripts/demo_final.py`.
