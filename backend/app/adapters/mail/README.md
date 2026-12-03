# adapters/mail

Manda los correos de las búsquedas automáticas (F6, ADR-0002): el aviso sin
ubicación y el reporte PDF de cada corrida.

- `composio_mail.py`: `ComposioMailSender`, que cumple `MailSenderPort`
  (`app/application/ports/mail_sender.py`). Manda desde una cuenta de Outlook
  o Gmail conectada en Composio, igual que el monitor (pieza adaptada; ver
  `docs/piezas-del-monitor.md`).
- El adjunto (`MailAttachment`) se escribe en una subcarpeta de
  `localizador-adjuntos` (en la carpeta temporal), la única de la que el
  cliente de Composio puede subir archivos, y se borra al terminar el envío.
- Un error queda como `MailSendError` con `retryable`: las caídas del
  proveedor (5xx, tiempo agotado) se reintentan; llave, permiso o destino
  inválidos no.
- Nunca escribe en el log el destinatario completo (`b•••@dominio`) ni el
  cuerpo.

Las pruebas usan un cliente falso (`tests/unit/adapters/test_composio_mail.py`):
ninguna llama a Composio ni manda correo.
