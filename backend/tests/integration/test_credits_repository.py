"""Créditos contra el PostgreSQL de pruebas (``localizador_test``, migración 0013).

Con la seguridad por filas de verdad:

- una persona crea y lee **solo sus** solicitudes; no puede crear una a
  nombre de otra ni asignarse saldo, aunque llegue al repositorio sin pasar
  por el caso de uso;
- el superusuario ve todas, las aprueba (suma al saldo) o rechaza una sola
  vez, y asigna saldos; los superusuarios salen con saldo ``None``;
- el cobro nunca baja de 0, y sin fila de saldo no hay nada que cobrar;
- cada cambio deja su registro en ``audit_log``.
"""

from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.credits_repository import PostgresCredits
from app.application.audit import Actor, AuditEntry
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.domain.credits import (
    CreditRequestClosedError,
    CreditRequestStatus,
    InvalidCreditBalanceError,
)
from app.domain.errors import NotFoundError

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

BACKEND_DIR = Path(__file__).resolve().parents[2]
ANA = "prueba-creditos-ana"
PEPE = "prueba-creditos-pepe"
JEFA = "prueba-creditos-jefa"
NAMES = {"a": ANA, "p": PEPE, "j": JEFA}
_THEIRS = "(SELECT id FROM users WHERE username IN (:a, :p, :j))"


def _empty(engine: Engine) -> None:
    # Sin app.role la base trata la conexión como el sistema (puede borrar).
    with engine.begin() as conn:
        conn.execute(text(f"DELETE FROM credit_requests WHERE user_id IN {_THEIRS}"), NAMES)  # noqa: S608 — texto fijo
        conn.execute(text(f"DELETE FROM user_credits WHERE user_id IN {_THEIRS}"), NAMES)  # noqa: S608 — texto fijo
        conn.execute(text("DELETE FROM audit_log WHERE user_id IN (:a, :p, :j)"), NAMES)
        conn.execute(text("DELETE FROM users WHERE username IN (:a, :p, :j)"), NAMES)


@pytest.fixture
def sync_engine(settings: Settings) -> Iterator[Engine]:
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("ALEMBIC_TARGET", "test")
        command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")
    engine = create_engine(settings.database_url(test=True))
    _empty(engine)
    yield engine
    _empty(engine)
    engine.dispose()


def _person(engine: Engine, username: str, name: str, role: Role) -> AuthUser:
    with engine.begin() as conn:
        user_id = conn.execute(
            text(
                "INSERT INTO users (username, display_name, role, created_by) "
                "VALUES (:u, :n, :r, 'prueba') RETURNING id"
            ),
            {"u": username, "n": name, "r": role.value},
        ).scalar_one()
    return AuthUser(int(user_id), username, name, role)


@pytest.fixture
def people(sync_engine: Engine) -> tuple[AuthUser, AuthUser, AuthUser]:
    return (
        _person(sync_engine, ANA, "Ana Créditos", Role.USER),
        _person(sync_engine, PEPE, "Pepe Créditos", Role.USER),
        _person(sync_engine, JEFA, "Jefa Créditos", Role.SUPERUSER),
    )


@pytest.fixture
async def store(settings: Settings, sync_engine: Engine) -> AsyncIterator[PostgresCredits]:
    engine: AsyncEngine = create_api_engine(settings.database_url(test=True))
    yield PostgresCredits(engine)
    await engine.dispose()


def _audit(user: AuthUser, action: str) -> AuditEntry:
    return AuditEntry(Actor(user.username, "198.51.100.7"), action, {})


async def test_cada_quien_pide_y_ve_solo_lo_suyo(
    store: PostgresCredits, people: tuple[AuthUser, AuthUser, AuthUser], sync_engine: Engine
) -> None:
    ana, pepe, _ = people
    with as_user(ana):
        created = await store.add_request(
            ana.user_id, 50, "Caso 1", _audit(ana, "credit.requested")
        )
        mine = await store.requests_of(ana.user_id, 10)
    with as_user(pepe):
        theirs = await store.requests_of(ana.user_id, 10)
        with pytest.raises(DBAPIError):
            await store.add_request(ana.user_id, 10, "", _audit(pepe, "credit.requested"))

    assert created.status is CreditRequestStatus.PENDING
    assert (created.amount, created.note, created.decided_at) == (50, "Caso 1", None)
    assert [r.request_id for r in mine] == [created.request_id]
    assert theirs == []
    with sync_engine.begin() as conn:
        actions = conn.execute(
            text("SELECT action FROM audit_log WHERE user_id = :a"), {"a": ANA}
        ).scalars()
        assert list(actions) == ["credit.requested"]


async def test_una_persona_no_se_asigna_saldo_ni_decide(
    store: PostgresCredits, people: tuple[AuthUser, AuthUser, AuthUser]
) -> None:
    ana, _, _ = people
    with as_user(ana):
        created = await store.add_request(ana.user_id, 50, "", _audit(ana, "credit.requested"))
        # ``users`` no se le deja leer: para la base la persona no existe.
        with pytest.raises(NotFoundError):
            await store.set_balance(ana.user_id, 1000, _audit(ana, "credit.balance_set"))
        # La solicitud no se le deja cambiar: para la base no hay pendiente.
        with pytest.raises(CreditRequestClosedError):
            await store.decide(created.request_id, True, ana.user_id, _audit(ana, "x"))
    assert await store.balance(ana.user_id) == 0


async def test_el_superusuario_aprueba_una_vez_y_asigna(
    store: PostgresCredits, people: tuple[AuthUser, AuthUser, AuthUser]
) -> None:
    ana, pepe, jefa = people
    with as_user(ana):
        first = await store.add_request(ana.user_id, 50, "", _audit(ana, "credit.requested"))
        second = await store.add_request(ana.user_id, 20, "", _audit(ana, "credit.requested"))
    with as_user(jefa):
        approved = await store.decide(
            first.request_id, True, jefa.user_id, _audit(jefa, "credit.approved")
        )
        rejected = await store.decide(
            second.request_id, False, jefa.user_id, _audit(jefa, "credit.rejected")
        )
        with pytest.raises(CreditRequestClosedError):
            await store.decide(first.request_id, True, jefa.user_id, _audit(jefa, "x"))
        everyone = [r for r in await store.all_requests(100) if r.user_id == ana.user_id]
        assigned = await store.set_balance(pepe.user_id, 7, _audit(jefa, "credit.balance_set"))
        with pytest.raises(InvalidCreditBalanceError):
            await store.set_balance(jefa.user_id, 7, _audit(jefa, "credit.balance_set"))
        balances = {p.user_id: p.balance for p in await store.people()}

    assert approved.status is CreditRequestStatus.APPROVED
    assert approved.decided_at is not None
    assert approved.display_name == "Ana Créditos"
    assert rejected.status is CreditRequestStatus.REJECTED
    assert {r.request_id for r in everyone} == {first.request_id, second.request_id}
    assert await store.balance(ana.user_id) == 50
    assert (assigned.user_id, assigned.balance) == (pepe.user_id, 7)
    assert balances[ana.user_id] == 50
    assert balances[pepe.user_id] == 7
    assert balances[jefa.user_id] is None


async def test_el_cobro_nunca_baja_de_cero(
    store: PostgresCredits, people: tuple[AuthUser, AuthUser, AuthUser]
) -> None:
    ana, pepe, jefa = people
    with as_user(jefa):
        await store.set_balance(ana.user_id, 2, _audit(jefa, "credit.balance_set"))

    assert await store.charge(ana.user_id, 1) == 1
    assert await store.charge(ana.user_id, 1) == 0
    assert await store.charge(ana.user_id, 1) == 0
    # Sin fila de saldo no hay nada que cobrar.
    assert await store.charge(pepe.user_id, 1) == 0
    assert await store.balance(pepe.user_id) == 0
