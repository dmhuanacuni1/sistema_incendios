"""Flujo de alertas con brigadas, incidentes y zonas de riesgo (migración 009)."""

from datetime import datetime, timezone

from sqlalchemy.exc import SQLAlchemyError

from app.config.database import db
from app.models.alertas import Alerta
from app.models.brigada import Brigada
from app.models.gestion_recursos import AlertaBrigada, AlertaZona
from app.models.incidente import Incidente
from app.models.zona_riesgo import ZonaRiesgo
from app.services.estaciones_service import ErrorModulo
from app.utils import esquema_compat


def _id(datos, campo, etiqueta, obligatorio=False):
    valor = datos.get(campo)
    if valor in (None, ""):
        if obligatorio:
            raise ErrorModulo(f"{etiqueta}: es obligatoria", campo)
        return None
    try:
        return int(valor)
    except (TypeError, ValueError):
        raise ErrorModulo(f"{etiqueta}: no es válida", campo)


def vincular(id_alerta, datos):
    """Asocia la alerta a incidente, brigadas y zonas de riesgo ya existentes."""
    esquema_compat.exigir_tabla("alerta_brigadas", "Flujo de alertas")
    esquema_compat.exigir_tabla("alerta_zonas", "Flujo de alertas")
    alerta = db.session.get(Alerta, id_alerta)
    if alerta is None:
        raise ErrorModulo("Alerta no encontrada", codigo=404)
    if not isinstance(datos, dict):
        raise ErrorModulo("Los datos del flujo no son válidos")

    id_incidente = _id(datos, "id_incidente", "Incidente")
    if id_incidente is not None:
        if db.session.get(Incidente, id_incidente) is None:
            raise ErrorModulo("Incidente: no existe", "id_incidente")
        alerta.id_incidente = id_incidente

    for campo, modelo, etiqueta in (
        ("id_brigada", Brigada, "Brigada"),
        ("id_zona", ZonaRiesgo, "Zona de riesgo"),
    ):
        valor = datos.get(campo)
        if valor in (None, ""):
            continue
        ids = valor if isinstance(valor, list) else [valor]
        for id_relacionado in ids:
            id_relacionado = _id({campo: id_relacionado}, campo, etiqueta, obligatorio=True)
            if db.session.get(modelo, id_relacionado) is None:
                raise ErrorModulo(f"{etiqueta}: no existe", campo)
        for id_relacionado in ids:
            relacion = (
                AlertaBrigada(
                    id_alerta=id_alerta,
                    id_brigada=int(id_relacionado),
                    fecha_vinculacion=datetime.now(timezone.utc),
                )
                if campo == "id_brigada"
                else AlertaZona(
                    id_alerta=id_alerta,
                    id_zona=int(id_relacionado),
                    fecha_vinculacion=datetime.now(timezone.utc),
                )
            )
            db.session.merge(relacion)

    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo actualizar el flujo de la alerta", codigo=500)
    return consultar(id_alerta)


def consultar(id_alerta):
    esquema_compat.exigir_tabla("alerta_brigadas", "Flujo de alertas")
    esquema_compat.exigir_tabla("alerta_zonas", "Flujo de alertas")
    alerta = db.session.get(Alerta, id_alerta)
    if alerta is None:
        raise ErrorModulo("Alerta no encontrada", codigo=404)
    brigadas = (
        db.session.query(AlertaBrigada, Brigada)
        .join(Brigada, Brigada.id_brigada == AlertaBrigada.id_brigada)
        .filter(AlertaBrigada.id_alerta == id_alerta)
        .all()
    )
    zonas = (
        db.session.query(AlertaZona, ZonaRiesgo)
        .join(ZonaRiesgo, ZonaRiesgo.id_zona == AlertaZona.id_zona)
        .filter(AlertaZona.id_alerta == id_alerta)
        .all()
    )
    return {
        "id_alerta": id_alerta,
        "id_incidente": alerta.id_incidente,
        "mensaje": alerta.mensaje,
        "brigadas": [
            {
                "id_brigada": brigada.id_brigada,
                "nombre": brigada.nombre,
                "estado": brigada.estado,
            }
            for _, brigada in brigadas
        ],
        "zonas": [
            {
                "id_zona": zona.id_zona,
                "nombre": zona.nombre,
                "nivel_riesgo": zona.nivel_riesgo,
            }
            for _, zona in zonas
        ],
    }
