"""Reglas de negocio de unidades y recursos (iteración 2 + revisión).

Se mapean las columnas físicas reales: `unidades.codigo` / `unidades.capacidad`
(texto) y `recursos.nombre` / `recursos.tipo_recurso` / `recursos.cantidad`.
La revisión agrega descripción, unidad de medida, baja con justificativo y
fechas, además de la reasignación a la estación cercana con unidades libres.
"""

import re
from datetime import datetime, timezone

from sqlalchemy.exc import SQLAlchemyError

from app.config.database import db
from app.models.estacion import Estacion, Recurso, Unidad
from app.utils import esquema_compat
from app.models.gestion_recursos import RegistroBaja
from app.services.estaciones_service import (
    ESTADOS_CON_MOTIVO,
    ESTADOS_RECURSO,
    ESTADOS_UNIDAD,
    TIPOS_RECURSO,
    ErrorModulo,
    _justificativo,
    _texto_opcional,
    fecha_desde_texto,
    normalizar_estado,
    normalizar_tipo_baja,
    texto,
)
from app.views.recursos_view import recurso_a_dict, unidad_a_dict

NUMERO_RE = re.compile(r"^\d+(\.\d+)?$")
MAX_MOTIVO = 500


def _estacion_desde(data, obligatoria=True):
    """Resuelve la estación; permite None para altas creadas sin estación."""
    valor = data.get("id_estacion")
    if valor is None or (isinstance(valor, str) and not valor.strip()):
        if obligatoria:
            raise ErrorModulo("Estación: selecciona una estación válida", "id_estacion")
        return None
    try:
        id_estacion = int(valor)
    except (TypeError, ValueError):
        raise ErrorModulo("Estación: selecciona una estación válida", "id_estacion")
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación: la estación seleccionada no existe", "id_estacion")
    return estacion


def _estacion_activa_desde(data, obligatoria=True):
    estacion = _estacion_desde(data, obligatoria=obligatoria)
    if estacion is not None and estacion.estado == "DE_BAJA":
        raise ErrorModulo(
            "Estación: la estación seleccionada está dada de baja", "id_estacion"
        )
    return estacion


def _positivo(valor, campo, etiqueta, entero=False):
    if isinstance(valor, bool) or valor is None:
        raise ErrorModulo(f"{etiqueta}: debe ser un número mayor que 0", campo)
    if isinstance(valor, (int, float)):
        numero = float(valor)
    elif isinstance(valor, str):
        limpio = valor.strip().replace(",", ".")
        if not NUMERO_RE.fullmatch(limpio):
            raise ErrorModulo(f"{etiqueta}: debe ser un número mayor que 0", campo)
        numero = float(limpio)
    else:
        raise ErrorModulo(f"{etiqueta}: debe ser un número mayor que 0", campo)

    if numero <= 0:
        raise ErrorModulo(f"{etiqueta}: debe ser mayor que 0", campo)
    if entero and not numero.is_integer():
        raise ErrorModulo(f"{etiqueta}: debe ser un número entero", campo)
    return int(numero) if entero else numero


def _capacidad_como_texto(numero):
    return str(int(numero)) if numero.is_integer() else str(numero)


def _modelo(tipo):
    categoria = str(tipo).strip().lower()
    modelo = {"unidad": Unidad, "recurso": Recurso}.get(categoria)
    if modelo is None:
        raise ErrorModulo("Tipo: debe ser unidad o recurso", "tipo")
    return categoria, modelo


def _registro(categoria, modelo, id_registro):
    registro = db.session.get(modelo, id_registro)
    if registro is None:
        raise ErrorModulo("El registro no existe", codigo=404)
    return registro


def _vista(categoria):
    return unidad_a_dict if categoria == "unidad" else recurso_a_dict


def _serializar(registro, categoria, estacion=None):
    if estacion is None and registro.id_estacion is not None:
        estacion = db.session.get(Estacion, registro.id_estacion)
    esquema_compat.cargar_extras(registro.__class__, [registro])
    if estacion is not None:
        esquema_compat.cargar_extras(Estacion, [estacion])
    resultado = _vista(categoria)(registro, estacion)
    return resultado


def _identificador(registro, categoria):
    """Devuelve el id y el nombre visible de una unidad o recurso."""
    if categoria == "unidad":
        return registro.id_unidad, registro.codigo
    return registro.id_recurso, registro.nombre


def _registrar_historial_baja(registro, categoria, datos, id_persona=None, motivo=None):
    if not esquema_compat.tiene_tabla("historial_bajas"):
        return
    id_registro, nombre = _identificador(registro, categoria)
    db.session.add(
        RegistroBaja(
            categoria=categoria.upper(),
            id_registro=id_registro,
            nombre=nombre,
            id_estacion=registro.id_estacion,
            motivo=motivo or registro.motivo_estado,
            justificativo=registro.justificativo_baja,
            tipo_baja=registro.tipo_baja,
            fecha_desde=registro.fecha_baja,
            fecha_hasta=registro.fecha_reactivacion,
            registrado_por=id_persona,
        )
    )


def crear_unidad_recurso(data, administrador):
    """CU-02: registrar una unidad o un recurso, con o sin estación asignada."""
    if not isinstance(data, dict):
        raise ErrorModulo("Los datos del registro no son válidos")

    categoria = str(data.get("categoria", "")).strip().upper()
    if categoria not in ("UNIDAD", "RECURSO"):
        raise ErrorModulo("Categoría: elige Unidad o Recurso", "categoria")

    estacion = _estacion_activa_desde(data, obligatoria=False)
    id_estacion = estacion.id_estacion if estacion is not None else None
    id_administrador = administrador.persona.id_persona
    extras = {
        "descripcion": _texto_opcional(data, "descripcion", "Descripción", 500),
        "unidad_medida": _texto_opcional(data, "unidad_medida", "Unidad de medida", 30),
    }

    if categoria == "UNIDAD":
        codigo = texto(data, "codigo", "Código", 50)
        if Unidad.query.filter_by(codigo=codigo).first() is not None:
            raise ErrorModulo("Código: ya existe una unidad con ese código", "codigo")
        tipo = texto(data, "tipo", "Tipo", 50)
        capacidad = _positivo(data.get("capacidad"), "capacidad", "Capacidad")
        registro = Unidad(
            codigo=codigo,
            tipo=tipo,
            capacidad=_capacidad_como_texto(capacidad),
            estado="DISPONIBLE",
            motivo_estado=None,
            id_estacion=id_estacion,
            id_administrador=id_administrador,
        )
        vista = unidad_a_dict
    else:
        nombre = texto(data, "nombre", "Nombre", 100)
        if (
            Recurso.query.filter(db.func.lower(Recurso.nombre) == nombre.lower()).first()
            is not None
        ):
            raise ErrorModulo("Nombre: ya existe un recurso con ese nombre", "nombre")
        tipo_recurso = texto(data, "tipo_recurso", "Tipo de recurso", 30).lower()
        if tipo_recurso not in TIPOS_RECURSO:
            raise ErrorModulo(
                "Tipo de recurso: elige equipo, herramienta o insumo", "tipo_recurso"
            )
        cantidad = _positivo(data.get("cantidad"), "cantidad", "Cantidad", entero=True)
        registro = Recurso(
            nombre=nombre,
            tipo_recurso=tipo_recurso,
            cantidad=cantidad,
            estado="DISPONIBLE",
            motivo_estado=None,
            id_estacion=id_estacion,
            id_administrador=id_administrador,
        )
        vista = recurso_a_dict

    db.session.add(registro)
    db.session.flush()
    esquema_compat.escribir_extras(registro, extras)
    for campo, valor in extras.items():
        setattr(registro, campo, valor)
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo guardar el registro. Intenta de nuevo", codigo=500)
    return vista(registro, estacion)


def editar_unidad_recurso(tipo, id_registro, data, usuario=None):
    """Edita identificador, descripción, medida, cantidad y estación."""
    categoria, modelo = _modelo(tipo)
    registro = _registro(categoria, modelo, id_registro)
    if not isinstance(data, dict):
        raise ErrorModulo("Los datos del cambio no son válidos")

    cambios = {}
    if categoria == "unidad":
        if "codigo" in data:
            codigo = texto(data, "codigo", "Código", 50)
            repetido = Unidad.query.filter_by(codigo=codigo).first()
            if repetido is not None and repetido.id_unidad != id_registro:
                raise ErrorModulo("Código: ya existe otra unidad con ese código", "codigo")
            cambios["codigo"] = codigo
        if "tipo" in data:
            cambios["tipo"] = texto(data, "tipo", "Tipo", 50)
        if "capacidad" in data:
            cambios["capacidad"] = _capacidad_como_texto(
                _positivo(data.get("capacidad"), "capacidad", "Capacidad")
            )
    else:
        if "nombre" in data:
            nombre = texto(data, "nombre", "Nombre", 100)
            repetido = Recurso.query.filter(
                db.func.lower(Recurso.nombre) == nombre.lower()
            ).first()
            if repetido is not None and repetido.id_recurso != id_registro:
                raise ErrorModulo("Nombre: ya existe otro recurso con ese nombre", "nombre")
            cambios["nombre"] = nombre
        if "tipo_recurso" in data:
            tipo_recurso = texto(data, "tipo_recurso", "Tipo de recurso", 30).lower()
            if tipo_recurso not in TIPOS_RECURSO:
                raise ErrorModulo(
                    "Tipo de recurso: elige equipo, herramienta o insumo", "tipo_recurso"
                )
            cambios["tipo_recurso"] = tipo_recurso
        if "cantidad" in data:
            cambios["cantidad"] = _positivo(
                data.get("cantidad"), "cantidad", "Cantidad", entero=True
            )

    extras = {}
    if "descripcion" in data:
        extras["descripcion"] = _texto_opcional(data, "descripcion", "Descripción", 500)
    if "unidad_medida" in data:
        extras["unidad_medida"] = _texto_opcional(
            data, "unidad_medida", "Unidad de medida", 30
        )
    if "id_estacion" in data:
        # null permite dejar el registro sin estación para asignarlo después.
        destino = _estacion_activa_desde(data, obligatoria=False)
        cambios["id_estacion"] = destino.id_estacion if destino is not None else None

    for campo, valor in cambios.items():
        setattr(registro, campo, valor)
    esquema_compat.cargar_extras(modelo, [registro])
    esquema_compat.escribir_extras(registro, extras)
    for campo, valor in extras.items():
        setattr(registro, campo, valor)
    registro.updated_at = db.func.now()
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo editar el registro. Intenta de nuevo", codigo=500)
    return _serializar(registro, categoria)


def cambiar_estado(tipo, id_registro, data, usuario=None):
    """CU-03: cambia estado; la baja exige justificativo y tipo/fechas."""
    categoria, modelo = _modelo(tipo)
    registro = _registro(categoria, modelo, id_registro)

    if not isinstance(data, dict):
        raise ErrorModulo("Los datos del cambio no son válidos")
    estado = normalizar_estado(data.get("estado"))
    permitidos = ESTADOS_UNIDAD if categoria == "unidad" else ESTADOS_RECURSO
    # Para una unidad, DE_BAJA se materializa como FUERA_DE_SERVICIO para
    # respetar el CHECK existente; `fecha_baja` distingue la baja del simple
    # fuera de servicio temporal.
    estado_bd = "FUERA_DE_SERVICIO" if categoria == "unidad" and estado == "DE_BAJA" else estado
    if estado_bd not in permitidos:
        raise ErrorModulo(
            "Estado: no es válido para la categoría seleccionada", "estado"
        )

    motivo = data.get("motivo", "")
    if motivo is None:
        motivo = ""
    if not isinstance(motivo, str):
        raise ErrorModulo("Motivo: debe ser texto", "motivo")
    motivo = motivo.strip()
    if len(motivo) > MAX_MOTIVO:
        raise ErrorModulo(f"Motivo: admite como máximo {MAX_MOTIVO} caracteres", "motivo")
    if estado in ESTADOS_CON_MOTIVO and not motivo:
        raise ErrorModulo("Motivo: es obligatorio para este estado", "motivo")

    es_baja = estado == "DE_BAJA"
    justificativo = _justificativo(data, obligatorio=es_baja)
    tipo_baja = normalizar_tipo_baja(data.get("tipo_baja"))
    fecha_hasta = fecha_desde_texto(
        data, "fecha_reactivacion", "Fecha de reactivación"
    )
    if es_baja:
        justificativo = justificativo or motivo
        tipo_baja = tipo_baja or "TEMPORAL"
        if tipo_baja == "TEMPORAL" and not fecha_hasta:
            raise ErrorModulo(
                "Fecha de reactivación: es obligatoria para una baja temporal",
                "fecha_reactivacion",
            )
        from datetime import date
        if fecha_hasta and fecha_hasta < date.today():
            raise ErrorModulo(
                "Fecha de reactivación: debe ser hoy o una fecha futura",
                "fecha_reactivacion",
            )

    registro.estado = estado_bd
    registro.motivo_estado = motivo or None
    extras = {
        "justificativo_baja": justificativo,
        "tipo_baja": tipo_baja,
        "fecha_reactivacion": fecha_hasta,
        "fecha_baja": datetime.now(timezone.utc) if es_baja else None,
    }
    esquema_compat.cargar_extras(modelo, [registro])
    esquema_compat.escribir_extras(registro, extras)
    for campo, valor in extras.items():
        setattr(registro, campo, valor)
    registro.updated_at = db.func.now()
    if es_baja:
        _registrar_historial_baja(
            registro,
            categoria,
            data,
            usuario.persona.id_persona if usuario else None,
            motivo=motivo,
        )
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo actualizar el estado. Intenta de nuevo", codigo=500)

    resultado = _serializar(registro, categoria)
    if (
        categoria == "unidad"
        and estado in ("FUERA_DE_SERVICIO", "DE_BAJA", "MANTENIMIENTO")
        and registro.id_estacion is not None
    ):
        from app.services.estaciones_service import (
            reasignar_atenciones_por_capacidad,
            unidades_disponibles_en,
        )

        if unidades_disponibles_en(registro.id_estacion) == 0:
            resultado["reasignacion_automatica"] = reasignar_atenciones_por_capacidad(
                registro.id_estacion,
                justificativo or motivo or "Unidad inhabilitada sin unidades de relevo",
            )
    if usuario:
        resultado["modificado_por"] = usuario.nombre_usuario
    return resultado


def reactivar(tipo, id_registro, usuario=None):
    """Quita la marca de baja y devuelve el registro a DISPONIBLE."""
    categoria, modelo = _modelo(tipo)
    registro = _registro(categoria, modelo, id_registro)
    registro.estado = "DISPONIBLE"
    registro.motivo_estado = None
    extras = {
        "fecha_baja": None,
        "tipo_baja": None,
        "justificativo_baja": None,
        "fecha_reactivacion": None,
    }
    esquema_compat.cargar_extras(modelo, [registro])
    esquema_compat.escribir_extras(registro, extras)
    for campo, valor in extras.items():
        setattr(registro, campo, valor)
    registro.updated_at = db.func.now()
    if not esquema_compat.tiene_tabla("historial_bajas"):
        return _serializar(registro, categoria)
    id_registro, nombre = _identificador(registro, categoria)
    db.session.add(
        RegistroBaja(
            categoria=categoria.upper(),
            id_registro=id_registro,
            nombre=nombre,
            id_estacion=registro.id_estacion,
            motivo="Reactivación",
            justificativo="Reactivación registrada desde el sistema",
            tipo_baja="TEMPORAL",
            fecha_desde=datetime.now(timezone.utc),
            fecha_hasta=None,
            fecha_reactivacion=datetime.now(timezone.utc),
            registrado_por=usuario.persona.id_persona if usuario else None,
        )
    )
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo reactivar el registro", codigo=500)
    return _serializar(registro, categoria)


def reasignar_a_estacion_cercana(tipo, id_registro, datos, usuario=None):
    """Traslada el registro a la estación activa más cercana con unidades libres."""
    categoria, modelo = _modelo(tipo)
    registro = _registro(categoria, modelo, id_registro)
    from app.services.estaciones_service import estaciones_cercanas

    if registro.id_estacion is None:
        raise ErrorModulo(
            "El registro aún no tiene estación: asígnela antes de reasignarlo",
            "id_estacion",
            codigo=409,
        )
    candidatas = estaciones_cercanas(registro.id_estacion)
    if not candidatas:
        raise ErrorModulo(
            "No hay estaciones activas con unidades disponibles para reasignar",
            "id_estacion",
            codigo=409,
        )
    destino_id = datos.get("id_estacion_destino")
    if destino_id in (None, ""):
        destino = candidatas[0]
    else:
        try:
            destino = next(
                item for item in candidatas if item["id_estacion"] == int(destino_id)
            )
        except (StopIteration, TypeError, ValueError):
            raise ErrorModulo(
                "Estación de destino: elige una de las opciones cercanas disponibles",
                "id_estacion_destino",
            )
    justificativo = _justificativo(datos, obligatorio=True)
    origen = db.session.get(Estacion, registro.id_estacion)
    registro.id_estacion = destino["id_estacion"]
    registro.estado = "DISPONIBLE"
    registro.motivo_estado = justificativo
    extras = {
        "id_estacion_reasignada": destino["id_estacion"],
        "fecha_baja": None,
        "justificativo_baja": justificativo,
    }
    esquema_compat.cargar_extras(modelo, [registro])
    esquema_compat.escribir_extras(registro, extras)
    for campo, valor in extras.items():
        setattr(registro, campo, valor)
    registro.updated_at = db.func.now()
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo reasignar el registro", codigo=500)
    resultado = _serializar(
        registro, categoria, db.session.get(Estacion, destino["id_estacion"])
    )
    resultado["reasignado_desde"] = origen.nombre if origen else None
    resultado["distancia_km"] = destino["distancia_km"]
    return resultado
