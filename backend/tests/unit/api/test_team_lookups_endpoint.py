"""``POST /api/v1/access/lookups`` con las consultas en memoria.

Sin ``lifespan`` (sin PostgreSQL): la lectura se reemplaza por una de
prueba. En ``AUTH_MODE=dev`` la persona es el superusuario; para ver que un
usuario normal recibe 403 se arma el candado de llaves en memoria, como en
``test_auth_endpoints.py``. Que la base no deje leer las de otro lo revisa
la prueba de integración (``tests/integration/test_team_lookups_repository.py``).
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime

import httpx2
import pytest
from fastapi.testclient import TestClient

from app.api.v1.team_lookups import get_team_lookups
from app.application.use_cases.team_lookups import ACTION_EXPORTED, ReadTeamLookups
from app.core.config import Settings
from app.domain.credentials import hash_password, new_totp_secret, totp_code, totp_counter
from app.domain.lookup import Location, LookupSource, LookupStatus
from app.domain.lookup_history import LookupRecord
from app.domain.team_lookups import TeamLookupRecord
from app.main import create_app
from tests.unit.fake_access import PEPPER, FakeBox, access_world
from tests.unit.fake_team_lookups import FakeTeamLookups

TEAM = "/api/v1/access/lookups"
WHEN = datetime(2026, 12, 1, 18, 5, tzinfo=UTC)
PASSWORD = "Contraseña-segura-2026"

FOUND = TeamLookupRecord(
    record=LookupRecord(
        lookup_id=3,
        created_at=WHEN,
        source=LookupSource.B,
        query="5560000001",
        status=LookupStatus.FOUND,
        result=Location(
            query="5560000001",
            source=LookupSource.B,
            cell_id="26012164",
            lac="101",
            mcc="334",
            mnc="140",
            imei=None,
            device_model="iPhone",
            lat=20.6767,
            lng=-103.3475,
            radius_m=850.0,
            external_url="https://www.google.com/maps?q=20.6767,-103.3475",
        ),
        duration_ms=83000,
    ),
    user_id=2,
    username="ana",
    display_name="Ana López",
    via_gateway=True,
)
FAILED = TeamLookupRecord(
    record=LookupRecord(
        lookup_id=2,
        created_at=WHEN,
        source=LookupSource.A,
        query="5550000004",
        status=LookupStatus.SOURCE_ERROR,
        result=None,
        duration_ms=140000,
        automatic=True,
    ),
    user_id=3,
    username="pepe",
    display_name="Pepe",
    via_gateway=False,
)


@pytest.fixture
def store() -> FakeTeamLookups:
    return FakeTeamLookups([FOUND, FAILED])


@pytest.fixture
async def client(store: FakeTeamLookups) -> AsyncIterator[httpx2.AsyncClient]:
    application = create_app(Settings(auth_mode="dev"))
    application.dependency_overrides[get_team_lookups] = lambda: ReadTeamLookups(store)
    async with httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=application), base_url="http://localhost"
    ) as http:
        yield http


@pytest.mark.anyio
async def test_responde_las_consultas_con_quien_las_hizo(client: httpx2.AsyncClient) -> None:
    response = await client.post(TEAM, json={})

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["nextBefore"] is None
    found, failed = body["items"]
    assert (found["lookupId"], found["status"], found["query"]) == (3, "found", "5560000001")
    assert (found["userId"], found["username"], found["displayName"]) == (2, "ana", "Ana López")
    assert (found["lat"], found["lng"], found["radiusM"]) == (20.6767, -103.3475, 850.0)
    assert (found["viaGateway"], found["automatic"], found["elapsedMs"]) == (True, False, 83000)
    assert (failed["status"], failed["automatic"], failed["viaGateway"]) == (
        "source_error",
        True,
        False,
    )
    assert failed["lat"] is None
    summary = {p["username"]: p for p in body["summary"]}
    assert (summary["ana"]["total"], summary["ana"]["successRate"]) == (1, 1.0)
    assert (summary["pepe"]["errors"], summary["pepe"]["successRate"]) == (1, 0.0)
    assert summary["ana"]["lastAt"].startswith("2026-12-01T18:05:00")


@pytest.mark.anyio
async def test_pasa_los_filtros_y_deja_la_revision_en_la_auditoria(
    client: httpx2.AsyncClient, store: FakeTeamLookups
) -> None:
    response = await client.post(
        TEAM,
        json={
            "userId": 2,
            "statuses": ["found", "found"],
            "source": "fuente_b",
            "dateFrom": "2026-12-01",
            "dateTo": "2026-12-01",
            "digits": " 55 6000-0 ",
            "origin": "manual",
        },
    )

    assert response.status_code == 200
    [item] = response.json()["items"]
    assert item["lookupId"] == 3
    filters, window, before, limit = store.asked[0]
    assert (filters.user_id, filters.digits, filters.source) == (2, "5560000", LookupSource.B)
    assert filters.statuses == (LookupStatus.FOUND,)
    assert window[0] == datetime(2026, 12, 1, 6, tzinfo=UTC)
    assert (before, limit) == (None, 51)
    [(entry, entity)] = store.reviews
    assert entity == "2"
    assert entry.payload["numero"] == "5560000"


@pytest.mark.anyio
async def test_la_pagina_siguiente_no_trae_resumen(client: httpx2.AsyncClient) -> None:
    first = (await client.post(TEAM, json={"limit": 1})).json()
    second = (await client.post(TEAM, json={"limit": 1, "before": first["nextBefore"]})).json()

    assert first["nextBefore"] == 3
    assert first["summary"] is not None
    assert [i["lookupId"] for i in second["items"]] == [2]
    assert second["summary"] is None


@pytest.mark.anyio
async def test_exportar_queda_como_exportacion(
    client: httpx2.AsyncClient, store: FakeTeamLookups
) -> None:
    await client.post(TEAM, json={"purpose": "export"})

    assert store.reviews[0][0].action == ACTION_EXPORTED


@pytest.mark.anyio
async def test_rechaza_lo_que_no_tiene_sentido(client: httpx2.AsyncClient) -> None:
    bad_range = await client.post(TEAM, json={"dateFrom": "2026-12-02", "dateTo": "2026-12-01"})
    assert bad_range.status_code == 422
    assert "anterior" in bad_range.text
    assert (await client.post(TEAM, json={"digits": "55500000011"})).status_code == 422
    assert (await client.post(TEAM, json={"statuses": ["invalid"]})).status_code == 422
    assert (await client.post(TEAM, json={"origin": "otro"})).status_code == 422
    assert (await client.post(TEAM, json={"before": 0})).status_code == 422
    assert (await client.post(TEAM, json={"limit": 10_000})).status_code == 422


@pytest.mark.anyio
async def test_no_se_puede_pedir_por_get(client: httpx2.AsyncClient) -> None:
    # Por GET el número iría en la URL (especificación, sección 8).
    assert (await client.get(TEAM)).status_code == 405


def test_un_usuario_normal_recibe_403_y_no_se_lee_nada() -> None:
    world = access_world()
    store = FakeTeamLookups([FOUND, FAILED])
    application = create_app(Settings(auth_mode="keys", auth_key_pepper=PEPPER.decode()))
    application.state.authenticator = world.auth
    application.state.access_admin = world.admin
    application.state.password_login = world.login
    application.state.audit_trail = world.trail
    application.state.team_lookups = ReadTeamLookups(store)
    ana = world.store.add_user("ana")
    secret = new_totp_secret()
    creds = world.store.creds[ana]
    creds.password_hash = hash_password(PASSWORD)
    creds.must_change = False
    creds.totp_secret = FakeBox().seal(secret)
    client = TestClient(application)
    step = client.post("/api/v1/auth/login", json={"username": "ana", "password": PASSWORD})
    code = totp_code(secret, totp_counter(world.clock()))
    entered = client.post(
        "/api/v1/auth/login/code", json={"ticket": step.json()["ticket"], "code": code}
    )
    assert entered.status_code == 200, entered.text

    response = client.post(TEAM, json={}, headers={"Origin": "http://testserver"})

    assert response.status_code == 403
    assert "superusuario" in response.json()["error"]["message"]
    assert store.asked == []
    assert store.reviews == []
