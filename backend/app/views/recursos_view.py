"""Serialización de estaciones, unidades y recursos (contrato de vista)."""


def _fecha(valor):
    return valor.isoformat() if valor is not None else None


def estacion_a_dict(estacion):
    return {
        "id_estacion": estacion.id_estacion,
        "nombre": estacion.nombre,
        "direccion": estacion.direccion,
        "telefono": estacion.telefono,
        "telefonos": [
            valor
            for valor in (
                getattr(estacion, "telefono", None),
                getattr(estacion, "telefono2", None),
                getattr(estacion, "telefono3", None),
            )
            if valor
        ],
        "telefono2": getattr(estacion, "telefono2", None),
        "telefono3": getattr(estacion, "telefono3", None),
        "responsable": getattr(estacion, "responsable", None),
        "id_operador": getattr(estacion, "id_operador", None),
        "id_bombero": getattr(estacion, "id_bombero", None),
        "operador": getattr(estacion, "operador", None),
        "bombero": getattr(estacion, "bombero", None),
        "latitud": getattr(estacion, "latitud", None),
        "longitud": getattr(estacion, "longitud", None),
        "sector": getattr(estacion, "sector", None),
        "sector_anterior": getattr(estacion, "sector_anterior", None),
        "tiene_foto": bool(getattr(estacion, "tiene_foto", False)),
        "estado": getattr(estacion, "estado", "ACTIVA") or "ACTIVA",
        "activo": (getattr(estacion, "estado", "ACTIVA") or "ACTIVA") == "ACTIVA",
        "motivo_baja": getattr(estacion, "motivo_baja", None),
        "justificativo_baja": getattr(estacion, "justificativo_baja", None),
        "tipo_baja": getattr(estacion, "tipo_baja", None),
        "fecha_baja": _fecha(getattr(estacion, "fecha_baja", None)),
        "fecha_reactivacion": _fecha(getattr(estacion, "fecha_reactivacion", None)),
        "id_administrador": estacion.id_administrador,
        "sin_asignar": False,
        "created_at": _fecha(estacion.created_at),
        "updated_at": _fecha(estacion.updated_at),
        "unidades": [],
        "recursos": [],
    }


def _baja_comun(registro):
    return {
        "descripcion": getattr(registro, "descripcion", None),
        "unidad_medida": getattr(registro, "unidad_medida", None),
        "justificativo_baja": getattr(registro, "justificativo_baja", None),
        "tipo_baja": getattr(registro, "tipo_baja", None),
        "fecha_baja": _fecha(getattr(registro, "fecha_baja", None)),
        "fecha_reactivacion": _fecha(getattr(registro, "fecha_reactivacion", None)),
        "id_estacion_reasignada": getattr(registro, "id_estacion_reasignada", None),
        "dada_de_baja": getattr(registro, "fecha_baja", None) is not None,
    }


def unidad_a_dict(unidad, estacion=None):
    return {
        "categoria": "UNIDAD",
        "id": unidad.id_unidad,
        "id_unidad": unidad.id_unidad,
        "identificador": unidad.codigo,
        "codigo": unidad.codigo,
        "id_catalogo": None,
        "nombre": None,
        "tipo": unidad.tipo,
        "tipo_recurso": None,
        "capacidad": unidad.capacidad,
        "cantidad": None,
        "estado": unidad.estado,
        "motivo_estado": unidad.motivo_estado,
        "id_estacion": unidad.id_estacion,
        "estacion": estacion.nombre if estacion is not None else None,
        "sin_asignar": unidad.id_estacion is None,
        "es_lote": False,
        "id_administrador": unidad.id_administrador,
        "created_at": _fecha(unidad.created_at),
        "updated_at": _fecha(unidad.updated_at),
        **_baja_comun(unidad),
    }


def recurso_a_dict(recurso, estacion=None):
    codigo = getattr(recurso, "codigo", None) or f"REC-{recurso.id_recurso:04d}"
    nombre = getattr(recurso, "nombre", None) or codigo
    return {
        "categoria": "RECURSO",
        "id": recurso.id_recurso,
        "id_recurso": recurso.id_recurso,
        "identificador": f"{codigo} · {nombre}",
        "codigo": codigo,
        "id_catalogo": getattr(recurso, "id_catalogo", None),
        "nombre": nombre,
        "tipo": recurso.tipo_recurso,
        "tipo_recurso": recurso.tipo_recurso,
        "capacidad": None,
        "cantidad": recurso.cantidad,
        "estado": recurso.estado,
        "motivo_estado": recurso.motivo_estado,
        "id_estacion": recurso.id_estacion,
        "estacion": estacion.nombre if estacion is not None else None,
        "sin_asignar": recurso.id_estacion is None,
        "es_lote": recurso.tipo_recurso == "insumo" or (recurso.cantidad or 0) > 1,
        "id_administrador": recurso.id_administrador,
        "created_at": _fecha(recurso.created_at),
        "updated_at": _fecha(recurso.updated_at),
        **_baja_comun(recurso),
    }
