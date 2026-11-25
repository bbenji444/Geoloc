"""Punto de entrada de la API FastAPI del módulo.

Arma la aplicación: configuración, logs, conexiones (PostgreSQL y Redis), los
casos de uso que usan los routers y las rutas de ``/api/v1``. Lo arranca
uvicorn (``make up``): ``uvicorn app.main:app``.

Sigue la forma de ``app/main.py`` del monitor de noticias, pero solo con lo
que el módulo usa. En la F0 arma el diagnóstico (``/health``); el acceso con
llave se conecta al recortar las piezas copiadas.

No hace: no tiene lógica de negocio; solo conecta piezas.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from redis.asyncio import Redis

from app.adapters.health.app_probe import AppHealthProbe
from app.adapters.health.postgres_probe import PostgresHealthProbe
from app.adapters.health.redis_probe import RedisHealthProbe
from app.adapters.persistence.access_scope import create_api_engine
from app.api.errors import register_error_handlers
from app.api.v1 import OPENAPI_TAGS, api_router
from app.application.use_cases.check_health import CheckSystemHealth
from app.core.config import APP_VERSION, Settings, get_settings
from app.core.logging import configure_logging

API_PREFIX = "/api/v1"


def create_app(settings: Settings | None = None) -> FastAPI:
    """Crea la aplicación FastAPI.

    Args:
        settings: Configuración a usar. Si es ``None`` se lee del entorno.

    Returns:
        La aplicación lista para uvicorn.
    """
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # pool_pre_ping descarta conexiones muertas (por ejemplo, si
        # PostgreSQL se reinició) antes de usarlas. Cada transacción lleva
        # quién pide, para la seguridad por filas de las tablas de acceso.
        engine = create_api_engine(settings.database_url(), pool_pre_ping=True)
        redis_client = Redis.from_url(
            settings.redis_url,
            socket_timeout=settings.health_check_timeout_seconds,
            socket_connect_timeout=settings.health_check_timeout_seconds,
        )
        app.state.check_health = CheckSystemHealth(
            probes=[
                AppHealthProbe(version=APP_VERSION, environment=settings.app_env),
                PostgresHealthProbe(engine),
                RedisHealthProbe(redis_client),
            ],
            timeout_seconds=settings.health_check_timeout_seconds,
        )
        try:
            yield
        finally:
            await redis_client.aclose()
            await engine.dispose()

    app = FastAPI(
        title="Localizador",
        description=(
            "API del módulo localizador de Oráculo. Errores con la forma "
            '{"error": {"code", "message", "details"}} y mensajes en español.'
        ),
        openapi_tags=OPENAPI_TAGS,
        version=APP_VERSION,
        lifespan=lifespan,
        docs_url=f"{API_PREFIX}/docs",
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    register_error_handlers(app)
    # /health lo reporta (igual que el monitor): así se ve de un vistazo si la
    # API corre sin llave.
    app.state.auth_mode = settings.auth_mode
    app.include_router(api_router, prefix=API_PREFIX)
    return app


app = create_app()
