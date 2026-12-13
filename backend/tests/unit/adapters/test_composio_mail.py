"""Pruebas de ``ComposioMailSender`` con un cliente falso: nunca llaman a Composio."""

import logging
from pathlib import Path
from typing import Any

import pytest

from app.adapters.mail.composio_mail import ComposioMailSender, MailProvider, mask_address
from app.application.ports.mail_sender import MailAttachment, MailSenderPort, MailSendError
from tests.unit.fake_mail import FakeMailSender

pytestmark = pytest.mark.anyio

TO = "benji.prueba@example.com"
SUBJECT = "Búsqueda automática: 55 •••• 5088"
BODY = "<p>Hay un resultado nuevo de 55 •••• 5088.</p>"


class FakeTools:
    def __init__(self, result: Any = None, error: Exception | None = None) -> None:
        self.result = result if result is not None else {"successful": True, "data": {}}
        self.error = error
        self.calls: list[tuple[str, dict[str, Any], dict[str, Any]]] = []

    def execute(self, slug: str, arguments: dict[str, Any], **kwargs: Any) -> Any:
        self.calls.append((slug, arguments, kwargs))
        if self.error is not None:
            raise self.error
        return self.result


class FakeClient:
    def __init__(self, tools: FakeTools) -> None:
        self._tools = tools

    @property
    def tools(self) -> FakeTools:
        return self._tools


def _sender(tools: FakeTools, provider: str = "outlook") -> ComposioMailSender:
    return ComposioMailSender(
        user_id="oraculo-localizador",
        account_id="ca_prueba",
        provider=provider,
        client=FakeClient(tools),
    )


async def _send(sender: ComposioMailSender) -> str:
    return await sender.send(to=TO, subject=SUBJECT, html_body=BODY)


async def test_outlook_usa_su_herramienta_y_el_campo_to() -> None:
    tools = FakeTools({"successful": True, "data": {"id": "AAMk-1"}})

    ref = await _send(_sender(tools, "outlook"))

    assert ref == "AAMk-1"
    slug, arguments, kwargs = tools.calls[0]
    assert slug == "OUTLOOK_SEND_EMAIL"
    assert arguments == {"to": TO, "subject": SUBJECT, "body": BODY, "is_html": True}
    assert kwargs == {
        "user_id": "oraculo-localizador",
        "connected_account_id": "ca_prueba",
        "dangerously_skip_version_check": True,
    }


async def test_gmail_usa_su_herramienta_y_recipient_email() -> None:
    tools = FakeTools({"successful": True, "data": {"message_id": "gm-7"}})

    ref = await _send(_sender(tools, MailProvider.GMAIL))

    assert ref == "gm-7"
    slug, arguments, _ = tools.calls[0]
    assert slug == "GMAIL_SEND_EMAIL"
    assert arguments == {
        "recipient_email": TO,
        "subject": SUBJECT,
        "body": BODY,
        "is_html": True,
    }


async def test_exito_sin_referencia_regresa_vacio() -> None:
    assert await _send(_sender(FakeTools({"successful": True, "data": None}))) == ""


async def test_lee_resultados_como_objetos_de_la_libreria() -> None:
    class Result:
        def model_dump(self) -> dict[str, Any]:
            return {"successful": True, "data": {"internetMessageId": "<m@x>"}}

    assert await _send(_sender(FakeTools(Result()))) == "<m@x>"


@pytest.mark.parametrize(
    "error",
    [
        "502 Bad Gateway: returned an invalid or incomplete response",
        "Request timed out",
        "Service Unavailable",
        "connection reset by peer",
    ],
)
async def test_caida_del_proveedor_se_reintenta(error: str) -> None:
    with pytest.raises(MailSendError) as caught:
        await _send(_sender(FakeTools({"successful": False, "error": error})))

    assert caught.value.retryable is True


@pytest.mark.parametrize(
    "error",
    ["401 Unauthorized", "403 Forbidden", "Invalid recipient", "Account not found"],
)
async def test_llave_permiso_o_destino_invalido_no_se_reintenta(error: str) -> None:
    with pytest.raises(MailSendError) as caught:
        await _send(_sender(FakeTools({"successful": False, "error": error})))

    assert caught.value.retryable is False


async def test_excepcion_de_la_libreria_es_mail_send_error() -> None:
    tools = FakeTools(error=RuntimeError("ConnectTimeout: timed out"))

    with pytest.raises(MailSendError) as caught:
        await _send(_sender(tools))

    assert caught.value.retryable is True
    assert caught.value.message.startswith("Composio: ")
    assert caught.value.__cause__ is None


async def test_nunca_registra_el_destinatario_completo_ni_el_cuerpo(
    caplog: pytest.LogCaptureFixture,
) -> None:
    error = f"Invalid recipient {TO.upper()} for message {BODY}"
    tools = FakeTools({"successful": False, "error": error})
    caplog.set_level(logging.DEBUG)

    with pytest.raises(MailSendError) as caught:
        await _send(_sender(tools))

    assert caught.value.retryable is False
    assert TO not in caught.value.message.lower()
    assert BODY not in caught.value.message
    assert caplog.records
    for record in caplog.records:
        everything = " ".join(str(value) for value in vars(record).values()).lower()
        assert TO not in everything
        assert BODY.lower() not in everything
    assert getattr(caplog.records[0], "to", None) == "b•••@example.com"


async def test_tambien_limpia_el_texto_de_la_excepcion(caplog: pytest.LogCaptureFixture) -> None:
    tools = FakeTools(error=RuntimeError(f"503 for {TO}"))
    caplog.set_level(logging.DEBUG)

    with pytest.raises(MailSendError) as caught:
        await _send(_sender(tools))

    assert TO not in caught.value.message
    assert all(TO not in str(vars(record)) for record in caplog.records)


def test_mask_address_tapa_el_usuario() -> None:
    assert mask_address("benji@example.com") == "b•••@example.com"
    assert mask_address("sin-arroba") == "s•••"


@pytest.mark.parametrize(
    ("api_key", "client"),
    [(None, None), ("", None), ("ak_prueba", FakeClient(FakeTools()))],
)
def test_pide_llave_o_cliente_uno_de_los_dos(api_key: str | None, client: Any) -> None:
    with pytest.raises(ValueError, match="api_key o client"):
        ComposioMailSender(
            user_id="u", account_id="a", provider="outlook", api_key=api_key, client=client
        )


def test_rechaza_un_proveedor_desconocido() -> None:
    with pytest.raises(ValueError, match="yahoo"):
        _sender(FakeTools(), "yahoo")


async def test_el_falso_cumple_el_puerto() -> None:
    fake: MailSenderPort = FakeMailSender()

    assert await fake.send(to=TO, subject=SUBJECT, html_body=BODY) == "fake-1"


async def test_el_falso_lanza_el_error_que_se_le_da() -> None:
    fake = FakeMailSender(fail=MailSendError("caído", retryable=True))

    with pytest.raises(MailSendError):
        await fake.send(to=TO, subject=SUBJECT, html_body=BODY)
    assert fake.attempts == 1
    assert fake.sent == []


class FileCheckingTools(FakeTools):
    """Anota si el adjunto existía, y qué traía, en el momento de mandar."""

    def __init__(self) -> None:
        super().__init__()
        self.seen: list[tuple[Path, bytes]] = []

    def execute(self, slug: str, arguments: dict[str, Any], **kwargs: Any) -> Any:
        value = arguments["attachment"]
        for item in value if isinstance(value, list) else [value]:
            path = Path(item)
            self.seen.append((path, path.read_bytes()))
        return super().execute(slug, arguments, **kwargs)


async def test_adjunta_el_pdf_desde_su_carpeta_y_lo_borra_al_terminar(tmp_path: Path) -> None:
    tools = FileCheckingTools()
    sender = ComposioMailSender(
        user_id="oraculo-localizador",
        account_id="ca_prueba",
        provider="outlook",
        client=FakeClient(tools),
        upload_dir=tmp_path,
    )
    pdf = MailAttachment("../reporte consulta 41.pdf", b"%PDF-1.7 falso")

    await sender.send(to=TO, subject=SUBJECT, html_body=BODY, attachments=[pdf])

    [(path, content)] = tools.seen
    assert content == pdf.content
    # Dentro de su carpeta, sin subir de nivel ni espacios en el nombre.
    assert path.is_relative_to(tmp_path)
    assert path.name == "reporte_consulta_41.pdf"
    assert not path.exists()
    assert list(tmp_path.iterdir()) == []


async def test_si_falla_con_adjunto_tambien_borra_el_pdf(tmp_path: Path) -> None:
    tools = FakeTools({"successful": False, "error": "502 Bad Gateway"})
    sender = ComposioMailSender(
        user_id="u", account_id="a", provider="gmail", client=FakeClient(tools), upload_dir=tmp_path
    )

    with pytest.raises(MailSendError):
        await sender.send(
            to=TO,
            subject=SUBJECT,
            html_body=BODY,
            attachments=[MailAttachment("r.pdf", b"x"), MailAttachment("r.html", b"y")],
        )

    assert "attachment" in tools.calls[0][1]
    assert list(tmp_path.iterdir()) == []


async def test_con_pdf_y_html_manda_la_lista_de_rutas_y_las_borra(tmp_path: Path) -> None:
    tools = FileCheckingTools()
    sender = ComposioMailSender(
        user_id="u", account_id="a", provider="gmail", client=FakeClient(tools), upload_dir=tmp_path
    )
    pdf = MailAttachment("reporte-consulta-41.pdf", b"%PDF-1.7 falso")
    html = MailAttachment("reporte-consulta-41.html", b"<!doctype html>")

    await sender.send(to=TO, subject=SUBJECT, html_body=BODY, attachments=[pdf, html])

    # Los dos en una sola llamada, como lista (el esquema de Composio acepta
    # «a single file or a list of files»), en el mismo orden.
    [(_, arguments, _)] = tools.calls
    assert isinstance(arguments["attachment"], list)
    assert [(path.name, content) for path, content in tools.seen] == [
        ("reporte-consulta-41.pdf", pdf.content),
        ("reporte-consulta-41.html", html.content),
    ]
    assert list(tmp_path.iterdir()) == []
