"""Puertos de la consulta: la fuente, la bitácora y el freno por persona.

- ``LookupSourcePort``: pregunta un identificador a una fuente del servicio
  interno. Su adaptador es el único que conoce el formato crudo (CLAUDE.md
  §6.1); hoy lo resuelve uno de prueba (``adapters/sources``).
- ``LookupLogPort``: guarda cada consulta en ``lookups``.
- ``LookupHistoryPort``: lee las consultas de quien pide (pestaña «Todas»).
- ``LookupLimiterPort``: cuenta las consultas de cada persona por minuto.

No hace: no normaliza (``domain/lookup.py``) ni decide el orden de los pasos
(``RunLookup``).
"""

from typing import Protocol

from app.domain.lookup import LookupEntry, LookupSource, SourceRecord
from app.domain.lookup_history import HistoryQuery, LookupRecord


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


class LookupHistoryPort(Protocol):
    """Las consultas de quien pide, para leerlas."""

    async def mine(self, query: HistoryQuery, limit: int) -> list[LookupRecord]:
        """Consultas de la persona de la petición, del id más alto al más bajo.

        La persona sale del contexto de la petición (``access_scope``), no de
        un parámetro: así nadie puede pedir las de otro.

        Args:
            query: Filtro (``located``), buscador (``digits``) y cursor
                (``before``).
            limit: Cuántas como máximo (puede ser una más que la página, para
                saber si hay otra).

        Returns:
            Hasta ``limit`` consultas.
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
