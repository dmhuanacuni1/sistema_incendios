"""Blueprint de recursos: se registra con prefijo /api/recursos."""

from flask import Blueprint, jsonify

from app.controllers import estaciones_controller, recursos_controller
from app.middleware.auth import rol_requerido

recursos_bp = Blueprint("recursos", __name__)

LECTORES = ("ADMINISTRADOR", "OPERADOR", "BOMBERO")


@recursos_bp.get("/consultar")
@rol_requerido(*LECTORES)
def consultar():
    return estaciones_controller.ctrlCUConsultar()


@recursos_bp.get("/catalogo")
@rol_requerido(*LECTORES)
def catalogo():
    return recursos_controller.ctrlCatalogo()


@recursos_bp.get("/inventario")
@rol_requerido(*LECTORES)
def inventario():
    """Recursos agrupados con las estaciones donde están asignados."""
    return recursos_controller.ctrlInventarioPorRecurso()


@recursos_bp.post("/")
@rol_requerido("ADMINISTRADOR")
def registrar():
    return recursos_controller.ctrlCURegistrarUnidadRecurso()


@recursos_bp.route("/<tipo>/<int:id_registro>", methods=["PATCH", "PUT"])
@rol_requerido("ADMINISTRADOR")
def editar(tipo, id_registro):
    return recursos_controller.ctrlEditarUnidadRecurso(tipo, id_registro)


@recursos_bp.patch("/<tipo>/<int:id_registro>/estado")
@rol_requerido("ADMINISTRADOR", "OPERADOR", "BOMBERO")
def cambiar_estado(tipo, id_registro):
    return recursos_controller.ctrlCUActualizarEstado(tipo, id_registro)


@recursos_bp.post("/<tipo>/<int:id_registro>/reactivar")
@rol_requerido("ADMINISTRADOR", "OPERADOR")
def reactivar(tipo, id_registro):
    return recursos_controller.ctrlReactivar(tipo, id_registro)


@recursos_bp.post("/<tipo>/<int:id_registro>/reasignar")
@rol_requerido("ADMINISTRADOR", "OPERADOR")
def reasignar(tipo, id_registro):
    return recursos_controller.ctrlReasignar(tipo, id_registro)


@recursos_bp.post("/<tipo>/<int:id_registro>/asignaciones")
@rol_requerido("ADMINISTRADOR", "OPERADOR")
def asignar(tipo, id_registro):
    return recursos_controller.ctrlAsignar(tipo, id_registro)


@recursos_bp.get("/<tipo>/<int:id_registro>/asignaciones")
@rol_requerido(*LECTORES)
def historial_asignaciones(tipo, id_registro):
    return recursos_controller.ctrlHistorialAsignaciones(tipo, id_registro)


@recursos_bp.post("/<tipo>/<int:id_registro>/mover-parte")
@rol_requerido("ADMINISTRADOR", "OPERADOR")
def mover_parte(tipo, id_registro):
    if tipo.lower() != "recurso":
        return jsonify({"error": "El traslado parcial solo aplica a recursos", "campo": "tipo"}), 400
    return recursos_controller.ctrlMoverParte(id_registro)


@recursos_bp.get("/<tipo>/<int:id_registro>/movimientos")
@rol_requerido(*LECTORES)
def movimientos(tipo, id_registro):
    if tipo.lower() != "recurso":
        return jsonify({"error": "Los movimientos solo aplican a recursos", "campo": "tipo"}), 400
    return recursos_controller.ctrlMovimientos(id_registro)
