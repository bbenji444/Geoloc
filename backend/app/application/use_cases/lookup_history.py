"""Ver el historial de todas mis consultas (pestaña «Todas»).

Benji, 29/11/2026: «permitas ver el historial de todas mis búsquedas». El
historial de la pestaña del navegador se pierde al recargar; este lee la
bitácora del servidor, donde cada consulta ya quedaba guardada. Cada quien ve
solo las suyas, también el superusuario (las de los demás las ve en la base).

No hace: no vuelve a consultar a la compañía ni cambia la bitácora.
"""

from app.application.ports.lookup_source import LookupHistoryPort
from app.domain.lookup_history import HistoryPage, HistoryQuery


class ReadLookupHistory:
    """Lee el historial propio por páginas.

    Args:
        store: Dónde vive la bitácora de consultas.
    """

    def __init__(self, store: LookupHistoryPort) -> None:
        self._store = store

    async def page(self, query: HistoryQuery) -> HistoryPage:
        """Una página del historial de quien pide, de lo más nuevo a lo más viejo.

        Args:
            query: Filtro, cursor y tamaño de página.

        Returns:
            Las consultas y el cursor de la página siguiente (``None`` si ya
            no hay más).
        """
        size = query.size
        # Se pide una de más: si llega, hay otra página y su cursor es la
        # última de esta.
        rows = await self._store.mine(query, size + 1)
        items = tuple(rows[:size])
        more = len(rows) > size
        return HistoryPage(items, items[-1].lookup_id if more else None)
