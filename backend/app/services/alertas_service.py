"""Servicio para la gestión de alertas y notificaciones."""
from datetime import datetime, timezone

from sqlalchemy import text
from app.models.referencias import BrigadaRef 
from app.config.database import db
from app.models.alertas import Alerta, AlertaDestinatario, TipoAlerta
from app.models.brigada import BrigadaMiembro
from app.models.estacion import Estacion
from app.models.incidente import Incidente
from app.models.usuario import Rol, Usuario
from app.models.zona_riesgo import ZonaRiesgo
from app.utils.geo_utils import (
    extract_coordinates,
    haversine_km,
    strip_coordinates_label,
)


class AlertasService:

    def _ubicacion_incidente(self, incidente: Incidente) -> str:
        """Ubicación legible priorizando la dirección de texto."""
        bruto = (getattr(incidente, "ubicacion", None) or "").strip()
        base = strip_coordinates_label(bruto).strip()
        
        # Si la limpieza devuelve solo las coordenadas o texto vacío, forzamos vacío
        if base.lower().startswith("coord:") or "no registrada" in base.lower():
            base = ""

        # Si no hay texto, buscamos el nombre de la zona de riesgo
        zona = None
        if getattr(incidente, "id_zona", None):
            zona = db.session.get(ZonaRiesgo, incidente.id_zona)
            
        if not base and zona is not None and getattr(zona, "nombre", None):
            base = f"Sector {zona.nombre}"

        # Extraemos las coordenadas
        coords = extract_coordinates(bruto)
        if coords is None and zona is not None:
            # (Opcional) Si la zona tiene centro, lo usamos de respaldo
            try:
                lat, lng = zona._centro()
                if lat is not None and lng is not None:
                    coords = {"lat": lat, "lng": lng}
            except AttributeError:
                pass

        if coords is not None:
            ref = f"Coord: {coords['lat']:.4f}, {coords['lng']:.4f}"
            # Evitamos duplicar si la referencia ya está en el texto
            if base and ref not in base:
                return f"{base} ({ref})"
            return base or ref
            
        return base or "Ubicación no registrada"

    def _obtener_tipo_alerta(self, nombre_tipo: str) -> TipoAlerta:
        tipo = TipoAlerta.query.filter_by(nombre=nombre_tipo).first()
        if not tipo:
            print(f"⚠️ No se encontró el tipo '{nombre_tipo}', usando el primero disponible.")
            tipo = TipoAlerta.query.first()
            if not tipo:
                raise ValueError("La tabla tipos_alerta está vacía.")
        return tipo

    def _crear_alerta_base(
        self,
        nombre_tipo: str,
        mensaje: str,
        id_incidente: int = None,
        personas_ids: list = None,
    ):
        try:
            tipo = self._obtener_tipo_alerta(nombre_tipo)

            alerta = Alerta(
                id_incidente=id_incidente,
                id_tipo_alerta=tipo.id_tipo_alerta,
                mensaje=mensaje,
            )
            db.session.add(alerta)
            db.session.flush()

            if personas_ids:
                for id_persona in set(personas_ids):
                    if id_persona:
                        dest = AlertaDestinatario(
                            id_alerta=alerta.id_alerta, id_persona=id_persona
                        )
                        db.session.add(dest)

            db.session.commit()
            #
            #try:
            #    from app.services.flujo_alertas_service import vincular_automatico

            #    vincular_automatico(alerta)
            #except Exception as error:
            #    db.session.rollback()
            #    print(f"⚠️ No se pudo vincular el flujo de la alerta: {error}")

            print(f"✅ ALERTA CREADA: ID {alerta.id_alerta} - {nombre_tipo}")
            #return alerta
        except Exception as e:
            db.session.rollback()
            print(f"❌ ERROR AL CREAR ALERTA: {e}")
            return None

    def generar_alerta_nuevo_incidente(self, incidente: Incidente):
        """RF-01: alerta a operadores de estaciones cercanas y al administrador."""
        coords_inc = extract_coordinates(incidente.ubicacion)
        ids_destinatarios = []

        if coords_inc:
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
                    dist = haversine_km(
                        coords_inc["lat"], coords_inc["lng"], float(lat), float(lng)
                    )
                    if dist <= 15.0:
                        ids_destinatarios.append(id_operador)
                        print(
                            f"🔔 Notificando a operador de estación cercana: "
                            f"{nombre_estacion} ({dist:.2f} km)"
                        )
                except (ValueError, TypeError):
                    pass
        else:
            # Sin coordenadas no se puede calcular cercanía: avisar a operadores y bomberos.
            destinatarios = Usuario.query.join(Rol).filter(
                Rol.nombre_rol.in_(["OPERADOR", "BOMBERO"])
            ).all()
            ids_destinatarios.extend([u.id_persona for u in destinatarios])

        admins = Usuario.query.join(Rol).filter(
            Rol.nombre_rol == "ADMINISTRADOR"
        ).all()
        ids_destinatarios.extend([u.id_persona for u in admins])

        es_zona_critica = False
        if incidente.id_zona:
            zona = db.session.get(ZonaRiesgo, incidente.id_zona)
            if zona and zona.nivel_riesgo in ["ALTO", "EXTREMO"]:
                es_zona_critica = True

        if incidente.gravedad in ["ALTA", "CATASTROFICA"] or es_zona_critica:
            tipo_alerta = "ALERTA ROJA - EVACUACIÓN"
        else:
            tipo_alerta = "ALERTA AMARILLA - PREVENCIÓN"

        tipo = self._obtener_tipo_alerta(tipo_alerta)
        mensaje = tipo.plantilla_mensaje.replace(
            "{zona}", self._ubicacion_incidente(incidente)
        ).replace("{refugio}", "el punto más seguro")

        return self._crear_alerta_base(
            tipo_alerta, mensaje, incidente.id_incidente, ids_destinatarios
        )

    def notificar_asignacion_brigada(self, id_incidente: int, id_brigada: int):
        """RF-06: Notifica a los bomberos activos de la brigada la ubicación exacta."""
        incidente = Incidente.query.get(id_incidente)
        if not incidente:
            return None

        miembros = BrigadaMiembro.query.filter_by(id_brigada=id_brigada, estado="ACTIVO").all()
        ids_destinatarios = [m.id_persona for m in miembros]

        # Buscamos el nombre de la brigada para el mensaje general
        brigada = db.session.get(BrigadaRef, id_brigada)
        nombre_b = brigada.nombre if brigada else f"Brigada #{id_brigada}"

        tipo_alerta = "ALERTA ROJA - EVACUACIÓN"
        # CAMBIO: Mensaje general (sirve para el bombero y para el admin en auditoría)
        mensaje = (
            f"🚒 DESPACHO: La {nombre_b} ha sido asignada al Incidente #{id_incidente}. "
            f"Ubicación: {self._ubicacion_incidente(incidente)}. "
            f"Gravedad: {incidente.gravedad}."
        )

        # Enviamos a los miembros de la brigada Y a los administradores (para que se enteren)
        admins = Usuario.query.join(Rol).filter(Rol.nombre_rol == "ADMINISTRADOR").all()
        ids_destinatarios.extend([u.id_persona for u in admins])

        if ids_destinatarios:
            return self._crear_alerta_base(tipo_alerta, mensaje, id_incidente, ids_destinatarios)
        return None

    def notificar_rechazo_estacion(
        self, id_incidente: int, id_estacion_rechaza: int, motivo: str
    ):
        """Notifica a las demás estaciones que una rechazó el incidente."""
        incidente = Incidente.query.get(id_incidente)
        if not incidente:
            return None

        est_rechaza = db.session.get(Estacion, id_estacion_rechaza)
        nombre_rechaza = (
            est_rechaza.nombre
            if est_rechaza
            else f"Estación #{id_estacion_rechaza}"
        )

        query = text("""
            SELECT id_operador FROM estaciones
            WHERE estado = 'ACTIVA' AND id_operador IS NOT NULL
            AND id_estacion != :id_rechaza
        """)
        estaciones_otras = db.session.execute(
            query, {"id_rechaza": id_estacion_rechaza}
        ).fetchall()
        ids_destinatarios = [row[0] for row in estaciones_otras]

        admins = Usuario.query.join(Rol).filter(
            Rol.nombre_rol == "ADMINISTRADOR"
        ).all()
        ids_destinatarios.extend([u.id_persona for u in admins])

        mensaje = (
            f"⚠️ APOYO REQUERIDO: La {nombre_rechaza} rechazó el Incidente "
            f"#{id_incidente} por: '{motivo}'. Ubicación: "
            f"{self._ubicacion_incidente(incidente)}. "
            "Se solicita apoyo de otra estación."
        )

        return self._crear_alerta_base(
            "ALERTA ROJA - EVACUACIÓN", mensaje, id_incidente, ids_destinatarios
        )

    def notificar_asignacion_estacion(self, id_incidente: int, id_estacion: int):
        """Avisa al operador de la estación designada que debe atender el incidente."""
        incidente = Incidente.query.get(id_incidente)
        if not incidente:
            return None

        fila = db.session.execute(
            text(
                "SELECT id_operador FROM estaciones "
                "WHERE id_estacion = :id_est AND estado = 'ACTIVA'"
            ),
            {"id_est": id_estacion},
        ).fetchone()
        if not fila or not fila[0]:
            return None

        estacion = db.session.get(Estacion, id_estacion)
        nombre_estacion = (
            estacion.nombre if estacion else f"Estación #{id_estacion}"
        )
        mensaje = (
            f"🚒 ASIGNACIÓN DIRECTA: La central designó la {nombre_estacion} "
            f"para el Incidente #{id_incidente}. Ubicación: "
            f"{self._ubicacion_incidente(incidente)}. "
            "Confirma la atención o rechaza indicando los recursos faltantes."
        )
        return self._crear_alerta_base(
            "ALERTA ROJA - EVACUACIÓN", mensaje, id_incidente, [fila[0]]
        )

    def notificar_registro_ciudadano(self, incidente: Incidente):
        """RF-07: Notifica al ciudadano específico que su reporte fue registrado."""
        if not incidente.id_aviso:
            return None

        try:
            query = text(
                "SELECT id_ciudadano FROM avisos_incendio WHERE id_aviso = :id_aviso"
            )
            resultado = db.session.execute(
                query, {"id_aviso": incidente.id_aviso}
            ).fetchone()

            if resultado and resultado[0]:
                mensaje = (
                    f"✅ REPORTE REGISTRADO: Tu aviso en "
                    f"{self._ubicacion_incidente(incidente)} "
                    f"ha sido recibido. Código: #{incidente.id_incidente}."
                )
                return self._crear_alerta_base(
                    "ALERTA AMARILLA - PREVENCIÓN",
                    mensaje,
                    incidente.id_incidente,
                    [resultado[0]],
                )
        except Exception as e:
            print(f"Error buscando ciudadano: {e}")

        return None

    def notificar_aviso_descartado(self, aviso, motivo=None):
        """Notifica al ciudadano cuando un operador descarta su aviso."""
        if not aviso or not aviso.id_ciudadano:
            return None

        motivo_texto = f" Motivo: {motivo}." if motivo else ""
        mensaje = (
            f"❌ AVISO DESCARTADO: Tu reporte #{aviso.id_aviso} en "
            f"{aviso.ubicacion} fue evaluado y descartado.{motivo_texto}"
        )

        return self._crear_alerta_base(
            "ALERTA ROJA - EVACUACIÓN", mensaje, None, [aviso.id_ciudadano]
        )

    def notificar_cambio_estado(self, incidente: Incidente):
        """RF-08: Notifica al ciudadano y al admin sobre el cambio de estado."""
        if not incidente.id_aviso:
            return None

        try:
            # VALIDACIÓN ANTI-DUPLICADOS: Evita crear otra alerta si ya se creó una en los últimos 5 min
            if incidente.estado in ["CONTROLADO", "EXTINGUIDO", "CERRADO"]:
                from datetime import timedelta
                hace_5_min = datetime.now(timezone.utc) - timedelta(minutes=5)
                alerta_existente = Alerta.query.filter(
                    Alerta.id_incidente == incidente.id_incidente,
                    Alerta.fecha_hora >= hace_5_min,
                    Alerta.tipo.has(nombre="ALERTA VERDE - CONTROLADO") # Verifica el tipo
                ).first()
                
                if alerta_existente:
                    print("⚠️ Omitiendo alerta verde duplicada.")
                    return None

            query = text("SELECT id_ciudadano FROM avisos_incendio WHERE id_aviso = :id_aviso")
            resultado = db.session.execute(query, {"id_aviso": incidente.id_aviso}).fetchone()

            if resultado and resultado[0]:
                ids_destinatarios = [resultado[0]]
                
                # Agregamos a los administradores para que también les llegue (y al Admin le saldrá la alerta)
                admins = Usuario.query.join(Rol).filter(Rol.nombre_rol == "ADMINISTRADOR").all()
                ids_destinatarios.extend([u.id_persona for u in admins])

                if incidente.estado in ["CONTROLADO", "EXTINGUIDO", "CERRADO"]:
                    tipo_alerta = "ALERTA VERDE - CONTROLADO"
                    tipo = self._obtener_tipo_alerta(tipo_alerta)
                    mensaje = tipo.plantilla_mensaje.replace("{zona}", self._ubicacion_incidente(incidente))
                else:
                    tipo_alerta = "ALERTA AMARILLA - PREVENCIÓN"
                    mensaje = f"El incidente en {self._ubicacion_incidente(incidente)} ha cambiado su estado a: {incidente.estado}."

                return self._crear_alerta_base(tipo_alerta, mensaje, incidente.id_incidente, ids_destinatarios)
        except Exception as e:
            print(f"Error notificando cambio de estado: {e}")

        return None

    def notificar_aviso_ciudadano(self, aviso):
        """RF-07: Notifica al ciudadano que su aviso fue registrado."""
        if not aviso or not aviso.id_ciudadano:
            return None

        mensaje = (
            f"✅ REPORTE REGISTRADO: Tu aviso en {aviso.ubicacion} ha sido "
            f"recibido. Código de seguimiento: #{aviso.id_aviso}."
        )

        return self._crear_alerta_base(
            "ALERTA AMARILLA - PREVENCIÓN", mensaje, None, [aviso.id_ciudadano]
        )

    def notificar_aviso_operadores(self, aviso):
        """Notifica a Operadores y Admins que hay un nuevo aviso en Triage."""
        destinatarios = Usuario.query.join(Rol).filter(
            Rol.nombre_rol.in_(["OPERADOR", "ADMINISTRADOR"])
        ).all()

        mensaje = (
            f"🔔 NUEVO AVISO: Reporte ciudadano en {aviso.ubicacion}. "
            f"Urgencia: {aviso.nivel_urgencia}. (Aviso #{aviso.id_aviso})"
        )

        return self._crear_alerta_base(
            "ALERTA AMARILLA - PREVENCIÓN",
            mensaje,
            None,
            [u.id_persona for u in destinatarios],
        )

    def notificar_aviso_verificado(self, aviso):
        """Notifica al ciudadano cuando un operador verifica su aviso."""
        if not aviso or not aviso.id_ciudadano:
            return None

        mensaje = (
            f"🔍 AVISO VERIFICADO: Tu reporte #{aviso.id_aviso} ha sido "
            "validado por la central. Una brigada está siendo asignada."
        )

        return self._crear_alerta_base(
            "ALERTA AMARILLA - PREVENCIÓN", mensaje, None, [aviso.id_ciudadano]
        )

    def confirmar_recepcion(self, id_alerta: int, id_persona: int):
        """CU-09: El bombero/ciudadano confirma que recibió la alerta."""
        dest = AlertaDestinatario.query.filter_by(
            id_alerta=id_alerta, id_persona=id_persona
        ).first()
        if dest:
            dest.confirmada = True
            dest.estado_envio = "ENTREGADO"
            dest.fecha_confirmacion = datetime.now(timezone.utc)
            db.session.commit()
            return True
        return False
