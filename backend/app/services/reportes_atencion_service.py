"""Reporte de incidentes atendidos por estación.

Consultable desde la vista de Recursos y Estaciones (fuera del modal de la
estación) y exportable a PDF/Excel. La relación se lee de `estacion_incidentes`;
no modifica ningún registro.
"""

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_

from app.config.database import db
from app.models.brigada import Brigada
from app.models.estacion import Estacion
from app.models.gestion_recursos import EstacionIncidente
from app.models.incidente import Incidente
from app.models.incidente_brigada import IncidenteBrigada
from app.models.zona_riesgo import ZonaRiesgo
from app.services.estaciones_service import ErrorModulo, fecha_desde_texto
from app.utils import esquema_compat

ESTADOS = ("ACTIVO", "CONTROLADO", "EXTINGUIDO", "CERRADO")
GRAVEDADES = ("BAJA", "MEDIA", "ALTA", "CATASTROFICA")


def _filtros(args):
    id_estacion = args.get("id_estacion")
    if id_estacion not in (None, "", "0"):
        try:
            id_estacion = int(id_estacion)
        except (TypeError, ValueError):
            raise ErrorModulo("Estación: selecciona una estación válida", "id_estacion")
    else:
        id_estacion = None

    estado = str(args.get("estado") or "").strip().upper()
    if estado and estado not in ESTADOS:
        raise ErrorModulo("Estado: elige un estado válido", "estado")
    gravedad = str(args.get("gravedad") or "").strip().upper()
    if gravedad and gravedad not in GRAVEDADES:
        raise ErrorModulo("Gravedad: elige una gravedad válida", "gravedad")

    fecha_inicio = fecha_desde_texto(args, "fecha_inicio", "Fecha de inicio")
    fecha_fin = fecha_desde_texto(args, "fecha_fin", "Fecha final")
    if fecha_inicio and fecha_fin and fecha_inicio > fecha_fin:
        raise ErrorModulo("Fecha de inicio: no puede ser mayor a la fecha final", "fecha_inicio")

    texto = str(args.get("q") or "").strip()
    return id_estacion, estado, gravedad, fecha_inicio, fecha_fin, texto


def _fecha(valor):
    return valor.isoformat() if valor is not None else None


def consultar(args):
    """Devuelve el resumen y el detalle de atención agrupado por estación."""
    esquema_compat.exigir_tabla("estacion_incidentes", "Reporte de atención por estación")
    id_estacion, estado, gravedad, fecha_inicio, fecha_fin, texto = _filtros(args)

    consulta = (
        db.session.query(EstacionIncidente, Estacion, Incidente, ZonaRiesgo)
        .join(Estacion, EstacionIncidente.id_estacion == Estacion.id_estacion)
        .join(Incidente, EstacionIncidente.id_incidente == Incidente.id_incidente)
        .outerjoin(ZonaRiesgo, Incidente.id_zona == ZonaRiesgo.id_zona)
    )
    if id_estacion is not None:
        consulta = consulta.filter(EstacionIncidente.id_estacion == id_estacion)
    if estado:
        consulta = consulta.filter(Incidente.estado == estado)
    if gravedad:
        consulta = consulta.filter(Incidente.gravedad == gravedad)
    if fecha_inicio:
        consulta = consulta.filter(
            EstacionIncidente.fecha_atencion
            >= datetime.combine(fecha_inicio, datetime.min.time(), tzinfo=timezone.utc)
        )
    if fecha_fin:
        limite = datetime.combine(
            fecha_fin + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc
        )
        consulta = consulta.filter(EstacionIncidente.fecha_atencion < limite)
    if texto:
        patron = f"%{texto.lower()}%"
        consulta = consulta.filter(
            or_(
                Incidente.ubicacion.ilike(patron),
                ZonaRiesgo.nombre.ilike(patron),
                Estacion.nombre.ilike(patron),
                EstacionIncidente.observaciones.ilike(patron),
            )
        ).order_by(EstacionIncidente.fecha_atencion.desc())
    else:
        consulta = consulta.order_by(
            Estacion.nombre.asc(), EstacionIncidente.fecha_atencion.desc()
        )

    filas = consulta.all()
    ids_incidentes = [incidente.id_incidente for _, _, incidente, _ in filas]

    brigadas_por_incidente = defaultdict(list)
    if ids_incidentes:
        asignaciones = (
            db.session.query(IncidenteBrigada.id_incidente, Brigada.nombre)
            .join(Brigada, IncidenteBrigada.id_brigada == Brigada.id_brigada)
            .filter(IncidenteBrigada.id_incidente.in_(ids_incidentes))
            .order_by(IncidenteBrigada.fecha_asignacion.asc())
            .all()
        )
        for id_incidente, nombre in asignaciones:
            if nombre and nombre not in brigadas_por_incidente[id_incidente]:
                brigadas_por_incidente[id_incidente].append(nombre)

    por_estacion = {}
    for atencion, estacion, incidente, zona in filas:
        clave = estacion.id_estacion
        if clave not in por_estacion:
            por_estacion[clave] = {
                "id_estacion": clave,
                "nombre": estacion.nombre,
                "direccion": getattr(estacion, "direccion", None),
                "estado": getattr(estacion, "estado", None),
                "total_incidentes": 0,
                "incidentes": [],
            }
        por_estacion[clave]["incidentes"].append(
            {
                "id_incidente": incidente.id_incidente,
                "fecha_inicio": _fecha(incidente.fecha_inicio),
                "fecha_atencion": _fecha(atencion.fecha_atencion),
                "fecha_cierre": _fecha(incidente.fecha_cierre),
                "estado": incidente.estado,
                "gravedad": incidente.gravedad,
                "zona": zona.nombre if zona is not None else None,
                "ubicacion": incidente.ubicacion,
                "brigadas": brigadas_por_incidente.get(incidente.id_incidente, []),
                "rol": atencion.rol,
                "observaciones": atencion.observaciones,
            }
        )
        por_estacion[clave]["total_incidentes"] += 1

    estaciones = sorted(por_estacion.values(), key=lambda fila: fila["nombre"].lower())
    estados = Counter(incidente.estado for _, _, incidente, _ in filas)
    gravedades = Counter(incidente.gravedad for _, _, incidente, _ in filas)

    return {
        "resumen": {
            "estaciones": len(estaciones),
            "incidentes": len(filas),
            "por_estado": dict(estados),
            "por_gravedad": dict(gravedades),
            "con_brigada": sum(
                1 for _, _, incidente, _ in filas if brigadas_por_incidente.get(incidente.id_incidente)
            ),
        },
        "estaciones": estaciones,
        "filtros": {
            "id_estacion": id_estacion,
            "estado": estado,
            "gravedad": gravedad,
            "fecha_inicio": fecha_inicio.isoformat() if fecha_inicio else None,
            "fecha_fin": fecha_fin.isoformat() if fecha_fin else None,
            "q": texto,
        },
    }


def filas_planas(datos):
    """Una fila por incidente atendido, para los archivos PDF y Excel."""
    planas = []
    for estacion in datos.get("estaciones", []):
        for incidente in estacion.get("incidentes", []):
            planas.append(
                {
                    "estacion": estacion["nombre"],
                    "id_incidente": incidente["id_incidente"],
                    "fecha_atencion": incidente["fecha_atencion"],
                    "fecha_inicio": incidente["fecha_inicio"],
                    "estado": incidente["estado"],
                    "gravedad": incidente["gravedad"],
                    "zona": incidente["zona"],
                    "ubicacion": incidente["ubicacion"],
                    "brigadas": ", ".join(incidente.get("brigadas") or []),
                    "rol": incidente["rol"],
                    "observaciones": incidente["observaciones"],
                }
            )
    return planas
