"""Servicio para la gestión de alertas y notificaciones."""
from datetime import datetime, timezone
from app.config.database import db
from app.models.alertas import Alerta, AlertaDestinatario, TipoAlerta
from app.models.usuario import Usuario, Rol
from app.models.incidente import Incidente
from app.models.estacion import Estacion
from app.models.brigada import BrigadaMiembro
from app.utils.geo_utils import extract_coordinates, haversine_km
from sqlalchemy import text
from datetime import timedelta

class AlertasService:

    def _obtener_tipo_alerta(self, nombre_tipo: str) -> TipoAlerta:
        tipo = TipoAlerta.query.filter_by(nombre=nombre_tipo).first()
        if not tipo:
            tipo = TipoAlerta.query.first()
        return tipo

    def _crear_alerta_base(self, nombre_tipo: str, mensaje: str, id_incidente: int = None, personas_ids: list = None):
        try:
            tipo = self._obtener_tipo_alerta(nombre_tipo)
            alerta = Alerta(id_incidente=id_incidente, id_tipo_alerta=tipo.id_tipo_alerta, mensaje=mensaje)
            db.session.add(alerta)
            db.session.flush()

            if personas_ids:
                for id_persona in set(personas_ids):
                    if id_persona:
                        dest = AlertaDestinatario(id_alerta=alerta.id_alerta, id_persona=id_persona)
                        db.session.add(dest)

            db.session.commit()
            return alerta
        except Exception as e:
            db.session.rollback()
            print(f"❌ ERROR AL CREAR ALERTA: {e}")
            return None

    def generar_alerta_nuevo_incidente(self, incidente: Incidente):
        """RF-01: Alerta a operadores de estaciones cercanas y al administrador."""
        # 1. Obtener coordenadas del incidente
        coords_inc = extract_coordinates(incidente.ubicacion)
        ids_destinatarios = []

        # 2. Buscar operadores de estaciones cercanas (si hay coordenadas)
        if coords_inc:
            # Usamos SQL directo por si id_operador, latitud y longitud son columnas dinámicas (_extra)
            query = text("""
                SELECT id_operador, latitud, longitud, nombre 
                FROM estaciones 
                WHERE estado = 'ACTIVA' AND id_operador IS NOT NULL 
                AND latitud IS NOT NULL AND longitud IS NOT NULL
            """)
            estaciones_raw = db.session.execute(query).fetchall()

            for est in estaciones_raw:
                id_operador, lat, lng, nombre_estacion = est
                try:
                    dist = haversine_km(coords_inc["lat"], coords_inc["lng"], float(lat), float(lng))
                    if dist <= 15.0: # Radio de 15 km para notificar
                        ids_destinatarios.append(id_operador)
                        print(f"🔔 Notificando a operador de estación cercana: {nombre_estacion} ({dist:.2f} km)")
                except (ValueError, TypeError):
                    pass

        # 3. Notificar también a los administradores
        admins = Usuario.query.join(Rol).filter(Rol.nombre_rol == "ADMINISTRADOR").all()
        ids_destinatarios.extend([u.id_persona for u in admins])

        # 4. Armar la alerta
        tipo_alerta = "ALERTA ROJA - EVACUACIÓN" if incidente.gravedad in ["ALTA", "CATASTROFICA"] else "ALERTA AMARILLA - PREVENCIÓN"
        tipo = self._obtener_tipo_alerta(tipo_alerta)
        mensaje = tipo.plantilla_mensaje.replace("{zona}", str(incidente.ubicacion)).replace("{refugio}", "el punto más seguro")

        return self._crear_alerta_base(tipo_alerta, mensaje, incidente.id_incidente, ids_destinatarios)

    def notificar_asignacion_brigada(self, id_incidente: int, id_brigada: int):
        """RF-06: Notifica a todos los bomberos de la brigada la ubicación exacta."""
        incidente = Incidente.query.get(id_incidente)
        if not incidente: return None

        # Buscar a los miembros activos de la brigada
        miembros = BrigadaMiembro.query.filter_by(id_brigada=id_brigada, estado="ACTIVO").all()
        ids_destinatarios = [m.id_persona for m in miembros]

        tipo_alerta = "ALERTA ROJA - EVACUACIÓN" # Usamos roja para que sea llamativo en la campanita
        mensaje = f"🚒 DESPACHO: Has sido asignado al Incidente #{id_incidente}. Ubicación: {incidente.ubicacion}. Gravedad: {incidente.gravedad}."
        
        if ids_destinatarios:
            return self._crear_alerta_base(tipo_alerta, mensaje, id_incidente, ids_destinatarios)
        return None

    def notificar_rechazo_estacion(self, id_incidente: int, id_estacion_rechaza: int, motivo: str):
        """Notifica a las demás estaciones que una rechazó el incidente."""
        incidente = Incidente.query.get(id_incidente)
        if not incidente: return None

        # 1. Obtener el nombre de la estación que rechaza
        est_rechaza = db.session.get(Estacion, id_estacion_rechaza)
        nombre_rechaza = est_rechaza.nombre if est_rechaza else f"Estación #{id_estacion_rechaza}"

        # 2. Obtener operadores de las DEMÁS estaciones activas
        query = text("""
            SELECT id_operador FROM estaciones 
            WHERE estado = 'ACTIVA' AND id_operador IS NOT NULL AND id_estacion != :id_rechaza
        """)
        estaciones_otras = db.session.execute(query, {"id_rechaza": id_estacion_rechaza}).fetchall()
        ids_destinatarios = [row[0] for row in estaciones_otras]

        # 3. También notificar al admin para que esté al tanto
        admins = Usuario.query.join(Rol).filter(Rol.nombre_rol == "ADMINISTRADOR").all()
        ids_destinatarios.extend([u.id_persona for u in admins])

        tipo_alerta = "ALERTA ROJA - EVACUACIÓN" 
        mensaje = f"⚠️ APOYO REQUERIDO: La {nombre_rechaza} rechazó el Incidente #{id_incidente} por: '{motivo}'. Ubicación: {incidente.ubicacion}. Se solicita apoyo de otra estación."
        
        return self._crear_alerta_base(tipo_alerta, mensaje, id_incidente, ids_destinatarios)

    def notificar_registro_ciudadano(self, incidente: Incidente):
        # (Tu código anterior se mantiene igual)
        if not incidente.id_aviso: return None
        try:
            query = text(f"SELECT id_ciudadano FROM avisos_incendio WHERE id_aviso = {incidente.id_aviso}")
            resultado = db.session.execute(query).fetchone()
            if resultado and resultado[0]:
                mensaje = f"✅ REPORTE REGISTRADO: Tu aviso en {incidente.ubicacion} ha sido recibido. Código: #{incidente.id_incidente}."
                return self._crear_alerta_base("ALERTA AMARILLA - PREVENCIÓN", mensaje, incidente.id_incidente, [resultado[0]])
        except Exception as e:
            print(f"Error buscando ciudadano: {e}")
        return None

    def notificar_cambio_estado(self, incidente: Incidente):
        # 1. Notificar al Ciudadano (si el incidente proviene de un aviso)
        if incidente.id_aviso:
            try:
                query = text(f"SELECT id_ciudadano FROM avisos_incendio WHERE id_aviso = {incidente.id_aviso}")
                resultado = db.session.execute(query).fetchone()
                
                if resultado and resultado[0]:
                    id_ciudadano = resultado[0]
                    
                    if incidente.estado in ["CONTROLADO", "EXTINGUIDO", "CERRADO"]:
                        tipo_alerta = "ALERTA VERDE - CONTROLADO"
                        
                        # 👇 VALIDACIÓN ANTI-DUPLICADOS PARA EL CIUDADANO 👇
                        # Buscamos si ya le enviamos una ALERTA VERDE a este ciudadano por este incidente
                        alerta_previa = Alerta.query.join(AlertaDestinatario).filter(
                            Alerta.id_incidente == incidente.id_incidente,
                            Alerta.tipo.has(nombre="ALERTA VERDE - CONTROLADO"),
                            AlertaDestinatario.id_persona == id_ciudadano
                        ).first()

                        if not alerta_previa:
                            tipo = self._obtener_tipo_alerta(tipo_alerta)
                            mensaje_ciudadano = tipo.plantilla_mensaje.replace("{zona}", str(incidente.ubicacion))
                            self._crear_alerta_base(tipo_alerta, mensaje_ciudadano, incidente.id_incidente, [id_ciudadano])
                        # 👆 FIN DE LA VALIDACIÓN 👆

                    else:
                        # Si el incidente vuelve a estar ACTIVO (ej. se reabre), sí le avisamos
                        tipo_alerta = "ALERTA AMARILLA - PREVENCIÓN"
                        mensaje_ciudadano = f"El incidente en {incidente.ubicacion} ha cambiado su estado a: {incidente.estado}."
                        self._crear_alerta_base(tipo_alerta, mensaje_ciudadano, incidente.id_incidente, [id_ciudadano])
                        
            except Exception as e:
                 print(f"Error notificando a ciudadano: {e}")

        # 2. Notificar a Operadores y Administradores (CENTRAL)
        operadores_admins = Usuario.query.join(Rol).filter(Rol.nombre_rol.in_(["OPERADOR", "ADMINISTRADOR"])).all()
        ids_staff = [u.id_persona for u in operadores_admins]

        if ids_staff:
            # Validación para evitar duplicados EXTINGUIDO/CERRADO en el staff
            if incidente.estado == "CERRADO":
                alerta_extinguido_previa = Alerta.query.filter(
                    Alerta.id_incidente == incidente.id_incidente,
                    Alerta.mensaje.like("%EXTINGUIDO%")
                ).first()
                
                if alerta_extinguido_previa:
                    return True # Si ya se notificó que se extinguió, no notificamos el cierre
            
            if incidente.estado in ["CONTROLADO", "EXTINGUIDO", "CERRADO"]:
                tipo_staff = "ALERTA VERDE - CONTROLADO"
                emoji = "✅"
            else:
                tipo_staff = "ALERTA AMARILLA - PREVENCIÓN"
                emoji = "⚠️"
                
            mensaje_staff = f"{emoji} INCIDENTE {incidente.estado}: El Incidente #{incidente.id_incidente} en {incidente.ubicacion} ha finalizado o cambiado de estado."
            
            self._crear_alerta_base(tipo_staff, mensaje_staff, incidente.id_incidente, ids_staff)

        return True

    def notificar_asignacion_estacion(self, id_incidente: int, id_estacion: int):
        incidente = Incidente.query.get(id_incidente)
        if not incidente: return None

        # Buscar al operador de esa estación usando SQL directo (como en tu método original)
        query = text("SELECT id_operador FROM estaciones WHERE id_estacion = :id_est")
        res = db.session.execute(query, {"id_est": id_estacion}).fetchone()
        
        if res and res[0]:
            id_operador = res[0]
            tipo_alerta = "ALERTA ROJA - EVACUACIÓN"
            mensaje = f"🚒 ASIGNACIÓN DIRECTA: El administrador te ha asignado el Incidente #{id_incidente}. Ubicación: {incidente.ubicacion}. Por favor, asigna una brigada."
            return self._crear_alerta_base(tipo_alerta, mensaje, id_incidente, [id_operador])
        return None

    def notificar_aviso_ciudadano(self, aviso):
        # (Tu código anterior se mantiene igual)
        if not aviso or not aviso.id_ciudadano: return None
        mensaje = f"✅ REPORTE REGISTRADO: Tu aviso en {aviso.ubicacion} ha sido recibido. Código: #{aviso.id_aviso}."
        return self._crear_alerta_base("ALERTA AMARILLA - PREVENCIÓN", mensaje, None, [aviso.id_ciudadano])

    def notificar_aviso_operadores(self, aviso):
        # Notificamos a TODOS los operadores que hay un aviso pendiente para que lo vean en su bandeja
        destinatarios = Usuario.query.join(Rol).filter(Rol.nombre_rol.in_(["OPERADOR", "ADMINISTRADOR"])).all()
        mensaje = f"🔔 NUEVO AVISO: Reporte ciudadano en {aviso.ubicacion}. Urgencia: {aviso.nivel_urgencia}. (Aviso #{aviso.id_aviso})"
        return self._crear_alerta_base("ALERTA AMARILLA - PREVENCIÓN", mensaje, None, [u.id_persona for u in destinatarios])

    def notificar_aviso_verificado(self, aviso):
        # (Tu código anterior se mantiene igual)
        if not aviso or not aviso.id_ciudadano: return None
        mensaje = f"🔍 AVISO VERIFICADO: Tu reporte #{aviso.id_aviso} ha sido validado. Una brigada está siendo asignada."
        return self._crear_alerta_base("ALERTA AMARILLA - PREVENCIÓN", mensaje, None, [aviso.id_ciudadano])

    def notificar_aviso_descartado(self, aviso, motivo=None):
        # (Tu código anterior se mantiene igual)
        if not aviso or not aviso.id_ciudadano: return None
        motivo_texto = f" Motivo: {motivo}." if motivo else ""
        mensaje = f"❌ AVISO DESCARTADO: Tu reporte #{aviso.id_aviso} en {aviso.ubicacion} fue descartado.{motivo_texto}"
        return self._crear_alerta_base("ALERTA ROJA - EVACUACIÓN", mensaje, None, [aviso.id_ciudadano])

    def confirmar_recepcion(self, id_alerta: int, id_persona: int):
        dest = AlertaDestinatario.query.filter_by(id_alerta=id_alerta, id_persona=id_persona).first()
        if dest:
            dest.confirmada = True
            dest.estado_envio = "ENTREGADO"
            dest.fecha_confirmacion = datetime.now(timezone.utc)
            db.session.commit()
            return True
        return False