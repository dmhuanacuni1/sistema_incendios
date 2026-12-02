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
        """Historial de alertas dirigidas al usuario autenticado (cualquier rol)."""
        usuario = g.usuario
        rol_usuario = getattr(getattr(usuario, "rol", None), "nombre_rol", "")

        if rol_usuario not in ["ADMINISTRADOR", "OPERADOR", "BOMBERO"]:
            raise ValidationError("No tiene permisos para ver el historial de alertas.")

        # Base: excluir reportes ciudadanos (no aplican a esta bandeja)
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
            if "ROJA" in a.tipo.nombre: prioridad = "Crítica"
            elif "AMARILLA" in a.tipo.nombre: prioridad = "Alta"
            elif "VERDE" in a.tipo.nombre: prioridad = "Baja"

            ubicacion = "Ubicación no registrada"
            if a.incidente and a.incidente.ubicacion:
                ubicacion = a.incidente.ubicacion

            # 👇 NUEVA LÓGICA DE ESTADO 👇
            # El estado ahora depende del estado del incidente vinculado, no solo del color de la alerta
            if a.incidente:
                estado_inc = a.incidente.estado
                if estado_inc in ["CERRADO", "EXTINGUIDO", "CONTROLADO"]:
                    estado = "Atendida"
                elif estado_inc == "ACTIVO" and prioridad == "Crítica":
                    estado = "Alerta Inmediata"
                else:
                    estado = "Pendiente"
            else:
                # Si la alerta no tiene incidente (ej. un aviso de ciudadano), usamos la lógica anterior
                estado = "Pendiente"
                if prioridad == "Crítica": estado = "Alerta Inmediata"
                elif prioridad == "Baja": estado = "Atendida"
            # 👆 FIN DE LA NUEVA LÓGICA 👆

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