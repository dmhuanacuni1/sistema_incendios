"""Blueprint de estaciones: se registra con prefijo /api/estaciones."""

from flask import Blueprint

from app.controllers import estaciones_controller
from app.middleware.auth import rol_requerido

estaciones_bp = Blueprint("estaciones", __name__)

LECTORES = ("ADMINISTRADOR", "OPERADOR", "BOMBERO")


@estaciones_bp.get("/")
@rol_requerido(*LECTORES)
def listar():
    return estaciones_controller.ctrlListarEstaciones()


@estaciones_bp.get("/<int:id_estacion>/foto")
@rol_requerido(*LECTORES)
def foto(id_estacion):
    return estaciones_controller.ctrlObtenerFotoEstacion(id_estacion)


@estaciones_bp.post("/")
@rol_requerido("ADMINISTRADOR")
def registrar():
    return estaciones_controller.ctrlCURegistrarEstacion()


@estaciones_bp.route("/<int:id_estacion>", methods=["PATCH", "PUT"])
@rol_requerido("ADMINISTRADOR")
def actualizar(id_estacion):
    """Editar datos/foto, responsables, coordenadas y baja lógica; nunca DELETE."""
    return estaciones_controller.ctrlActualizarEstacion(id_estacion)


@estaciones_bp.post("/<int:id_estacion>/mover-sector")
@rol_requerido("ADMINISTRADOR")
def mover_sector(id_estacion):
    return estaciones_controller.ctrlMoverSector(id_estacion)


@estaciones_bp.post("/<int:id_estacion>/brigadas")
@rol_requerido("ADMINISTRADOR")
def asignar_brigadas(id_estacion):
    """Elige qué brigadas activas y libres pertenecen a la estación."""
    return estaciones_controller.ctrlAsignarBrigadas(id_estacion)


@estaciones_bp.get("/<int:id_estacion>/stock")
@rol_requerido(*LECTORES)
def stock(id_estacion):
    return estaciones_controller.ctrlStockEstacion(id_estacion)


@estaciones_bp.post("/<int:id_estacion>/stock")
@rol_requerido("ADMINISTRADOR")
def ajustar_stock(id_estacion):
    """Ajuste agrupado por tipo: +/− crea o ajusta el registro con auditoría."""
    return estaciones_controller.ctrlAjustarStockEstacion(id_estacion)


@estaciones_bp.get("/<int:id_estacion>/cercanas")
@rol_requerido(*LECTORES)
def cercanas(id_estacion):
    return estaciones_controller.ctrlEstacionesCercanas(id_estacion)


@estaciones_bp.get("/<int:id_estacion>/incidentes")
@rol_requerido(*LECTORES)
def incidentes(id_estacion):
    return estaciones_controller.ctrlIncidentesAtendidos(id_estacion)


@estaciones_bp.post("/<int:id_estacion>/incidentes")
@rol_requerido("ADMINISTRADOR")
def registrar_atencion(id_estacion):
    """El administrador asigna la estación; el operador despacha brigadas después."""
    return estaciones_controller.ctrlRegistrarAtencion(id_estacion)


@estaciones_bp.get("/<int:id_estacion>/llamadas")
@rol_requerido(*LECTORES)
def listar_llamadas(id_estacion):
    return estaciones_controller.ctrlListarLlamadas(id_estacion)


@estaciones_bp.post("/<int:id_estacion>/llamadas")
@rol_requerido(*LECTORES)
def registrar_llamada(id_estacion):
    return estaciones_controller.ctrlRegistrarLlamada(id_estacion)
