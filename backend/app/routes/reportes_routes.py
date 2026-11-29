"""Blueprint de reportes operativos (prefijo /api/reportes)."""

from flask import Blueprint

from app.controllers import reportes_controller
from app.middleware.auth import rol_requerido

reportes_bp = Blueprint("reportes", __name__)


@reportes_bp.get("/bajas")
@rol_requerido("ADMINISTRADOR", "OPERADOR")
def bajas():
    return reportes_controller.bajas()


@reportes_bp.get("/atencion-estaciones")
@rol_requerido("ADMINISTRADOR", "OPERADOR")
def atencion_estaciones():
    return reportes_controller.atencion_estaciones()
