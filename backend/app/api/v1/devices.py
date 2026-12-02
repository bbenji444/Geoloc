"""Ficha del equipo por IMEI: ``/api/v1/devices`` (ADR-0004).

- ``POST /devices/lookup``: con el IMEI **en el cuerpo** (nunca en la URL,
  como el número), responde la ficha del equipo: marca, modelo, año,
  características por grupo, de dónde salió cada dato y el id de su foto.
  Solo el TAC (8 dígitos) se usa; el IMEI no se guarda ni se escribe en logs.
- ``GET /devices/images/{imageId}``: la foto guardada, por el id de la ficha
  (no por IMEI). La sirve nuestra API: el navegador del analista no le pide
  nada a otros sitios.

Las dos piden haber entrado (el candado de ``api/auth.py``).

No hace: no busca nada (``LookUpDevice``).
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.api.auth import CurrentUser
from app.api.errors import error_responses
from app.application.use_cases.device_lookup import LookUpDevice
from app.domain.devices import DeviceProfile

router = APIRouter(
    prefix="/devices",
    tags=["equipos"],
    responses=error_responses(status.HTTP_401_UNAUTHORIZED),
)

# La foto de un modelo no cambia: el navegador la guarda un día (solo para
# quien la pidió, «private»: va detrás de la sesión).
_IMAGE_CACHE = "private, max-age=86400"
# El IMEI más largo que se acepta es el IMEISV (16 dígitos); con separadores
# y espacios, 32 caracteres sobran.
_MAX_IMEI_CHARS = 32


class _CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class DeviceLookupIn(_CamelModel):
    """Lo que manda la pantalla."""

    imei: str = Field(
        max_length=_MAX_IMEI_CHARS, description="El IMEI como aparece en la ficha (15 dígitos)."
    )


class SpecItemOut(_CamelModel):
    """Una característica."""

    label: str
    value: str


class SpecSectionOut(_CamelModel):
    """Un grupo de características."""

    title: str
    items: list[SpecItemOut]


class SourceOut(_CamelModel):
    """De dónde salió un dato."""

    name: str
    url: str | None


class ImageCreditOut(_CamelModel):
    """Autor y licencia de la foto."""

    author: str | None
    license: str | None
    url: str | None


class DeviceOut(_CamelModel):
    """La ficha del equipo."""

    tac: str = Field(description="Los 8 dígitos del TAC (marca y modelo); no el IMEI.")
    found: bool = Field(description="Si el TAC está en la lista pública de modelos.")
    complete: bool = Field(
        description="False si el catálogo de internet no respondió (solo marca y modelo)."
    )
    brand: str | None
    name: str | None
    model_code: str | None = Field(description="Clave del fabricante («SM-S938B»).")
    year: int | None
    variant: str | None = Field(description="Variante según la lista TAC («Global Model»).")
    sections: list[SpecSectionOut]
    sources: list[SourceOut]
    image_id: int | None = Field(
        description="Id para GET /devices/images/{imageId}; null sin foto."
    )
    image_credit: ImageCreditOut | None
    fetched_at: datetime = Field(description="Cuándo se armó la ficha (UTC).")

    @classmethod
    def of(cls, profile: DeviceProfile) -> "DeviceOut":
        """Desde el caso de uso."""
        credit = profile.image_credit
        return cls(
            tac=profile.tac,
            found=profile.found,
            complete=profile.complete,
            brand=profile.brand,
            name=profile.name,
            model_code=profile.model_code,
            year=profile.year,
            variant=profile.variant,
            sections=[
                SpecSectionOut(
                    title=section.title,
                    items=[SpecItemOut(label=i.label, value=i.value) for i in section.items],
                )
                for section in profile.sections
            ],
            sources=[SourceOut(name=source.name, url=source.url) for source in profile.sources],
            image_id=profile.profile_id if profile.has_image else None,
            image_credit=ImageCreditOut(
                author=credit.author, license=credit.license, url=credit.url
            )
            if credit and profile.has_image
            else None,
            fetched_at=profile.fetched_at,
        )


def get_device_lookup(request: Request) -> LookUpDevice:
    """La ficha del equipo armada al arrancar (las pruebas la reemplazan)."""
    lookup: LookUpDevice = request.app.state.device_lookup
    return lookup


Devices = Annotated[LookUpDevice, Depends(get_device_lookup)]


@router.post(
    "/lookup",
    response_model=DeviceOut,
    summary="Ficha del equipo de un IMEI",
    responses=error_responses(status.HTTP_503_SERVICE_UNAVAILABLE),
)
async def look_up_device(body: DeviceLookupIn, user: CurrentUser, devices: Devices) -> DeviceOut:
    """Marca, modelo, características y foto del equipo (solo con el TAC)."""
    return DeviceOut.of(await devices.run(body.imei))


@router.get(
    "/images/{image_id}",
    summary="Foto del equipo",
    response_class=Response,
    responses={
        **error_responses(status.HTTP_404_NOT_FOUND),
        200: {"content": {"image/jpeg": {}, "image/png": {}, "image/webp": {}}},
    },
)
async def device_image(
    image_id: Annotated[int, Path(ge=1, description="El imageId de la ficha.")],
    user: CurrentUser,
    devices: Devices,
) -> Response:
    """La foto guardada, servida por nuestra API."""
    image = await devices.image(image_id)
    return Response(
        content=image.content,
        media_type=image.media_type,
        headers={"Cache-Control": _IMAGE_CACHE, "X-Content-Type-Options": "nosniff"},
    )
