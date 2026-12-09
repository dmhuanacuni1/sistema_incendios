"""Estadísticas operativas de la Iteración 7.

Consultas de solo lectura sobre las estructuras existentes.
"""

from datetime import datetime, timezone

from sqlalchemy import func

from app.config.database import db
from app.models.estacion import Estacion, Unidad, Recurso
from app.models.brigada import Brigada
from app.models.gestion_recursos import EstacionIncidente
from app.models.incidente import Incidente
from app.models.incidente_brigada import IncidenteBrigada


def contar_por_estado(modelo, identificador):
    """Agrupa los registros existentes según su estado."""

    filas = (
        db.session.query(
            modelo.estado,
            func.count(identificador)
        )
        .group_by(modelo.estado)
        .all()
    )

    return {
        estado or "SIN_ESTADO": int(cantidad)
        for estado, cantidad in filas
    }


def obtener_estadisticas_operativas():
    """Consulta el estado actual de la capacidad operativa."""

    estaciones = contar_por_estado(
        Estacion,
        Estacion.id_estacion
    )

    brigadas = contar_por_estado(
        Brigada,
        Brigada.id_brigada
    )

    unidades = contar_por_estado(
        Unidad,
        Unidad.id_unidad
    )

    recursos = contar_por_estado(
        Recurso,
        Recurso.id_recurso
    )

    filas_recursos = (
        db.session.query(
            Recurso.tipo_recurso,
            Recurso.estado,
            func.count(Recurso.id_recurso),
            func.coalesce(func.sum(Recurso.cantidad), 0)
        )
        .group_by(
            Recurso.tipo_recurso,
            Recurso.estado
        )
        .order_by(
            Recurso.tipo_recurso,
            Recurso.estado
        )
        .all()
    )

    detalle_recursos = [
        {
            "tipo_recurso": tipo,
            "estado": estado,
            "total_registros": int(registros),
            "cantidad": int(cantidad)
        }
        for tipo, estado, registros, cantidad
        in filas_recursos
    ]

    return {
        "fecha_consulta": datetime.now(
            timezone.utc
        ).isoformat(),

        "estaciones": {
            "total": sum(estaciones.values()),
            "activas": estaciones.get("ACTIVA", 0),
            "no_activas": sum(
                cantidad
                for estado, cantidad in estaciones.items()
                if estado != "ACTIVA"
            ),
            "por_estado": estaciones
        },

        "brigadas": {
            "total": sum(brigadas.values()),
            "por_estado": brigadas
        },

        "unidades": {
            "total": sum(unidades.values()),
            "por_estado": unidades
        },

        "recursos": {
            "total_registros": sum(recursos.values()),
            "por_estado": recursos,
            "detalle": detalle_recursos
        }
    }
def obtener_estadisticas_por_estacion():
    """Consulta la capacidad operativa actual por estación."""

    estaciones = (
        db.session.query(
            Estacion.id_estacion,
            Estacion.nombre,
            Estacion.estado
        )
        .order_by(Estacion.nombre)
        .all()
    )

    resultado = []

    for estacion in estaciones:

        brigadas = (
            db.session.query(
                Brigada.estado,
                func.count(Brigada.id_brigada)
            )
            .filter(
                Brigada.id_estacion == estacion.id_estacion
            )
            .group_by(Brigada.estado)
            .all()
        )

        unidades = (
            db.session.query(
                Unidad.estado,
                func.count(Unidad.id_unidad)
            )
            .filter(
                Unidad.id_estacion == estacion.id_estacion
            )
            .group_by(Unidad.estado)
            .all()
        )

        recursos = (
            db.session.query(
                Recurso.tipo_recurso,
                Recurso.estado,
                func.count(Recurso.id_recurso),
                func.coalesce(func.sum(Recurso.cantidad), 0)
            )
            .filter(
                Recurso.id_estacion == estacion.id_estacion
            )
            .group_by(
                Recurso.tipo_recurso,
                Recurso.estado
            )
            .order_by(
                Recurso.tipo_recurso,
                Recurso.estado
            )
            .all()
        )

        resultado.append({
            "id_estacion": estacion.id_estacion,
            "nombre": estacion.nombre,
            "estado": estacion.estado,

            "brigadas": {
                "total": sum(
                    int(cantidad)
                    for _, cantidad in brigadas
                ),
                "por_estado": {
                    estado: int(cantidad)
                    for estado, cantidad in brigadas
                }
            },

            "unidades": {
                "total": sum(
                    int(cantidad)
                    for _, cantidad in unidades
                ),
                "por_estado": {
                    estado: int(cantidad)
                    for estado, cantidad in unidades
                }
            },

            "recursos": {
                "total_registros": sum(
                    int(registros)
                    for _, _, registros, _ in recursos
                ),

                "detalle": [
                    {
                        "tipo_recurso": tipo,
                        "estado": estado,
                        "total_registros": int(registros),
                        "cantidad": int(cantidad)
                    }
                    for tipo, estado, registros, cantidad
                    in recursos
                ]
            }
        })

    return resultado

def obtener_estadisticas_atencion(incidentes_filtrados=None):
    """Consulta las estaciones y brigadas vinculadas a incidentes."""

    consulta_estaciones = (
        db.session.query(
            Estacion.id_estacion,
            Estacion.nombre,
            Estacion.estado,
            func.count(
                func.distinct(EstacionIncidente.id_incidente)
            )
        )
        .join(
            EstacionIncidente,
            EstacionIncidente.id_estacion == Estacion.id_estacion
        )
    )

    consulta_brigadas = (
        db.session.query(
            Brigada.id_brigada,
            Brigada.nombre,
            Brigada.estado,
            func.count(
                func.distinct(IncidenteBrigada.id_incidente)
            )
        )
        .join(
            IncidenteBrigada,
            IncidenteBrigada.id_brigada == Brigada.id_brigada
        )
    )

    if incidentes_filtrados is not None:

        consulta_estaciones = consulta_estaciones.join(
            incidentes_filtrados,
            incidentes_filtrados.c.id_incidente
            == EstacionIncidente.id_incidente
        )

        consulta_brigadas = consulta_brigadas.join(
            incidentes_filtrados,
            incidentes_filtrados.c.id_incidente
            == IncidenteBrigada.id_incidente
        )

    estaciones = (
        consulta_estaciones
        .group_by(
            Estacion.id_estacion,
            Estacion.nombre,
            Estacion.estado
        )
        .order_by(Estacion.nombre)
        .all()
    )

    brigadas = (
        consulta_brigadas
        .group_by(
            Brigada.id_brigada,
            Brigada.nombre,
            Brigada.estado
        )
        .order_by(Brigada.nombre)
        .all()
    )

    return {
        "estaciones_participantes": len(estaciones),

        "brigadas_vinculadas": len(brigadas),

        "por_estacion": [
            {
                "id_estacion": identificador,
                "nombre": nombre,
                "estado_actual": estado,
                "incidentes_atendidos": int(cantidad)
            }
            for identificador, nombre, estado, cantidad
            in estaciones
        ],

        "por_brigada": [
            {
                "id_brigada": identificador,
                "nombre": nombre,
                "estado_actual": estado,
                "incidentes_asignados": int(cantidad)
            }
            for identificador, nombre, estado, cantidad
            in brigadas
        ],

        "recursos_por_incidente_disponibles": False,

        "observacion": (
            "El sistema registra estaciones y brigadas "
            "vinculadas a incidentes, pero no se ha "
            "identificado un registro estructurado de "
            "cantidades de recursos utilizados por incendio."
        )
    }