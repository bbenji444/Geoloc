"""Configuración de la aplicación, leída solo de variables de entorno.

Lee las variables del entorno y, si existe, del archivo ``.env`` en la raíz
del repositorio (ver ``.env.example`` para la lista documentada). Lo usan
``app.main`` y las migraciones de Alembic.

Basada en ``core/config.py`` del monitor de noticias (docs/piezas-del-monitor.md):
se conservan los nombres y reglas de la base, Redis, el diagnóstico y el
acceso con llave, para que las piezas copiadas reciban lo mismo que allá. Se
quitó todo lo de noticias (proveedores, IA, corridas, envíos, geodatos).

No hace: no tiene valores secretos por defecto. Si falta una variable
obligatoria, la aplicación no arranca y pydantic dice cuál falta. Las
variables de las fuentes del servicio interno se agregan en la F3.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal, Self

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

# backend/app/core/config.py → la raíz del repositorio está 3 niveles arriba.
_REPO_ROOT = Path(__file__).resolve().parents[3]

# Tiempo máximo por componente en /health. 2 s es suficiente para servicios
# locales y evita que el endpoint se cuelgue si uno no responde (monitor).
_DEFAULT_HEALTH_TIMEOUT_SECONDS = 2.0

# Puerto del PostgreSQL propio del módulo: 5432 es el del monitor
# (especificación, sección 13, F0).
_DEFAULT_POSTGRES_PORT = 5433

# Usuario con el que se entra en AUTH_MODE=dev (sin llave): el superusuario
# que crea la migración 0001, igual que en el monitor.
_DEFAULT_DEV_USER = "benji"

# Valores del acceso con llave, los mismos del monitor (su ADR-0042):
# - una sesión dura hasta 30 días y no se cierra por inactividad;
# - 10 llaves malas en 15 min frenan a ese equipo;
# - cada 5 min la sesión vuelve a revisar en la base que la llave siga activa;
# - la pimienta mide al menos 32 caracteres (≥ 190 bits con base64).
_DEFAULT_SESSION_HOURS = 30 * 24.0
_MAX_SESSION_HOURS = 30 * 24.0
_DEFAULT_SESSION_IDLE_MINUTES = 30 * 24 * 60
_DEFAULT_LOGIN_MAX_FAILURES = 10
_DEFAULT_LOGIN_WINDOW_MINUTES = 15
_DEFAULT_SESSION_RECHECK_SECONDS = 300
_MIN_PEPPER_CHARS = 32

# Fuentes del servicio interno (especificación, sección 7.1). VERIFICAR: los
# 10 s y 2 reintentos son un borrador hasta medir el servicio real.
# Una consulta tarda hasta unos 4 min en los casos más lentos (Benji,
# 26/11/2026): 5 min deja margen. Corre en segundo plano (lookup_jobs.py),
# así que el corte de 300 s del gateway de Oráculo ya no la limita; el tope
# de 15 min evita que una consulta colgada se quede para siempre.
_DEFAULT_SOURCE_TIMEOUT_SECONDS = 300.0
_MAX_SOURCE_TIMEOUT_SECONDS = 900.0
# Reintentos solo si no se pudo conectar (la consulta no llegó). Ante un
# tiempo agotado no se repite: la de Altán hace una llamada.
_DEFAULT_SOURCE_MAX_RETRIES = 2
# Consultas simultáneas por compañía: el equipo consulta varios números a la
# vez sin esperar a que termine cada uno (Benji, 26/11/2026).
_DEFAULT_SOURCE_MAX_CONCURRENCY = 10
# Respuestas grabadas y anonimizadas (CLAUDE.md §7).
_DEFAULT_SOURCE_FIXTURE_DIR = _REPO_ROOT / "backend" / "tests" / "fixtures" / "sources"
# Números de prueba con la fuente real (Benji, 29/11/2026: ver la animación
# «sin tener que gastar créditos reales»): los de las respuestas grabadas que
# traen punto. Telcel en el Zócalo, Telcel con radio de 850 m y Altán en
# Guadalajara; todos inventados (backend/tests/fixtures/sources/README.md).
_DEFAULT_SOURCE_TEST_NUMBERS = "5550000001,5550000004,5560000001"
# Lo que tarda en contestar un número de prueba: lo justo para ver el globo
# girar buscando; una consulta real tarda de 30 s a 4 min.
_DEFAULT_SOURCE_TEST_DELAY_SECONDS = 8.0
# Tope de esa espera: es una prueba, no tiene caso esperar más.
_MAX_SOURCE_TEST_DELAY_SECONDS = 120.0
# Tope de consultas por persona y minuto (F4). Un analista que revisa a mano
# no llega a 30 por minuto; más que eso es un script o un error en bucle.
_DEFAULT_LOOKUP_MAX_PER_MINUTE = 30

# Búsquedas automáticas y su correo (F6, ADR-0002). El reloj vive en la API y
# arranca apagado: prenderlo hace consultas reales a las horas programadas.
# El correo sale por Composio con la cuenta conectada del monitor; apagado
# por omisión hasta que Benji ponga la llave en .env.
_DEFAULT_MAIL_PROVIDER: Literal["outlook", "gmail"] = "outlook"

# Versión de la API que se reporta en /health y en OpenAPI. Sube con cada fase
# (CLAUDE.md §4.3: tag v0.<N>.0 al cerrar la fase N).
APP_VERSION = "0.0.0"


class Settings(BaseSettings):
    """Variables de entorno del backend.

    Cada atributo corresponde a una variable en mayúsculas (``postgres_host``
    → ``POSTGRES_HOST``). La descripción de cada una está en ``.env.example``.
    """

    model_config = SettingsConfigDict(
        env_file=_REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "test", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    postgres_host: str
    postgres_port: int = _DEFAULT_POSTGRES_PORT
    postgres_user: str
    postgres_password: SecretStr
    postgres_db: str
    postgres_test_db: str

    redis_url: str
    redis_test_url: str

    health_check_timeout_seconds: float = Field(default=_DEFAULT_HEALTH_TIMEOUT_SECONDS, gt=0)

    # --- Acceso con llave (del monitor, sus ADR-0042 y 0121) ---
    # keys: solo se entra con la llave orc_live_… que manda Oráculo.
    # dev: sin llave, todo a nombre de DEV_USER como superusuario (PC y pruebas).
    auth_mode: Literal["dev", "keys"] = "keys"
    # Secreto del servidor: huella de las llaves. Sin él, en modo keys la API
    # no arranca. Si cambia, dejan de servir todas las llaves.
    auth_key_pepper: SecretStr | None = None
    auth_session_hours: float = Field(default=_DEFAULT_SESSION_HOURS, gt=0, le=_MAX_SESSION_HOURS)
    auth_session_idle_minutes: int = Field(default=_DEFAULT_SESSION_IDLE_MINUTES, ge=5)
    auth_session_recheck_seconds: int = Field(default=_DEFAULT_SESSION_RECHECK_SECONDS, ge=0)
    auth_login_max_failures: int = Field(default=_DEFAULT_LOGIN_MAX_FAILURES, ge=1)
    auth_login_window_minutes: int = Field(default=_DEFAULT_LOGIN_WINDOW_MINUTES, ge=1)
    # Solo true cuando el módulo se sirva por HTTPS: con true el navegador no
    # manda la cookie por http://.
    auth_cookie_secure: bool = False
    # Entrar con usuario y contraseña (monitor, ADR-0121). Apagado: el módulo
    # solo se abre por el gateway de Oráculo, que manda la llave de cada persona.
    password_login: bool = False
    # Usuario con el que se entra en AUTH_MODE=dev (y que firma en la bitácora).
    dev_user: str = Field(default=_DEFAULT_DEV_USER, min_length=1)
    # A dónde regresa «Salir» y el logo de Oráculo. Solo en .env (es una IP interna).
    oraculo_url: str | None = None

    # --- Fuentes del servicio interno (especificación, sección 7) ---
    # fixture: respuestas grabadas; http: el servicio real de Telcel (A) y
    # Altán (B). Las URL, el token y el número a marcar van solo en .env.
    source_mode: Literal["fixture", "http"] = "fixture"
    source_fixture_dir: Path = _DEFAULT_SOURCE_FIXTURE_DIR
    source_a_base_url: str | None = None
    source_a_token: SecretStr | None = None
    source_b_base_url: str | None = None
    source_b_token: SecretStr | None = None
    # Número fijo desde el que el servicio de Altán hace su consulta.
    source_b_dial_number: SecretStr | None = None
    source_timeout_seconds: float = Field(
        default=_DEFAULT_SOURCE_TIMEOUT_SECONDS, gt=0, le=_MAX_SOURCE_TIMEOUT_SECONDS
    )
    source_max_retries: int = Field(default=_DEFAULT_SOURCE_MAX_RETRIES, ge=0)
    source_max_concurrency: int = Field(default=_DEFAULT_SOURCE_MAX_CONCURRENCY, ge=1)
    # Con SOURCE_MODE=http, estos números (separados por comas) no van a la
    # compañía: contestan con su respuesta grabada tras la espera. Vacío: ninguno.
    source_test_numbers: str = _DEFAULT_SOURCE_TEST_NUMBERS
    source_test_delay_seconds: float = Field(
        default=_DEFAULT_SOURCE_TEST_DELAY_SECONDS, ge=0, le=_MAX_SOURCE_TEST_DELAY_SECONDS
    )

    # --- Consultas ---
    lookup_max_per_minute: int = Field(default=_DEFAULT_LOOKUP_MAX_PER_MINUTE, ge=1)

    # --- Búsquedas automáticas (F6) ---
    automatic_lookups_enabled: bool = False
    mail_enabled: bool = False
    mail_provider: Literal["outlook", "gmail"] = _DEFAULT_MAIL_PROVIDER
    composio_api_key: SecretStr | None = None
    composio_user_id: str | None = None
    mail_account_id: str | None = None
    # Dirección del localizador que lleva el correo. Solo en .env (es interna).
    localizador_url: str | None = None

    @model_validator(mode="after")
    def _http_sources_complete(self) -> Self:
        """En modo ``http`` exige URL y token de las dos fuentes y el número a marcar."""
        if self.source_mode != "http":
            return self
        missing = [
            name
            for name, value in (
                ("SOURCE_A_BASE_URL", self.source_a_base_url),
                ("SOURCE_A_TOKEN", self.source_a_token),
                ("SOURCE_B_BASE_URL", self.source_b_base_url),
                ("SOURCE_B_TOKEN", self.source_b_token),
                ("SOURCE_B_DIAL_NUMBER", self.source_b_dial_number),
            )
            if not value
        ]
        if missing:
            msg = f"Con SOURCE_MODE=http falta en .env: {', '.join(missing)}."
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def _mail_complete(self) -> Self:
        """Con ``MAIL_ENABLED`` exige la llave de Composio, su usuario y la cuenta."""
        if not self.mail_enabled:
            return self
        missing = [
            name
            for name, value in (
                ("COMPOSIO_API_KEY", self.composio_api_key),
                ("COMPOSIO_USER_ID", self.composio_user_id),
                ("MAIL_ACCOUNT_ID", self.mail_account_id),
            )
            if not value
        ]
        if missing:
            msg = f"Con MAIL_ENABLED=true falta en .env: {', '.join(missing)}."
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def _pepper_for_keys(self) -> Self:
        """En modo ``keys`` exige la pimienta: sin ella nadie podría entrar."""
        pepper = self.auth_key_pepper.get_secret_value() if self.auth_key_pepper else ""
        if self.auth_mode == "keys" and len(pepper) < _MIN_PEPPER_CHARS:
            msg = (
                f"AUTH_MODE=keys necesita AUTH_KEY_PEPPER de al menos {_MIN_PEPPER_CHARS} "
                "caracteres (ver .env.example)."
            )
            raise ValueError(msg)
        return self

    def database_url(self, *, test: bool = False) -> URL:
        """Construye la URL de conexión de SQLAlchemy con el driver psycopg 3.

        Se arma con ``URL.create`` en lugar de concatenar texto para que una
        contraseña con caracteres especiales (``@``, ``/``) no rompa la URL.

        Args:
            test: Si es ``True``, apunta a la base de pruebas
                (``POSTGRES_TEST_DB``) en lugar de la de desarrollo.

        Returns:
            La URL lista para ``create_engine`` o ``create_async_engine``.
        """
        return URL.create(
            drivername="postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_test_db if test else self.postgres_db,
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Devuelve la configuración, leída una sola vez por proceso.

    Returns:
        La instancia compartida de ``Settings``.

    Raises:
        pydantic.ValidationError: Si falta una variable obligatoria o tiene
            un valor inválido.
    """
    # pydantic-settings llena los campos obligatorios desde el entorno.
    return Settings()
