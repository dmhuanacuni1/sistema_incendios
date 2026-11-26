from flask import Blueprint, request
from app.controllers.alertas_controller import AlertasController
from app.middleware.auth import login_requerido, rol_requerido

alertas_bp = Blueprint("alertas", __name__)
controller = AlertasController()

@alertas_bp.get("/mis-alertas")
@login_requerido
def mis_alertas():
    return controller.mis_alertas()

@alertas_bp.put("/<int:id_alerta>/confirmar")
@login_requerido
def confirmar(id_alerta):
    return controller.confirmar(id_alerta)

@alertas_bp.get("/historial")
@login_requerido
def historial():
    return controller.historial()

@alertas_bp.route("/<int:id_alerta>/flujo", methods=["GET", "PUT"])
@rol_requerido("ADMINISTRADOR", "OPERADOR")
def flujo(id_alerta):
    if request.method == "PUT":
        return controller.vincular_flujo(id_alerta)
    return controller.flujo(id_alerta)