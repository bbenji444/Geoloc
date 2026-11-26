"""Puertos de la consulta: la fuente, la bitácora y el freno por persona.

- ``LookupSourcePort``: pregunta un identificador a una fuente del servicio
  interno. Su adaptador es el único que conoce el formato crudo (CLAUDE.md
  §6.1); hoy lo resuelve uno de prueba (``adapters/sources``).
- ``LookupLogPort``: guarda cada consulta en ``lookups``.
- ``LookupLimiterPort``: cuenta las consultas de cada persona por minuto.

No hace: no normaliza (``domain/lookup.py``) ni decide el orden de los pasos
(``RunLookup``).
"""

from typing import Protocol

from app.domain.lookup import LookupEntry, LookupSource, SourceRecord


class LookupSourcePort(Protocol):
    """Una fuente del servicio interno."""

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        """Pregunta un identificador a una fuente.

        Args:
            source: Qué fuente.
            query: El identificador ya limpio.

        Returns:
            Lo que trajo, con los nombres del módulo y sin limpiar; ``None``
            si la fuente no conoce el identificador.

        Raises:
            SourceNotConfiguredError: Si falta la configuración de la fuente.
            SourceUnavailableError: Si la fuente no respondió o respondió mal.
        """
        ...


class LookupLogPort(Protocol):
    """La bitácora de consultas (solo agregar)."""

    async def record(self, entry: LookupEntry) -> int:
        """Guarda una consulta.

        Args:
            entry: La consulta y cómo terminó.

        Returns:
            El id de la fila (el ``lookupId`` que ve la pantalla).
        """
        ...


class LookupLimiterPort(Protocol):
    """El freno de consultas por persona."""

    async def allow(self, username: str) -> bool:
        """Cuenta una consulta y dice si todavía cabe en el minuto.

        Args:
            username: Quién consulta.

        Returns:
            ``False`` si ya pasó el tope.
        """
        ...
