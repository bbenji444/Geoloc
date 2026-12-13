"""Los correos del reporte y el correo que lo lleva (``report_emails``, ``automatic_reports``)."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest

from app.domain.automatic_lookups import AutomaticLookupDraft, RunStatus
from app.domain.automatic_reports import report_mail_content
from app.domain.errors import ScheduleValidationError
from app.domain.lookup import LookupSource
from app.domain.report_emails import MAX_EMAIL_CHARS, MAX_REPORT_EMAILS, clean_report_emails

SLOT = datetime(2026, 12, 2, 15, 0, tzinfo=ZoneInfo("America/Mexico_City"))


def test_limpia_espacios_mayusculas_y_repetidos_en_orden() -> None:
    raw = [" Jefa@Ejemplo.test", "equipo@ejemplo.test", "jefa@ejemplo.test ", "  "]

    assert clean_report_emails(raw) == ("jefa@ejemplo.test", "equipo@ejemplo.test")


@pytest.mark.parametrize(
    "bad", ["sin-arroba", "a@b", "con espacio@ejemplo.test", "a@@ejemplo.test"]
)
def test_rechaza_lo_que_no_parece_correo(bad: str) -> None:
    with pytest.raises(ScheduleValidationError) as caught:
        clean_report_emails([bad])

    problems = caught.value.details["problemas"]
    assert isinstance(problems, list)
    assert problems[0]["campo"] == "reportEmails"


def test_rechaza_un_correo_demasiado_largo() -> None:
    too_long = "a" * MAX_EMAIL_CHARS + "@ejemplo.test"

    with pytest.raises(ScheduleValidationError):
        clean_report_emails([too_long])


def test_tiene_tope_de_correos() -> None:
    emails = [f"persona{i}@ejemplo.test" for i in range(MAX_REPORT_EMAILS + 1)]

    assert len(clean_report_emails(emails[:MAX_REPORT_EMAILS])) == MAX_REPORT_EMAILS
    with pytest.raises(ScheduleValidationError, match="como máximo"):
        clean_report_emails(emails)


def test_el_formulario_revisa_los_correos() -> None:
    draft = AutomaticLookupDraft.validated(
        query="55 5000 0001",
        source=LookupSource.A,
        note="",
        times=(420,),
        days=(),
        ends_on=date(2026, 12, 5),
        notify_email=False,
        is_active=True,
        today=date(2026, 12, 2),
        report_emails=("Equipo@Ejemplo.test",),
    )

    assert draft.report_emails == ("equipo@ejemplo.test",)


def test_el_correo_lleva_el_numero_tapado_y_el_adjunto() -> None:
    content = report_mail_content(
        query="5550005088",
        source=LookupSource.B,
        status=RunStatus.NOT_FOUND,
        slot=SLOT,
        note="Caso <Robo>",
        attachment_names=("reporte.pdf", "reporte.html"),
    )

    assert content.subject == "Reporte 55 •••• 5088 · corrida 02/12/2026, 15:00 (CDMX)"
    assert "5550005088" not in content.html_body
    assert "Altán" in content.html_body
    assert "Error" in content.html_body
    assert "Caso &lt;Robo&gt;" in content.html_body
    assert "va adjunto: <i>reporte.pdf</i> y <i>reporte.html</i>" in content.html_body
    assert "se abre con el navegador" in content.html_body
    assert "no está disponible" not in content.html_body


def test_sin_reporte_el_correo_lo_dice() -> None:
    content = report_mail_content(
        query="5550005088",
        source=LookupSource.A,
        status=RunStatus.FOUND,
        slot=SLOT,
        note="",
        attachment_names=(),
    )

    assert "no está disponible" in content.html_body
    assert "Nota" not in content.html_body


def test_con_un_solo_formato_dice_que_falta_el_otro() -> None:
    content = report_mail_content(
        query="5550005088",
        source=LookupSource.A,
        status=RunStatus.FOUND,
        slot=SLOT,
        note="",
        attachment_names=("reporte.pdf",),
    )

    assert "va adjunto: <i>reporte.pdf</i>." in content.html_body
    assert "El otro formato de esta corrida no está disponible" in content.html_body
    assert "navegador" not in content.html_body
