"""Versión 1 de la API REST (``/api/v1``).

Junta los routers del módulo. Es propio del módulo: el del monitor de
noticias arma también conceptos, búsquedas, casos y envíos.

No hace: no define rutas; cada router vive en su archivo.
"""

from fastapi import APIRouter

from app.api.v1.health import router as health_router

api_router = APIRouter()
api_router.include_router(health_router)

# Etiquetas de OpenAPI, en el orden en que se muestran en /api/v1/docs.
OPENAPI_TAGS = [
    {"name": "diagnóstico", "description": "Salud del sistema y configuración de la pantalla."},
]
