"""Reporte de bajas: qué recursos y estaciones se dan de baja y por qué."""

import csv
import io
from collections import Counter
from datetime import datetime, timedelta

from app.config.database import db
from app.models.gestion_recursos import RegistroBaja
from app.services.estaciones_service import ErrorModulo, fecha_desde_texto
from app.utils import esquema_compat

REACTIVACION = "Reactivación registrada desde el sistema"


def _filtros(args):
    categoria = str(args.get("categoria") or "").strip().upper()
    if categoria and categoria not in ("ESTACION", "UNIDAD", "RECURSO"):
        raise ErrorModulo("Categoría: usa ESTACION, UNIDAD o RECURSO", "categoria")
    tipo_baja = str(args.get("tipo_baja") or "").strip().upper()
    if tipo_baja and tipo_baja not in ("TEMPORAL", "PERMANENTE"):
        raise ErrorModulo("Tipo de baja: usa TEMPORAL o PERMANENTE", "tipo_baja")
    fecha_inicio = fecha_desde_texto(args, "fecha_inicio", "Fecha de inicio")
    fecha_fin = fecha_desde_texto(args, "fecha_fin", "Fecha final")
    if fecha_inicio and fecha_fin and fecha_inicio > fecha_fin:
        raise ErrorModulo("Fecha de inicio: no puede ser mayor a la fecha final", "fecha_inicio")
    return categoria, tipo_baja, fecha_inicio, fecha_fin


def consultar_bajas(args):
    esquema_compat.exigir_tabla("historial_bajas", "Reporte de bajas")
    categoria, tipo_baja, fecha_inicio, fecha_fin = _filtros(args)
    consulta = RegistroBaja.query.filter(RegistroBaja.justificativo != REACTIVACION)
    if categoria:
        consulta = consulta.filter(RegistroBaja.categoria == categoria)
    if tipo_baja:
        consulta = consulta.filter(RegistroBaja.tipo_baja == tipo_baja)
    if fecha_inicio:
        consulta = consulta.filter(RegistroBaja.fecha_desde >= datetime.combine(fecha_inicio, datetime.min.time()))
    if fecha_fin:
        limite = datetime.combine(fecha_fin + timedelta(days=1), datetime.min.time())
        consulta = consulta.filter(RegistroBaja.fecha_desde < limite)
    filas = consulta.order_by(RegistroBaja.fecha_desde.desc()).all()
    return [_fila_a_dict(fila) for fila in filas]


def _fila_a_dict(fila):
    return {
        "id_historial": fila.id_historial,
        "categoria": fila.categoria,
        "id_registro": fila.id_registro,
        "nombre": fila.nombre,
        "id_estacion": fila.id_estacion,
        "motivo": fila.motivo,
        "justificativo": fila.justificativo,
        "tipo_baja": fila.tipo_baja,
        "fecha_desde": fila.fecha_desde.isoformat() if fila.fecha_desde else None,
        "fecha_hasta": fila.fecha_hasta.isoformat() if fila.fecha_hasta else None,
        "fecha_reactivacion": (
            fila.fecha_reactivacion.isoformat() if fila.fecha_reactivacion else None
        ),
        "activa": fila.fecha_reactivacion is None,
    }


def resumen_bajas(filas):
    """Totales por categoría, tipo y justificativo para el reporte."""
    return {
        "total": len(filas),
        "por_categoria": dict(Counter(fila["categoria"] for fila in filas)),
        "por_tipo": dict(Counter(fila["tipo_baja"] for fila in filas)),
        "por_justificativo": dict(Counter(fila["justificativo"] for fila in filas)),
        "vigentes": sum(1 for fila in filas if fila["activa"]),
    }


def a_csv(filas):
    salida = io.StringIO()
    columnas = [
        "id_historial", "categoria", "id_registro", "nombre", "id_estacion",
        "motivo", "justificativo", "tipo_baja", "fecha_desde", "fecha_hasta",
        "fecha_reactivacion", "activa",
    ]
    escritor = csv.DictWriter(salida, fieldnames=columnas, extrasaction="ignore")
    escritor.writeheader()
    for fila in filas:
        escritor.writerow({clave: fila.get(clave) or "" for clave in columnas})
    return salida.getvalue()
