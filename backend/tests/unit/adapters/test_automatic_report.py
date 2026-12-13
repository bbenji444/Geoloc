"""``GeneratedAutomaticReport``: el PDF del correo sale de ``GenerateReports``."""

from typing import cast

import pytest

from app.adapters.reports.automatic_report import GeneratedAutomaticReport
from app.application.ports.automatic_report import AutomaticReportPort
from app.application.use_cases.reports import GenerateReports, ReportFile
from app.domain.access import AuthUser, Role
from app.domain.errors import CaseNotFoundError
from app.domain.reports import ReportFormat

pytestmark = pytest.mark.anyio

ANA = AuthUser(5, "ana", "Ana", Role.USER)


class FakeReports:
    """Lo que se usa de ``GenerateReports``; anota qué se pidió."""

    def __init__(self, *, case_missing: bool = False) -> None:
        self.case_missing = case_missing
        self.asked: list[tuple[str, int, str | None, ReportFormat]] = []

    async def case(
        self, user: AuthUser, ip: str | None, case_id: int, fmt: ReportFormat
    ) -> ReportFile:
        self.asked.append(("case", case_id, ip, fmt))
        if self.case_missing:
            raise CaseNotFoundError("No existe esa carpeta.")
        return ReportFile(b"%PDF caso", "application/pdf", "reporte-caso.pdf")

    async def lookup(
        self, user: AuthUser, ip: str | None, lookup_id: int, fmt: ReportFormat
    ) -> ReportFile:
        self.asked.append(("lookup", lookup_id, ip, fmt))
        return ReportFile(b"%PDF consulta", "application/pdf", "reporte-consulta.pdf")


def _adapter(fake: FakeReports) -> AutomaticReportPort:
    return GeneratedAutomaticReport(cast(GenerateReports, fake))


async def test_sin_carpeta_da_el_pdf_de_la_consulta() -> None:
    fake = FakeReports()

    pdf = await _adapter(fake).report(ANA, 41, None, ReportFormat.PDF)

    assert (pdf.filename, pdf.content) == ("reporte-consulta.pdf", b"%PDF consulta")
    assert fake.asked == [("lookup", 41, None, ReportFormat.PDF)]


async def test_pide_el_formato_que_se_le_da() -> None:
    fake = FakeReports()

    await _adapter(fake).report(ANA, 41, None, ReportFormat.HTML)
    await _adapter(fake).report(ANA, 41, 3, ReportFormat.HTML)

    assert fake.asked == [
        ("lookup", 41, None, ReportFormat.HTML),
        ("case", 3, None, ReportFormat.HTML),
    ]


async def test_con_carpeta_da_el_pdf_de_la_carpeta() -> None:
    fake = FakeReports()

    pdf = await _adapter(fake).report(ANA, 41, 3, ReportFormat.PDF)

    assert pdf.filename == "reporte-caso.pdf"
    assert fake.asked == [("case", 3, None, ReportFormat.PDF)]


async def test_si_la_carpeta_ya_no_se_ve_da_el_de_la_consulta() -> None:
    fake = FakeReports(case_missing=True)

    pdf = await _adapter(fake).report(ANA, 41, 3, ReportFormat.PDF)

    assert pdf.filename == "reporte-consulta.pdf"
    assert [kind for kind, *_ in fake.asked] == ["case", "lookup"]
