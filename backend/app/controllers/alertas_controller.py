from flask import g, jsonify, request

from app.models.alertas import Alerta, AlertaDestinatario
from app.services import flujo_alertas_service
from app.services.alertas_service import AlertasService
from app.services.estaciones_service import ErrorModulo
from app.views.response_view import success_response
from app.middleware.error_handler import ValidationError


class AlertasController:
    def __init__(self):
        self._service = AlertasService()

    def mis_alertas(self):
        """Para que el Bombero/Ciudadano vea sus notificaciones."""
        usuario = g.usuario
        destinatarios = AlertaDestinatario.query.filter_by(
            id_persona=usuario.id_persona
        ).order_by(AlertaDestinatario.id_alerta.desc()).all()

        data = []
        for dest in destinatarios:
            data.append({
                "id_alerta": dest.id_alerta,
                "id_incidente": dest.alerta.id_incidente,
                "mensaje": dest.alerta.mensaje,
                "tipo": dest.alerta.tipo.nombre,
                "fecha": dest.alerta.fecha_hora.isoformat(),
                "confirmada": dest.confirmada,
                "estado_envio": dest.estado_envio,
            })
        return success_response(data=data, message="Mis alertas")

    def confirmar(self, id_alerta: int):
        """El usuario confirma que recibió la alerta."""
        usuario = g.usuario
        exito = self._service.confirmar_recepcion(id_alerta, usuario.id_persona)
        if not exito:
            raise ValidationError("Alerta no encontrada o no asignada a usted.")
        return success_response(message="Recepción confirmada correctamente")

    def historial(self):
        """Historial de alertas dirigidas al usuario autenticado."""
        usuario = g.usuario
        rol_usuario = getattr(getattr(usuario, "rol", None), "nombre_rol", "")

        if rol_usuario not in ["ADMINISTRADOR", "OPERADOR", "BOMBERO"]:
            raise ValidationError("No tiene permisos para ver el historial de alertas.")

        query = (
            Alerta.query
            .join(AlertaDestinatario)
            .filter(
                AlertaDestinatario.id_persona == usuario.id_persona,
                ~Alerta.mensaje.like("✅ REPORTE REGISTRADO%"),
            )
        )

        alertas = query.order_by(Alerta.fecha_hora.desc()).limit(100).all()

        data = []
        for a in alertas:
            prioridad = "Media"
            if "ROJA" in a.tipo.nombre:
                prioridad = "Crítica"
            elif "AMARILLA" in a.tipo.nombre:
                prioridad = "Alta"
            elif "VERDE" in a.tipo.nombre:
                prioridad = "Baja"

            ubicacion = "Ubicación no registrada"
            if a.incidente and a.incidente.ubicacion:
                ubicacion = a.incidente.ubicacion

            estado = "Pendiente"
            if prioridad == "Crítica":
                estado = "Alerta Inmediata"
            elif prioridad == "Baja":
                estado = "Atendida"

            data.append({
                "id_alerta": a.id_alerta,
                "codigo": f"ALT-{a.id_alerta:03d}",
                "id_incidente": a.id_incidente,
                "tipo": a.tipo.nombre,
                "mensaje": a.mensaje,
                "ubicacion": ubicacion,
                "prioridad": prioridad,
                "estado": estado,
                "fecha_hora": a.fecha_hora.isoformat(),
            })

        return success_response(data=data, message="Historial de alertas")

    def flujo(self, id_alerta: int):
        """Brigadas, incidente y zonas de riesgo vinculados a una alerta."""
        try:
            return jsonify(flujo_alertas_service.consultar(id_alerta))
        except ErrorModulo as exc:
            return jsonify({"error": exc.mensaje, "campo": exc.campo}), exc.codigo

    def vincular_flujo(self, id_alerta: int):
        datos = request.get_json(silent=True)
        try:
            flujo = flujo_alertas_service.vincular(
                id_alerta, datos if isinstance(datos, dict) else {}
            )
        except ErrorModulo as exc:
            return jsonify({"error": exc.mensaje, "campo": exc.campo}), exc.codigo
        return jsonify({"mensaje": "Flujo de alerta actualizado", "flujo": flujo})
