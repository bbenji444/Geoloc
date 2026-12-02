"""Reglas de la ficha del equipo: el TAC, los nombres y la vigencia de la caché."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from app.domain.devices import (
    CachePolicy,
    DeviceDetails,
    DeviceProfile,
    ImageCredit,
    InvalidImeiError,
    SourceRef,
    SpecItem,
    SpecSection,
    TacEntry,
    display_name,
    is_tac,
    profile_from,
    tac_of,
)

NOW = datetime(2026, 12, 1, 18, 0, tzinfo=UTC)
# El TAC del ejemplo de Benji, con relleno inventado (no es un IMEI real).
EXAMPLE_IMEI = "351949220000001"
POLICY = CachePolicy(keep_found=timedelta(days=180), keep_partial=timedelta(days=7))
SECTION = SpecSection("Batería", (SpecItem("Batería", "5000 mAh"),))
LIST = SourceRef("Lista TAC", "https://example.org")


@pytest.mark.parametrize(
    "imei",
    [
        EXAMPLE_IMEI,
        "35 194922 000000 1",
        "35-194922-000000-1",
        "35/194922/000000/1",
        "35194922000000",  # 14 dígitos, sin verificador
        "3519492200000012",  # 16 dígitos, IMEISV
    ],
)
def test_toma_solo_el_tac_del_imei(imei: str) -> None:
    assert tac_of(imei) == "35194922"


@pytest.mark.parametrize("imei", ["", "3519492", "35194922000000123", "35194922ABCDEFG", "١٢٣"])
def test_rechaza_lo_que_no_es_un_imei(imei: str) -> None:
    with pytest.raises(InvalidImeiError) as error:
        tac_of(imei)
    assert error.value.code == "invalid_imei"
    # El mensaje es fijo: nunca repite lo que se escribió.
    assert error.value.message == "El IMEI debe tener 15 dígitos (se aceptan 14 o 16)."


def test_reconoce_un_tac() -> None:
    assert is_tac("35194922")
    assert not is_tac("3519492")
    assert not is_tac("3519492A")


@pytest.mark.parametrize(
    ("raw", "shown"),
    [
        ("SAMSUNG GALAXY S25 ULTRA", "Samsung Galaxy S25 Ultra"),
        ("APPLE IPHONE 13", "Apple iPhone 13"),
        ("ZTE NUBIA NEO 2 5G", "ZTE Nubia Neo 2 5G"),
        ("VIVO Y71", "vivo Y71"),
        ("XIAOMI  REDMI NOTE 14S", "Xiaomi Redmi Note 14S"),
        ("Nokia 1620", "Nokia 1620"),
    ],
)
def test_deja_legibles_los_nombres_en_mayusculas(raw: str, shown: str) -> None:
    assert display_name(raw) == shown


BASE = DeviceProfile(tac="35194922", found=True, fetched_at=NOW)


def test_una_ficha_con_caracteristicas_vale_medio_anio() -> None:
    profile = replace(BASE, sections=(SECTION,), fetched_at=NOW - timedelta(days=179))
    assert POLICY.is_fresh(profile, NOW)
    assert not POLICY.is_fresh(profile, NOW + timedelta(days=2))


def test_una_ficha_sin_caracteristicas_se_reintenta_a_la_semana() -> None:
    profile = replace(BASE, fetched_at=NOW - timedelta(days=6))
    assert POLICY.is_fresh(profile, NOW)
    assert not POLICY.is_fresh(profile, NOW + timedelta(days=2))


def test_un_tac_desconocido_se_reintenta_si_llega_una_lista_nueva() -> None:
    missing = replace(BASE, found=False, fetched_at=NOW - timedelta(days=1))
    assert POLICY.is_fresh(missing, NOW, list_loaded_at=NOW - timedelta(days=3))
    assert not POLICY.is_fresh(missing, NOW, list_loaded_at=NOW - timedelta(hours=1))
    assert not POLICY.is_fresh(missing, NOW + timedelta(days=7))


def test_una_ficha_a_medias_nunca_esta_vigente() -> None:
    assert not POLICY.is_fresh(replace(BASE, complete=False, sections=(SECTION,)), NOW)


def test_junta_la_lista_tac_y_el_catalogo() -> None:
    entry = TacEntry("35194922", "SAMSUNG", "SAMSUNG GALAXY S25 ULTRA", "SM-S938B", 2025)
    credit = ImageCredit("Autor", "CC BY-SA 4.0", "https://commons.wikimedia.org/x")
    details = DeviceDetails(
        title="Samsung Galaxy S25 Ultra",
        sections=(SECTION,),
        sources=(SourceRef("Wikipedia", "https://en.wikipedia.org/x"),),
        image_url="https://upload.wikimedia.org/x.jpg",
        image_credit=credit,
    )
    profile = profile_from(
        entry, details, fetched_at=NOW, has_image=True, complete=True, list_source=LIST
    )
    assert profile.brand == "Samsung"
    assert profile.name == "Samsung Galaxy S25 Ultra"
    assert profile.model_code == "SM-S938B"
    assert profile.year == 2025
    assert profile.sections == (SECTION,)
    assert [source.name for source in profile.sources] == ["Lista TAC", "Wikipedia"]
    assert profile.image_credit == credit


def test_sin_catalogo_usa_el_nombre_de_la_lista_y_no_da_credito_de_foto() -> None:
    entry = TacEntry("35104463", "APPLE", "APPLE IPHONE 13")
    details = DeviceDetails(title=None, image_credit=ImageCredit("Autor"))
    profile = profile_from(
        entry, details, fetched_at=NOW, has_image=False, complete=True, list_source=LIST
    )
    assert profile.name == "Apple iPhone 13"
    assert profile.image_credit is None
    bare = profile_from(
        entry, None, fetched_at=NOW, has_image=False, complete=False, list_source=LIST
    )
    assert bare.sources == (LIST,)
    assert not bare.complete
