"""Multiusuario de punta a punta: cada quien ve lo suyo; el superusuario, todo.

Arma la API completa (``create_app`` con su ``lifespan``) contra la base y el
Redis de pruebas, en ``AUTH_MODE=keys``, con tres personas de verdad en
``users`` y una llave ``orc_live_…`` cada una: Ana y Beto (usuarios normales)
y Sara (superusuaria). Recorre todas las rutas de ``/api/v1`` que leen,
cambian o borran algo de una persona (consultas, historial, carpetas,
números, trayecto, vista de números prendidos, seguimiento, automáticas,
reportes PDF y HTML, avisos en vivo y las pantallas de acceso) y revisa que:

- Ana no vea ni toque lo de Beto (404 o lista vacía), y al revés;
- Sara vea lo de los dos.

Benji lo pidió el 05/12/2026: el sistema es 100 % multiusuario. Solo usa
números simulados (5550000001, 5550006666, 5550007777) y la fuente de
pruebas (``SOURCE_MODE=fixture``): no llama a nadie.

No hace: no prueba la ficha del equipo por IMEI (es un catálogo compartido
por TAC, sin dueño, y su llenado pide internet) ni la entrada con
contraseña (la cubren las pruebas del candado).
"""

import asyncio
import json
import time
import uuid
from collections.abc import Awaitable, Callable, Iterator
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

import pytest
from anyio.from_thread import BlockingPortal
from fastapi.testclient import TestClient
from pydantic import SecretStr
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.adapters.cache.redis_changes import STREAM_KEY
from app.adapters.persistence.access_scope import as_user
from app.application.use_cases.access import AccessAdmin
from app.core.config import Settings
from app.domain.access import AuthUser, Role
from app.main import _mexico_city_now, create_app

API = "/api/v1"
# Números simulados que Benji aprobó para pruebas (nunca reales).
SHARED = "5550000001"
ANA_ONLY = "5550006666"
BETO_ONLY = "5550007777"
# La consulta corre en segundo plano con la fuente de pruebas: tarda
# milésimas; el tope solo evita colgar la prueba si algo se atora.
JOB_WAIT_SECONDS = 15.0
JOB_POLL_SECONDS = 0.05
# Avisos en vivo: el flujo se cierra solo a los pocos segundos para que el
# cliente de pruebas junte la respuesta completa.
EVENTS_HEARTBEAT_SECONDS = 0.2
EVENTS_MAX_SECONDS = 1.0
# Pepper solo de esta prueba (el de verdad vive en .env).
TEST_PEPPER = "pepper-de-prueba-multiusuario-" + "x" * 32


@dataclass(frozen=True)
class Person:
    """Una persona de la prueba con su llave."""

    user: AuthUser
    key: str = field(repr=False)

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.key}"}


@dataclass
class World:
    """La API arrancada y las tres personas."""

    client: TestClient
    portal: BlockingPortal
    ana: Person
    beto: Person
    sara: Person

    def run(self, call: Callable[[], Awaitable[Any]]) -> Any:
        """Corre una corutina en el ciclo de la API (mismo engine y Redis)."""
        return self.portal.call(call)

    def get(self, who: Person, path: str, **kwargs: Any) -> Any:
        return self.client.get(f"{API}{path}", headers=who.headers, **kwargs)

    def post(self, who: Person, path: str, body: object) -> Any:
        return self.client.post(f"{API}{path}", headers=who.headers, json=body)

    def put(self, who: Person, path: str, body: object) -> Any:
        return self.client.put(f"{API}{path}", headers=who.headers, json=body)

    def patch(self, who: Person, path: str, body: object) -> Any:
        return self.client.patch(f"{API}{path}", headers=who.headers, json=body)

    def delete(self, who: Person, path: str) -> Any:
        return self.client.delete(f"{API}{path}", headers=who.headers)


def _settings(base: Settings) -> Settings:
    """La configuración de siempre, pero con llaves y contra lo de pruebas."""
    return base.model_copy(
        update={
            "auth_mode": "keys",
            "auth_key_pepper": SecretStr(TEST_PEPPER),
            "password_login": False,
            "postgres_db": base.postgres_test_db,
            "redis_url": base.redis_test_url,
            "source_mode": "fixture",
            "automatic_lookups_enabled": False,
            "mail_enabled": False,
            "searchapi_balance_check": False,
            "events_heartbeat_seconds": EVENTS_HEARTBEAT_SECONDS,
            "events_stream_max_seconds": EVENTS_MAX_SECONDS,
        }
    )


# Todas las personas de esta prueba empiezan así; la limpieza también se
# lleva lo de una corrida anterior que se cortó a la mitad.
USERNAME_PREFIX = "mu\\_%"
# Créditos con que empieza cada persona de esta prueba (sobran para todas).
STARTING_CREDITS = 100
# Lo de las personas de prueba, de las tablas que apuntan a otras primero.
_CLEANUP_TABLES = (
    "credit_requests",
    "user_credits",
    "case_shown_numbers",
    "case_lookups",
    "case_numbers",
    "cases",
    "automatic_notices",
    "automatic_lookup_runs",
    "automatic_lookups",
    "lookups",
)


async def _remove_people(settings: Settings) -> None:
    """Borra todo lo de las personas de esta prueba (la base de pruebas)."""
    engine = create_async_engine(settings.database_url(test=True))
    try:
        async with engine.begin() as conn:
            for table in _CLEANUP_TABLES:
                # Sin política de DELETE (o solo las propias): se quita un
                # momento para limpiar, como en test_cases_repository.
                await conn.execute(text(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY"))
                await conn.execute(
                    text(
                        f"DELETE FROM {table} WHERE user_id IN "  # noqa: S608 — nombres fijos de esta prueba.
                        "(SELECT id FROM users WHERE username LIKE :p)"
                    ),
                    {"p": USERNAME_PREFIX},
                )
                await conn.execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
            await conn.execute(
                text("DELETE FROM audit_log WHERE user_id LIKE :p"), {"p": USERNAME_PREFIX}
            )
            # access_keys se va con la persona (ON DELETE CASCADE).
            await conn.execute(
                text("DELETE FROM users WHERE username LIKE :p"), {"p": USERNAME_PREFIX}
            )
    finally:
        await engine.dispose()


async def _create_users(settings: Settings, suffix: str) -> dict[str, AuthUser]:
    """Da de alta a las tres personas como el sistema (sin ``app.role``)."""
    engine = create_async_engine(settings.database_url(test=True))
    found: dict[str, AuthUser] = {}
    try:
        async with engine.begin() as conn:
            for name, role in (("ana", Role.USER), ("beto", Role.USER), ("sara", Role.SUPERUSER)):
                username = f"mu_{name}_{suffix}"
                user_id = (
                    await conn.execute(
                        text(
                            "INSERT INTO users (username, display_name, role, created_by) "
                            "VALUES (:u, :d, :r, 'prueba') RETURNING id"
                        ),
                        {"u": username, "d": name.capitalize(), "r": role.value},
                    )
                ).scalar_one()
                # Créditos de sobra para consultar (ADR-0010: se empieza en 0).
                await conn.execute(
                    text("INSERT INTO user_credits (user_id, balance) VALUES (:i, :b)"),
                    {"i": user_id, "b": STARTING_CREDITS},
                )
                found[name] = AuthUser(user_id, username, name.capitalize(), role)
    finally:
        await engine.dispose()
    return found


@pytest.fixture
def world(settings: Settings) -> Iterator[World]:
    """La API completa con Ana, Beto (usuarios) y Sara (superusuaria)."""
    test_settings = _settings(settings)
    app = create_app(test_settings)
    suffix = uuid.uuid4().hex[:8]
    # Primero lo que haya quedado de una corrida cortada.
    asyncio.run(_remove_people(test_settings))
    with TestClient(app) as client:
        # Dentro del with, TestClient ya abrió el ciclo de la API (su portal).
        portal = client.portal
        assert portal is not None
        users = portal.call(_create_users, test_settings, suffix)
        admin: AccessAdmin = app.state.access_admin

        async def issue(user: AuthUser) -> str:
            with as_user(users["sara"]):
                issued = await admin.new_api_key(users["sara"], None, user.user_id)
            return issued.key.full

        people = {name: Person(user, portal.call(issue, user)) for name, user in users.items()}
        yield World(client, portal, people["ana"], people["beto"], people["sara"])
    # Ya con la API apagada: no queda ninguna consulta en curso que escriba.
    asyncio.run(_remove_people(test_settings))


def _look_up(world: World, who: Person, query: str) -> None:
    """Pide una consulta y espera a que termine (fuente de pruebas)."""
    started = world.post(who, "/lookups", {"source": "fuente_a", "query": query})
    assert started.status_code == 202, started.text
    job_id = started.json()["jobId"]
    deadline = time.monotonic() + JOB_WAIT_SECONDS
    while time.monotonic() < deadline:
        jobs = world.get(who, "/lookups", params={"ids": job_id}).json()
        if jobs and jobs[0]["state"] != "running":
            return
        time.sleep(JOB_POLL_SECONDS)
    pytest.fail("La consulta de prueba no terminó a tiempo")


def _history_ids(world: World, who: Person) -> set[int]:
    response = world.post(who, "/lookups/history", {"limit": 100})
    assert response.status_code == 200, response.text
    return {item["lookupId"] for item in response.json()["items"]}


def _new_case(world: World, who: Person, name: str, numbers: list[str]) -> int:
    created = world.post(who, "/cases", {"name": name})
    assert created.status_code == 201, created.text
    case_id: int = created.json()["id"]
    for number in numbers:
        added = world.post(who, f"/cases/{case_id}/numbers", {"query": number})
        assert added.status_code == 200, added.text
    return case_id


def _ends_on() -> str:
    return (_mexico_city_now().date() + timedelta(days=2)).isoformat()


def _automatic(query: str) -> dict[str, object]:
    return {"query": query, "source": "fuente_a", "times": ["09:00"], "endsOn": _ends_on()}


def _code(response: Any) -> str:
    return str(response.json()["error"]["code"])


def test_consultas_e_historial_solo_de_quien_las_pidio(world: World) -> None:
    _look_up(world, world.ana, SHARED)
    _look_up(world, world.ana, ANA_ONLY)
    _look_up(world, world.beto, SHARED)
    _look_up(world, world.beto, BETO_ONLY)

    ana = _history_ids(world, world.ana)
    beto = _history_ids(world, world.beto)

    assert len(ana) == 2
    assert len(beto) == 2
    assert ana.isdisjoint(beto)
    # «Todas mis consultas» del superusuario son las suyas (lo de todos va en
    # /access/lookups): Sara no consultó nada.
    assert _history_ids(world, world.sara) == set()

    # El buscador por dígitos tampoco cruza personas.
    digits = world.post(world.ana, "/lookups/history", {"digits": BETO_ONLY})
    assert digits.json()["items"] == []


def test_turnos_de_consulta_no_se_ven_ni_se_cancelan_entre_personas(world: World) -> None:
    started = world.post(world.beto, "/lookups", {"source": "fuente_a", "query": BETO_ONLY})
    job_id = started.json()["jobId"]

    seen_by_ana = world.get(world.ana, "/lookups", params={"ids": job_id})
    cancel_by_ana = world.delete(world.ana, f"/lookups/{job_id}")

    assert seen_by_ana.json() == []
    assert cancel_by_ana.status_code == 404
    assert world.get(world.beto, "/lookups", params={"ids": job_id}).json() != []


def test_busquedas_de_todos_solo_para_el_superusuario(world: World) -> None:
    _look_up(world, world.ana, ANA_ONLY)
    _look_up(world, world.beto, BETO_ONLY)

    denied = world.post(world.ana, "/access/lookups", {})
    page = world.post(world.sara, "/access/lookups", {"limit": 200})

    assert denied.status_code == 403
    assert page.status_code == 200, page.text
    people = {item["username"] for item in page.json()["summary"]}
    assert {world.ana.user.username, world.beto.user.username} <= people


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/access/users"),
        ("get", "/access/settings"),
        ("get", "/access/audit"),
        ("get", "/access/users/1/keys"),
    ],
)
def test_pantallas_de_acceso_cerradas_a_usuarios_normales(
    world: World, method: str, path: str
) -> None:
    assert getattr(world, method)(world.ana, path).status_code == 403
    assert getattr(world, method)(world.sara, path).status_code == 200


def test_cada_quien_se_ve_a_si_mismo_en_me(world: World) -> None:
    me = world.get(world.ana, "/auth/me").json()

    assert me["username"] == world.ana.user.username


def test_carpetas_ajenas_no_se_ven_ni_se_tocan(world: World) -> None:
    _look_up(world, world.beto, BETO_ONLY)
    beto_case = _new_case(world, world.beto, "Carpeta de Beto", [BETO_ONLY])
    ana_case = _new_case(world, world.ana, "Carpeta de Ana", [ANA_ONLY])
    path = f"/cases/{beto_case}"

    listed = {item["id"] for item in world.get(world.ana, "/cases").json()["items"]}
    assert ana_case in listed
    assert beto_case not in listed

    # Leer, cambiar y borrar lo de Beto: 404, como si no existiera.
    attempts = {
        "leer": world.get(world.ana, path),
        "cambiar": world.put(world.ana, path, {"name": "Mía"}),
        "agregar número": world.post(world.ana, f"{path}/numbers", {"query": ANA_ONLY}),
        "quitar número": world.post(world.ana, f"{path}/numbers/remove", {"query": BETO_ONLY}),
        "etiqueta": world.patch(world.ana, f"{path}/numbers", {"query": BETO_ONLY, "label": "Mía"}),
        "trayecto": world.post(world.ana, f"{path}/track", {"query": BETO_ONLY}),
        "historial": world.post(world.ana, f"{path}/history/numbers", {"prefix": "5550"}),
        "seguir": world.post(world.ana, f"{path}/follow", _automatic(BETO_ONLY)),
        "vista": world.get(world.ana, f"{path}/view"),
        "guardar vista": world.put(
            world.ana, f"{path}/view", {"shown": [BETO_ONLY], "watching": None}
        ),
        "reporte pdf": world.post(
            world.ana, "/reports/case", {"caseId": beto_case, "format": "pdf"}
        ),
        "reporte html": world.post(
            world.ana, "/reports/case", {"caseId": beto_case, "format": "html"}
        ),
        "borrar": world.delete(world.ana, path),
    }
    codes = {name: response.status_code for name, response in attempts.items()}
    assert codes == dict.fromkeys(attempts, 404)

    # Beto la sigue teniendo intacta.
    mine = world.get(world.beto, path).json()
    assert mine["name"] == "Carpeta de Beto"
    assert [entry["query"] for entry in mine["entries"]] == [BETO_ONLY]


def test_el_trayecto_solo_trae_consultas_del_dueno_de_la_carpeta(world: World) -> None:
    """Ana y Beto consultan el mismo número: cada carpeta trae solo lo suyo."""
    _look_up(world, world.ana, SHARED)
    _look_up(world, world.beto, SHARED)
    _look_up(world, world.beto, SHARED)
    ana_case = _new_case(world, world.ana, "Compartido de Ana", [SHARED])

    track = world.post(world.ana, f"/cases/{ana_case}/track", {"query": SHARED})
    numbers = world.post(world.ana, f"/cases/{ana_case}/history/numbers", {"prefix": "5550"})

    assert track.status_code == 200, track.text
    assert len(track.json()["points"]) == 1
    assert {item["query"]: item["lookups"] for item in numbers.json()["items"]} == {SHARED: 1}


def test_el_superusuario_ve_las_carpetas_de_todos(world: World) -> None:
    _look_up(world, world.ana, ANA_ONLY)
    _look_up(world, world.beto, BETO_ONLY)
    ana_case = _new_case(world, world.ana, "Carpeta de Ana", [ANA_ONLY])
    beto_case = _new_case(world, world.beto, "Carpeta de Beto", [BETO_ONLY])

    listed = {item["id"] for item in world.get(world.sara, "/cases").json()["items"]}
    track = world.post(world.sara, f"/cases/{beto_case}/track", {"query": BETO_ONLY})
    pdf = world.post(world.sara, "/reports/case", {"caseId": ana_case, "format": "pdf"})
    html = world.post(world.sara, "/reports/case", {"caseId": beto_case, "format": "html"})

    assert {ana_case, beto_case} <= listed
    assert world.get(world.sara, f"/cases/{ana_case}").status_code == 200
    # El trayecto que ve Sara es el de Beto (sus consultas), no el de ella.
    assert len(track.json()["points"]) == 1
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert html.status_code == 200
    assert "text/html" in html.headers["content-type"]


def test_el_superusuario_solo_cambia_sus_carpetas(world: World) -> None:
    """Leer todo no es escribir en todo (migración 0006: escribir, solo lo propio)."""
    ana_case = _new_case(world, world.ana, "Carpeta de Ana", [ANA_ONLY])

    changed = world.put(world.sara, f"/cases/{ana_case}", {"name": "De Sara"})
    deleted = world.delete(world.sara, f"/cases/{ana_case}")

    assert changed.status_code in {403, 404}
    assert deleted.status_code in {403, 404}
    assert world.get(world.ana, f"/cases/{ana_case}").json()["name"] == "Carpeta de Ana"


def test_la_vista_de_numeros_prendidos_es_de_cada_quien(world: World) -> None:
    ana_case = _new_case(world, world.ana, "Carpeta de Ana", [ANA_ONLY, SHARED])
    world.put(world.ana, f"/cases/{ana_case}/view", {"shown": [ANA_ONLY], "watching": ANA_ONLY})

    # Sara puede abrir la carpeta y guardar su propia vista sin tocar la de Ana.
    sara_before = world.get(world.sara, f"/cases/{ana_case}/view")
    saved = world.put(world.sara, f"/cases/{ana_case}/view", {"shown": [SHARED], "watching": None})
    ana_after = world.get(world.ana, f"/cases/{ana_case}/view").json()

    assert sara_before.status_code == 200
    assert sara_before.json()["shown"] != [ANA_ONLY]
    assert saved.status_code == 200
    assert ana_after["shown"] == [ANA_ONLY]
    assert ana_after["watching"] == ANA_ONLY


def test_automaticas_ajenas_no_se_ven_ni_se_tocan(world: World) -> None:
    created = world.post(world.beto, "/automatic-lookups", _automatic(BETO_ONLY))
    assert created.status_code == 201, created.text
    lookup_id = created.json()["id"]
    path = f"/automatic-lookups/{lookup_id}"

    listed = {item["id"] for item in world.get(world.ana, "/automatic-lookups").json()["items"]}
    attempts = {
        "cambiar": world.put(world.ana, path, _automatic(ANA_ONLY)),
        "corridas": world.get(world.ana, f"{path}/runs"),
        "borrar": world.delete(world.ana, path),
    }

    assert lookup_id not in listed
    assert {name: r.status_code for name, r in attempts.items()} == dict.fromkeys(attempts, 404)
    beto = {
        item["id"]: item for item in world.get(world.beto, "/automatic-lookups").json()["items"]
    }
    assert beto[lookup_id]["query"] == BETO_ONLY


def test_las_automaticas_son_solo_de_su_dueno_tambien_para_el_superusuario(world: World) -> None:
    """Comportamiento actual (pendiente de decisión de Benji, 05/12/2026).

    «Mis búsquedas automáticas», sus corridas, cambiar y borrar filtran por
    ``user_id = app_user_id()`` en el repositorio, también al superusuario;
    sus consultas sí le salen en ``/access/lookups``.
    """
    created = world.post(world.beto, "/automatic-lookups", _automatic(BETO_ONLY)).json()

    listed = {item["id"] for item in world.get(world.sara, "/automatic-lookups").json()["items"]}
    runs = world.get(world.sara, f"/automatic-lookups/{created['id']}/runs")

    assert created["id"] not in listed
    assert runs.status_code == 404


def test_seguir_un_numero_crea_la_automatica_del_dueno(world: World) -> None:
    ana_case = _new_case(world, world.ana, "Carpeta de Ana", [ANA_ONLY])

    follow = world.post(world.ana, f"/cases/{ana_case}/follow", _automatic(ANA_ONLY))
    automatic_id = follow.json()["automatic"]["id"]

    assert follow.status_code == 201, follow.text
    beto = {item["id"] for item in world.get(world.beto, "/automatic-lookups").json()["items"]}
    ana = {item["id"] for item in world.get(world.ana, "/automatic-lookups").json()["items"]}
    assert automatic_id in ana
    assert automatic_id not in beto


def test_reporte_de_una_consulta_ajena_es_404(world: World) -> None:
    """También para el superusuario: ADR-0005 («una consulta: solo las propias»).

    Pendiente de decisión de Benji (05/12/2026): «Accesos → Búsquedas» le
    abre al superusuario la ficha de una consulta ajena con el botón
    «Reporte», que hoy responde 404.
    """
    _look_up(world, world.beto, BETO_ONLY)
    (beto_lookup,) = _history_ids(world, world.beto)

    attempts = [
        world.post(world.ana, "/reports/lookup", {"lookupId": beto_lookup, "format": fmt})
        for fmt in ("pdf", "html")
    ]
    own = world.post(world.beto, "/reports/lookup", {"lookupId": beto_lookup, "format": "pdf"})
    by_sara = world.post(world.sara, "/reports/lookup", {"lookupId": beto_lookup, "format": "pdf"})

    assert [r.status_code for r in attempts] == [404, 404]
    assert own.status_code == 200
    assert by_sara.status_code == 404


async def _latest_event_id(settings: Settings) -> str:
    redis = Redis.from_url(settings.redis_test_url)
    try:
        newest = await redis.xrevrange(STREAM_KEY, count=1)
    finally:
        await redis.aclose()
    if not newest:
        return "0-0"
    event_id = newest[0][0]
    return event_id.decode() if isinstance(event_id, bytes) else str(event_id)


def _changes(world: World, who: Person, after: str) -> list[dict[str, Any]]:
    """Los avisos ``change`` que recibe la persona desde ``after``."""
    response = world.get(who, "/events", params={"after": after})
    assert response.status_code == 200
    found = []
    for block in response.text.split("\n\n"):
        fields = dict(line.split(": ", 1) for line in block.splitlines() if ": " in line)
        if fields.get("event") == "change":
            found.append(json.loads(fields["data"]))
    return found


def test_avisos_en_vivo_solo_de_lo_que_cada_quien_puede_ver(
    world: World, settings: Settings
) -> None:
    after = world.run(lambda: _latest_event_id(_settings(settings)))
    ana_case = _new_case(world, world.ana, "Carpeta de Ana", [])
    beto_case = _new_case(world, world.beto, "Carpeta de Beto", [])
    _look_up(world, world.beto, BETO_ONLY)

    ana = _changes(world, world.ana, after)
    beto = _changes(world, world.beto, after)
    sara = _changes(world, world.sara, after)

    def cases(found: list[dict[str, Any]]) -> set[int]:
        return {int(item["id"]) for item in found if item["type"] == "case"}

    assert cases(ana) == {ana_case}
    assert all(item["mine"] for item in ana)
    assert beto_case in cases(beto)
    assert not any(item["type"] == "lookup" for item in ana)
    assert {ana_case, beto_case} <= cases(sara)
    assert any(item["type"] == "lookup" and not item["mine"] for item in sara)
