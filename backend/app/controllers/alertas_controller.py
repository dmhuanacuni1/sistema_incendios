from flask import g, request
from app.models.alertas import Alerta, AlertaDestinatario
from app.services.alertas_service import AlertasService
from app.views.response_view import success_response
from app.middleware.error_handler import ValidationError

class AlertasController:
    def __init__(self):
        self._service = AlertasService()

    def mis_alertas(self):
        """Para que el Bombero/Ciudadano vea sus notificaciones."""
        usuario = g.usuario
        destinatarios = AlertaDestinatario.query.filter_by(id_persona=usuario.id_persona).order_by(AlertaDestinatario.id_alerta.desc()).all()
        
        data = []
        for dest in destinatarios:
            data.append({
                "id_alerta": dest.id_alerta,
                "id_incidente": dest.alerta.id_incidente, # <-- AGREGADO: Para que salga el #ID
                "mensaje": dest.alerta.mensaje,
                "tipo": dest.alerta.tipo.nombre,
                "fecha": dest.alerta.fecha_hora.isoformat(),
                "confirmada": dest.confirmada,
                "estado_envio": dest.estado_envio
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
        """Para Operador/Admin (ven todo) y Bombero (ve solo sus asignaciones)."""
        usuario = g.usuario
        rol_usuario = getattr(getattr(usuario, "rol", None), "nombre_rol", "")
        
        # Ahora permitimos al Bombero
        if rol_usuario not in ["ADMINISTRADOR", "OPERADOR", "BOMBERO"]:
            raise ValidationError("No tiene permisos para ver el historial de alertas.")

        # Base de la consulta: excluimos los reportes de ciudadanos
        query = Alerta.query.filter(~Alerta.mensaje.like("✅ REPORTE REGISTRADO%"))

        # Si es BOMBERO, hacemos JOIN con la tabla de destinatarios para que solo vea las suyas
        if rol_usuario == "BOMBERO":
            query = query.join(AlertaDestinatario).filter(
                AlertaDestinatario.id_persona == usuario.id_persona
            )

        alertas = query.order_by(Alerta.fecha_hora.desc()).limit(100).all()
        
        data = []
        for a in alertas:
            prioridad = "Media"
            if "ROJA" in a.tipo.nombre: prioridad = "Crítica"
            elif "AMARILLA" in a.tipo.nombre: prioridad = "Alta"
            elif "VERDE" in a.tipo.nombre: prioridad = "Baja"

            ubicacion = "Ubicación no registrada"
            if a.incidente and a.incidente.ubicacion:
                ubicacion = a.incidente.ubicacion

            estado = "Pendiente" 
            if prioridad == "Crítica": estado = "Alerta Inmediata"
            elif prioridad == "Baja": estado = "Atendida"

            data.append({
                "id_alerta": a.id_alerta,
                "codigo": f"ALT-{a.id_alerta:03d}",
                "id_incidente": a.id_incidente,
                "tipo": a.tipo.nombre,
                "mensaje": a.mensaje,
                "ubicacion": ubicacion,
                "prioridad": prioridad,
                "estado": estado,
                "fecha_hora": a.fecha_hora.isoformat()
            })
        
        return success_response(data=data, message="Historial de alertas")