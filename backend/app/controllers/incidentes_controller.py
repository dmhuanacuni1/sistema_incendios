"""Controlador HTTP para incidentes y sus subrecursos (SRP / ISP / DIP)."""

from flask import g, request
from sqlalchemy import text

from app.config.database import db
from app.middleware.error_handler import ConflictError, ValidationError
from app.models.gestion_recursos import EstacionIncidente
from app.services import estaciones_service
from app.services.despacho_brigada_service import DespachoBrigadaService
from app.services.evaluacion_dano_service import EvaluacionDanoService
from app.services.firms_service import FirmsService
from app.services.incidente_service import IncidenteService
from app.services.informe_bombero_service import InformeBomberoService
from app.services.meteo_service import MeteoService
from app.services.referencias_service import (
    ReferenciaValidatorProtocol,
    SQLAlchemyReferenciaValidator,
)
from app.utils.validators import require_non_empty_str
from app.utils.errores import ErrorModulo
from app.views.incidentes_view import (
    es_informe_final,
    serialize_evaluacion_dano,
    serialize_incidente,
    serialize_incidente_brigada,
    serialize_informe_bombero,
)
from app.views.response_view import success_response

# IMPORTACIÓN DEL NUEVO SERVICIO
from app.services.alertas_service import AlertasService

class IncidentesController:
    """Orquesta las peticiones HTTP del recurso /api/incidentes."""

    def __init__(
        self,
        incidente_service: IncidenteService | None = None,
        despacho_service: DespachoBrigadaService | None = None,
        informe_service: InformeBomberoService | None = None,
        evaluacion_service: EvaluacionDanoService | None = None,
        referencias_service: ReferenciaValidatorProtocol | None = None,
        firms_service: FirmsService | None = None,
        meteo_service: MeteoService | None = None,
        alertas_service: AlertasService | None = None,  # <-- INYECCIÓN
    ) -> None:
        self._incidentes = incidente_service or IncidenteService()
        self._despacho = despacho_service or DespachoBrigadaService()
        self._informes = informe_service or InformeBomberoService()
        self._evaluaciones = evaluacion_service or EvaluacionDanoService()
        self._referencias = referencias_service or SQLAlchemyReferenciaValidator()
        self._firms = firms_service or FirmsService()
        self._meteo = meteo_service or MeteoService()
        self._alertas = alertas_service or AlertasService()  # <-- INSTANCIA

    def listar(self):
        estado = request.args.get("estado")
        gravedad = request.args.get("gravedad")
        q = request.args.get("q")
        id_zona_raw = request.args.get("id_zona")
        id_zona: int | None = None
        if id_zona_raw is not None:
            try:
                id_zona = int(id_zona_raw)
            except ValueError as exc:
                raise ValidationError("El parámetro 'id_zona' debe ser entero") from exc

        incidentes = self._incidentes.listar_incidentes(
            estado=estado, gravedad=gravedad, id_zona=id_zona, q=q
        )
        return success_response(
            data=[serialize_incidente(i) for i in incidentes],
            message="Listado de incidentes",
        )

    def obtener(self, id_incidente: int):
        incidente = self._incidentes.obtener_incidente(id_incidente)
        return success_response(
            data=serialize_incidente(incidente),
            message="Incidente encontrado",
        )

    def crear(self):
        payload = dict(request.get_json(silent=True) or {})
        usuario = getattr(g, "usuario", None)
        if usuario is not None and payload.get("id_operador") is None:
            payload["id_operador"] = usuario.id_persona
            
        incidente = self._incidentes.crear_incidente(payload)

        try:
            self._alertas.generar_alerta_nuevo_incidente(incidente)
            self._alertas.notificar_registro_ciudadano(incidente)
        except Exception as e:
            print(f"Error en alertas al crear incidente: {e}")
        
        return success_response(
            data=serialize_incidente(incidente),
            message="Incidente creado",
            status_code=201,
        )

    def cambiar_estado(self, id_incidente: int):
        payload = request.get_json(silent=True) or {}
        nuevo_estado = require_non_empty_str(payload, "estado")
        incidente = self._incidentes.cambiar_estado(id_incidente, nuevo_estado)
        
        try:
            self._alertas.notificar_cambio_estado(incidente)
        except Exception as e:
            print(f"Error en alertas al cambiar estado: {e}")
        
        return success_response(
            data=serialize_incidente(incidente),
            message="Estado del incidente actualizado",
        )

    def rechazar_incidente(self, id_incidente: int):
        from sqlalchemy import text
        from app.config.database import db
        
        payload = request.get_json(silent=True) or {}
        motivo = payload.get("motivo", "No hay brigadas disponibles en la estación")
        usuario = getattr(g, "usuario", None)
        
        # Buscar a qué estación pertenece este operador
        query = text("SELECT id_estacion FROM estaciones WHERE id_operador = :id_op")
        res = db.session.execute(query, {"id_op": usuario.id_persona}).fetchone()
        
        if res and res[0]:
            id_estacion = res[0]
            self._alertas.notificar_rechazo_estacion(id_incidente, id_estacion, motivo)
            
        return success_response(message="Incidente rechazado. Se ha notificado a la central.")

    def asignar_estacion(self, id_incidente: int):
        payload = request.get_json(silent=True) or {}
        id_estacion = require_non_empty_str(payload, "id_estacion")
        
        self._alertas.notificar_asignacion_estacion(id_incidente, int(id_estacion))
        
        return success_response(message="Estación asignada al incidente y notificada correctamente.")
    

    def actualizar(self, id_incidente: int):
        payload = request.get_json(silent=True) or {}
        incidente = self._incidentes.actualizar_incidente(id_incidente, payload)
        return success_response(
            data=serialize_incidente(incidente),
            message="Incidente actualizado",
        )

    # --- Asignación directa de estación / aceptación-rechazo del operador ---

    @staticmethod
    def _conflicto_desde_error(exc: ErrorModulo) -> Exception:
        if exc.codigo == 404:
            return ValidationError(exc.mensaje)
        return ConflictError(exc.mensaje)

    def asignar_estacion(self, id_incidente: int):
        """El administrador designa la estación que debe atender el incidente.

        La asignación se persiste en `estacion_incidentes` y se notifica al
        operador de la estación. No exige dotación completa: el operador decide
        si acepta o rechaza indicando los recursos faltantes.
        """
        payload = request.get_json(silent=True) or {}
        try:
            id_estacion = int(payload.get("id_estacion"))
        except (TypeError, ValueError):
            raise ValidationError("Selecciona una estación válida para asignar")

        try:
            resultado = estaciones_service.registrar_atencion(
                id_estacion,
                {
                    "id_incidente": id_incidente,
                    "rol": payload.get("rol"),
                    "observaciones": payload.get("observaciones"),
                },
                getattr(g, "usuario", None),
                permitir_faltantes=True,
            )
        except ErrorModulo as exc:
            raise self._conflicto_desde_error(exc)

        try:
            self._alertas.notificar_asignacion_estacion(id_incidente, id_estacion)
        except Exception as e:
            print(f"Error en alertas al asignar estación: {e}")

        incidente = self._incidentes.obtener_incidente(id_incidente)
        return success_response(
            data={
                "incidente": serialize_incidente(incidente),
                "id_estacion": id_estacion,
                "disponibilidad": resultado.get("disponibilidad"),
            },
            message="Estación asignada al incidente y operador notificado",
            status_code=201,
        )

    def rechazar_incidente(self, id_incidente: int):
        """El operador rechaza la atención por recursos insuficientes.

        Se elimina el vínculo estación-incidente para que la central pueda
        reasignar el incidente y se notifica el motivo a las demás estaciones y
        a los administradores.
        """
        payload = request.get_json(silent=True) or {}
        motivo = (
            str(payload.get("motivo") or "").strip()
            or "La estación no cuenta con brigadas o móviles suficientes"
        )
        usuario = getattr(g, "usuario", None)

        id_estacion = None
        if payload.get("id_estacion") is not None:
            try:
                id_estacion = int(payload.get("id_estacion"))
            except (TypeError, ValueError):
                raise ValidationError("La estación indicada no es válida")
        elif usuario is not None and getattr(usuario, "id_persona", None) is not None:
            fila = db.session.execute(
                text(
                    "SELECT id_estacion FROM estaciones "
                    "WHERE id_operador = :id_op AND estado = 'ACTIVA' "
                    "ORDER BY id_estacion LIMIT 1"
                ),
                {"id_op": usuario.id_persona},
            ).fetchone()
            if fila:
                id_estacion = fila[0]

        if id_estacion is None:
            raise ValidationError(
                "No se pudo determinar la estación del operador para rechazar el incidente"
            )

        incidente = self._incidentes.obtener_incidente(id_incidente)
        if incidente.estado == "CERRADO":
            raise ConflictError("No se puede rechazar un incidente CERRADO")

        db.session.query(EstacionIncidente).filter_by(
            id_estacion=id_estacion, id_incidente=id_incidente
        ).delete()
        db.session.commit()

        try:
            self._alertas.notificar_rechazo_estacion(
                id_incidente, id_estacion, motivo
            )
        except Exception as e:
            print(f"Error en alertas al rechazar incidente: {e}")

        return success_response(
            data={"id_estacion": id_estacion, "motivo": motivo},
            message="Incidente rechazado. Se notificó a la central y a las demás estaciones.",
        )

    def cerrar(self, id_incidente: int):
        incidente = self._incidentes.cambiar_estado(id_incidente, "CERRADO")
        
        # INTEGRACIÓN: Al cerrar, también notificamos
        self._alertas.notificar_cambio_estado(incidente)
        
        return success_response(
            data=serialize_incidente(incidente),
            message="Incidente cerrado correctamente",
        )

    def referencias(self):
        return success_response(
            data=self._referencias.listar_catalogos(),
            message="Catálogos de referencia para incidentes",
        )

    def resumen_operativo(self):
        return success_response(
            data=self._incidentes.obtener_resumen_operativo(),
            message="Resumen operativo del módulo de incidentes",
        )

    def satelite_firms(self):
        sensor = request.args.get("sensor")
        bbox_raw = request.args.get("bbox")
        days_raw = request.args.get("days", "1")
        try:
            days = int(days_raw)
        except ValueError as exc:
            raise ValidationError("El parámetro 'days' debe ser entero") from exc

        simulado = request.args.get("simulado", "").strip().lower() in ("1", "true", "si")
        force_refresh = request.args.get("refresh", "").strip().lower() in ("1", "true", "si")

        resultado = self._firms.consultar_focos(
            sensor=sensor,
            days=days,
            bbox_raw=bbox_raw,
            simulado=simulado,
            force_refresh=force_refresh,
        )
        return success_response(
            data=resultado,
            message="Anomalías térmicas satelitales NASA FIRMS",
        )

    def meteo_punto(self):
        lat = request.args.get("lat")
        lng = request.args.get("lng")
        if lat is None or lng is None:
            raise ValidationError("Los parámetros 'lat' y 'lng' son obligatorios")
        resultado = self._meteo.consultar_punto(lat, lng)
        return success_response(
            data=resultado,
            message="Condiciones meteorológicas en vivo Open-Meteo",
        )

    def expediente(self, id_incidente: int):
        return success_response(
            data=self._incidentes.obtener_expediente(id_incidente),
            message="Expediente completo del incidente",
        )

    # --- Subrecurso: Brigadas asignadas ---

    def listar_brigadas(self, id_incidente: int):
        asignaciones = self._despacho.listar_por_incidente(id_incidente)
        return success_response(
            data=[serialize_incidente_brigada(a) for a in asignaciones],
            message="Brigadas asignadas al incidente",
        )

    def despacho_sugerido(self, id_incidente: int):
        sugerencia = self._despacho.sugerir_despacho(
            id_incidente, getattr(g, "usuario", None)
        )
        return success_response(
            data=sugerencia,
            message="Sugerencia de despacho por cercanía y disponibilidad",
        )

    def asignar_brigada(self, id_incidente: int):
        payload = request.get_json(silent=True) or {}
        asignacion = self._despacho.asignar_brigada(
            id_incidente, payload, getattr(g, "usuario", None)
        )
        
        try:
            self._alertas.notificar_asignacion_brigada(
                id_incidente=id_incidente, 
                id_brigada=asignacion.id_brigada
            )
        except Exception as e:
            print(f"Error en alertas al asignar brigada: {e}")
        
        return success_response(
            data=serialize_incidente_brigada(asignacion),
            message="Brigada asignada al incidente",
            status_code=201,
        )

    def cambiar_estado_brigada(self, id_incidente: int, id_brigada: int):
        payload = request.get_json(silent=True) or {}
        nuevo_estado = require_non_empty_str(payload, "estado_asignacion")
        asignacion = self._despacho.cambiar_estado_asignacion(
            id_incidente, id_brigada, nuevo_estado
        )
        return success_response(
            data=serialize_incidente_brigada(asignacion),
            message="Estado de asignación actualizado",
        )

    # --- Subrecurso: Informes de bombero ---

    def listar_informes(self, id_incidente: int):
        informes = self._informes.listar_por_incidente(id_incidente)
        return success_response(
            data=[serialize_informe_bombero(inf) for inf in informes],
            message="Informes de bombero del incidente",
        )

    def crear_informe(self, id_incidente: int):
        payload = dict(request.get_json(silent=True) or {})
        usuario = getattr(g, "usuario", None)
        if usuario is not None:
            rol_nombre = getattr(getattr(usuario, "rol", None), "nombre_rol", None)
            if rol_nombre == "BOMBERO":
                payload["id_bombero"] = usuario.id_persona
                payload["es_final"] = False
                payload.pop("evaluacion_danos", None)
            else:
                payload["es_final"] = True
                if payload.get("id_bombero") is None:
                    payload["id_bombero"] = usuario.id_persona
        informe = self._informes.crear_informe(id_incidente, payload)
        return success_response(
            data=serialize_informe_bombero(informe),
            message="Informe final registrado"
            if es_informe_final(informe)
            else "Informe de bombero registrado",
            status_code=201,
        )

    def actualizar_informe(self, id_incidente: int, id_informe: int):
        payload = dict(request.get_json(silent=True) or {})
        informe = self._informes.actualizar_informe(id_incidente, id_informe, payload)
        return success_response(
            data=serialize_informe_bombero(informe),
            message="Informe final actualizado",
        )

    # --- Subrecurso: Evaluación de daños ---

    def obtener_evaluacion(self, id_incidente: int):
        evaluacion = self._evaluaciones.obtener_por_incidente(id_incidente)
        return success_response(
            data=serialize_evaluacion_dano(evaluacion),
            message="Evaluación de daños encontrada",
        )

    def crear_evaluacion(self, id_incidente: int):
        payload = request.get_json(silent=True) or {}
        evaluacion = self._evaluaciones.crear_evaluacion(id_incidente, payload)
        return success_response(
            data=serialize_evaluacion_dano(evaluacion),
            message="Evaluación de daños registrada",
            status_code=201,
        )

    def actualizar_evaluacion(self, id_incidente: int):
        payload = request.get_json(silent=True) or {}
        evaluacion = self._evaluaciones.actualizar_evaluacion(id_incidente, payload)
        return success_response(
            data=serialize_evaluacion_dano(evaluacion),
            message="Evaluación de daños actualizada",
        )


    