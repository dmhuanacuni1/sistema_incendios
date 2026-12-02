"""Servicio de dominio de activos: catálogo, código, asignación e inventario.

Todas las operaciones que cambian la ubicación de una unidad o un recurso pasan
por aquí: alta con estación, asignación desde la cola, reasignación cercana,
traslado parcial de insumos y baja de estación. Así hay una sola regla, una sola
auditoría y una sola transacción.
"""

import re
from datetime import datetime, timezone

from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from app.config.database import db
from app.models.estacion import Estacion, Recurso, Unidad
from app.models.gestion_recursos import (
    AsignacionActivo,
    CatalogoRecurso,
    MovimientoInventario,
)
from app.utils import esquema_compat
from app.services.estaciones_service import (
    TIPOS_RECURSO,
    ErrorModulo,
    texto,
)

PREFIJOS = {
    "equipo": "EQU",
    "herramienta": "HER",
    "insumo": "INS",
}
CODIGO_RE = re.compile(r"^[A-Z0-9][A-Z0-9._/-]{1,49}$")
SUFIX_RE = re.compile(r"^([A-Z]+)-(\d+)$")
MAX_MOTIVO = 500


def _ahora():
    return datetime.now(timezone.utc)


def _id_persona(usuario):
    persona = getattr(usuario, "persona", None)
    return persona.id_persona if persona is not None else None


def _modelo(tipo):
    categoria = str(tipo).strip().upper()
    if categoria == "UNIDAD":
        return categoria, Unidad
    if categoria == "RECURSO":
        return categoria, Recurso
    raise ErrorModulo("Tipo: debe ser unidad o recurso", "tipo")


def _registro(categoria, modelo, id_registro):
    registro = db.session.get(modelo, id_registro)
    if registro is None:
        raise ErrorModulo("El registro no existe", codigo=404)
    return registro


def _id_activo(registro, categoria):
    return registro.id_unidad if categoria == "UNIDAD" else registro.id_recurso


def exigir_modelo(etiqueta="Gestión de inventario"):
    """Evita usar las tablas de 011 contra una base que no aplicó la migración."""
    esquema_compat.exigir_tabla("catalogo_recursos", etiqueta)
    esquema_compat.exigir_tabla("asignaciones_activos", etiqueta)
    esquema_compat.exigir_tabla("movimientos_inventario", etiqueta)


def _clave_operacion(data):
    valor = data.get("clave_operacion") if isinstance(data, dict) else None
    if valor is None or (isinstance(valor, str) and not valor.strip()):
        return None
    valor = str(valor).strip()
    if len(valor) > 100:
        raise ErrorModulo("Clave de operación: admite como máximo 100 caracteres", "clave_operacion")
    return valor


def _motivo(data, obligatorio=False):
    valor = data.get("motivo", "")
    if not valor:
        valor = data.get("justificativo_baja", "")
    if valor is None:
        valor = ""
    if not isinstance(valor, str):
        raise ErrorModulo("Motivo: debe ser texto", "motivo")
    motivo = valor.strip()
    if len(motivo) > MAX_MOTIVO:
        raise ErrorModulo(f"Motivo: admite como máximo {MAX_MOTIVO} caracteres", "motivo")
    if obligatorio and not motivo:
        raise ErrorModulo("Motivo: es obligatorio para cambiar la estación", "motivo")
    return motivo or None


def normalizar_codigo(valor, campo="codigo", obligatorio=True, excluir_id=None):
    """Valida el código y su unicidad (la identidad del activo)."""
    if valor is None or (isinstance(valor, str) and not valor.strip()):
        if obligatorio:
            raise ErrorModulo("Código: es obligatorio", campo)
        return None
    if not isinstance(valor, str):
        raise ErrorModulo("Código: debe ser texto", campo)
    codigo = re.sub(r"\s+", "-", valor.strip().upper())
    if not CODIGO_RE.fullmatch(codigo):
        raise ErrorModulo(
            "Código: usa de 2 a 50 caracteres, letras, números, guiones, puntos o barras",
            campo,
        )
    repetido = Recurso.query.filter(func.upper(Recurso.codigo) == codigo).first()
    if repetido is not None and repetido.id_recurso != excluir_id:
        raise ErrorModulo("Código: ya existe un recurso con ese código", campo)
    return codigo


def generar_codigo(tipo_recurso, excluir_id=None):
    """Genera PREFIJO-NNNN reutilizando huecos y evitando colisiones."""
    prefijo = PREFIJOS.get(str(tipo_recurso).lower(), "REC")
    filas = db.session.query(Recurso.id_recurso, Recurso.codigo).all()
    usados = {
        codigo.upper()
        for id_recurso, codigo in filas
        if codigo and id_recurso != excluir_id
    }
    numeros = []
    for codigo in usados:
        coincidencia = SUFIX_RE.fullmatch(codigo)
        if coincidencia and coincidencia.group(1) == prefijo:
            numeros.append(int(coincidencia.group(2)))
    siguiente = max(numeros, default=0) + 1
    while f"{prefijo}-{siguiente:04d}" in usados:
        siguiente += 1
    return f"{prefijo}-{siguiente:04d}"


def listar_catalogo(tipo_recurso=None, solo_activos=True):
    exigir_modelo("Catálogo de recursos")
    consulta = CatalogoRecurso.query
    if tipo_recurso:
        consulta = consulta.filter(
            func.lower(CatalogoRecurso.tipo_recurso) == str(tipo_recurso).strip().lower()
        )
    if solo_activos:
        consulta = consulta.filter(CatalogoRecurso.activo.is_(True))
    catalogos = consulta.order_by(CatalogoRecurso.nombre_canonico).all()
    return [
        {
            "id_catalogo": item.id_catalogo,
            "nombre_canonico": item.nombre_canonico,
            "tipo_recurso": item.tipo_recurso,
            "unidad_medida": item.unidad_medida,
            "descripcion": item.descripcion,
            "activo": bool(item.activo),
        }
        for item in catalogos
    ]


def resolver_catalogo(data, tipo_recurso=None):
    """Reutiliza el catálogo; solo crea uno nuevo si no existe el nombre."""
    exigir_modelo("Catálogo de recursos")
    id_catalogo = data.get("id_catalogo")
    if id_catalogo not in (None, "", "__nuevo__"):
        try:
            id_catalogo = int(id_catalogo)
        except (TypeError, ValueError):
            raise ErrorModulo("Catálogo: selecciona una opción válida", "id_catalogo")
        catalogo = db.session.get(CatalogoRecurso, id_catalogo)
        if catalogo is None:
            raise ErrorModulo("Catálogo: la opción seleccionada no existe", "id_catalogo")
        return catalogo

    nombre = data.get("nombre_canonico") or data.get("nombre")
    nombre = texto({"nombre": nombre}, "nombre", "Nombre canónico", 100) if nombre else None
    if not nombre:
        raise ErrorModulo("Catálogo: selecciona el tipo de recurso", "id_catalogo")
    existente = CatalogoRecurso.query.filter(
        func.lower(func.trim(CatalogoRecurso.nombre_canonico)) == nombre.lower()
    ).first()
    if existente is not None:
        return existente
    if tipo_recurso not in TIPOS_RECURSO:
        raise ErrorModulo(
            "Tipo de recurso: elige equipo, herramienta o insumo", "tipo_recurso"
        )
    catalogo = CatalogoRecurso(
        nombre_canonico=nombre,
        tipo_recurso=tipo_recurso,
        unidad_medida=_opcional(data, "unidad_medida", "Unidad de medida", 30),
        descripcion=_opcional(data, "descripcion", "Descripción", 500),
        activo=True,
    )
    db.session.add(catalogo)
    db.session.flush()
    return catalogo


def _opcional(data, campo, etiqueta, maximo):
    valor = data.get(campo, "")
    if valor is None:
        return None
    if not isinstance(valor, str):
        raise ErrorModulo(f"{etiqueta}: debe ser texto", campo)
    valor = valor.strip()
    if len(valor) > maximo:
        raise ErrorModulo(f"{etiqueta}: admite como máximo {maximo} caracteres", campo)
    return valor or None


def aplicar_identidad_recurso(registro, data, creando=False):
    """Aplica catálogo, nombre canónico y código a un recurso antes de guardar."""
    exigir_modelo("Identidad de recursos")
    usa_catalogo = any(
        clave in data for clave in ("id_catalogo", "nombre", "nombre_canonico")
    )
    if usa_catalogo:
        catalogo = resolver_catalogo(data, data.get("tipo_recurso") or registro.tipo_recurso)
        registro.id_catalogo = catalogo.id_catalogo
        registro.nombre = catalogo.nombre_canonico
        registro.tipo_recurso = catalogo.tipo_recurso
    elif creando:
        raise ErrorModulo("Catálogo: selecciona el tipo de recurso", "id_catalogo")

    if registro.tipo_recurso not in TIPOS_RECURSO:
        raise ErrorModulo(
            "Tipo de recurso: elige equipo, herramienta o insumo", "tipo_recurso"
        )

    if "codigo" in data or creando:
        codigo = data.get("codigo")
        if codigo in (None, ""):
            codigo = generar_codigo(registro.tipo_recurso, registro.id_recurso)
        registro.codigo = normalizar_codigo(
            codigo, "codigo", obligatorio=True, excluir_id=registro.id_recurso
        )
    return registro


def _cerrar_vigente(categoria, id_activo, ahora):
    anterior = (
        AsignacionActivo.query.filter(
            AsignacionActivo.categoria == categoria,
            AsignacionActivo.id_activo == id_activo,
            AsignacionActivo.fecha_hasta.is_(None),
        )
        .order_by(AsignacionActivo.fecha_desde.desc())
        .first()
    )
    if anterior is not None:
        anterior.fecha_hasta = ahora
    return anterior


def _registrar_movimiento(
    registro,
    tipo_movimiento,
    id_origen,
    id_destino,
    cantidad,
    motivo,
    id_persona,
    clave,
    id_lote_origen=None,
    id_lote_destino=None,
):
    movimiento = MovimientoInventario(
        id_recurso=registro.id_recurso,
        tipo_movimiento=tipo_movimiento,
        id_lote_origen=id_lote_origen,
        id_lote_destino=id_lote_destino,
        cantidad=max(1, int(cantidad or 1)),
        id_estacion_origen=id_origen,
        id_estacion_destino=id_destino,
        motivo=motivo,
        registrado_por=id_persona,
        clave_operacion=clave,
        fecha_movimiento=_ahora(),
    )
    db.session.add(movimiento)
    return movimiento


def mover_sin_commit(
    registro,
    categoria,
    id_destino,
    usuario=None,
    motivo=None,
    clave=None,
    tipo_movimiento=None,
    cantidad_movimiento=None,
    id_lote_origen=None,
    id_lote_destino=None,
    actualizar_estado=False,
    ahora=None,
):
    """Cierra la asignación vigente, abre la nueva y actualiza la ubicación actual."""
    exigir_modelo("Asignación de activos")
    ahora = ahora or _ahora()
    anterior = _cerrar_vigente(categoria, _id_activo(registro, categoria), ahora)
    registro.id_estacion = id_destino
    if actualizar_estado:
        registro.estado = "DISPONIBLE"
        registro.motivo_estado = motivo or None
        esquema_compat.escribir_extras(
            registro,
            {
                "fecha_baja": None,
                "tipo_baja": None,
                "justificativo_baja": motivo,
                "fecha_reactivacion": None,
                "id_estacion_reasignada": id_destino,
            },
        )
        for campo, valor in {
            "fecha_baja": None,
            "tipo_baja": None,
            "justificativo_baja": motivo,
            "fecha_reactivacion": None,
            "id_estacion_reasignada": id_destino,
        }.items():
            setattr(registro, campo, valor)

    asignacion = AsignacionActivo(
        categoria=categoria,
        id_activo=_id_activo(registro, categoria),
        id_estacion=id_destino,
        fecha_desde=ahora,
        registrado_por=_id_persona(usuario),
        motivo=motivo,
        clave_operacion=clave,
    )
    db.session.add(asignacion)

    if categoria == "RECURSO" and tipo_movimiento:
        _registrar_movimiento(
            registro,
            tipo_movimiento,
            anterior.id_estacion if anterior is not None else None,
            id_destino,
            cantidad_movimiento or registro.cantidad,
            motivo,
            _id_persona(usuario),
            clave,
            id_lote_origen=id_lote_origen,
            id_lote_destino=id_lote_destino,
        )
    return anterior, asignacion


def registrar_asignacion_inicial(
    registro, categoria, id_estacion, usuario=None, motivo=None, clave=None
):
    """Da de alta la primera asignación vigente al crear un activo con estación."""
    return mover_sin_commit(
        registro,
        categoria,
        id_estacion,
        usuario=usuario,
        motivo=motivo,
        clave=clave,
        tipo_movimiento="ASIGNACION" if categoria == "RECURSO" else None,
        id_lote_destino=registro.id_recurso if categoria == "RECURSO" else None,
    )


def registrar_cambio_estacion(
    registro, categoria, id_estacion, usuario=None, motivo=None, clave=None,
    tipo_movimiento="REASIGNACION", actualizar_estado=False
):
    """Cambia la estación de un activo existente dejando constancia."""
    return mover_sin_commit(
        registro,
        categoria,
        id_estacion,
        usuario=usuario,
        motivo=motivo,
        clave=clave,
        tipo_movimiento=tipo_movimiento if categoria == "RECURSO" else None,
        actualizar_estado=actualizar_estado,
    )


def _estacion_destino(data, obligatoria=True):
    valor = data.get("id_estacion")
    if valor in (None, ""):
        valor = data.get("id_estacion_destino")
    if valor in (None, ""):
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
    if estacion.estado == "DE_BAJA":
        raise ErrorModulo(
            "Estación: la estación seleccionada está dada de baja", "id_estacion"
        )
    return estacion


def _esta_de_baja(registro, categoria):
    if getattr(registro, "fecha_baja", None) is not None:
        return True
    if getattr(registro, "estado", None) == "DE_BAJA":
        return True
    ids = esquema_compat.ids_con_baja(
        "unidades" if categoria == "UNIDAD" else "recursos",
        [_id_activo(registro, categoria)],
    )
    return _id_activo(registro, categoria) in ids


def _asignacion_a_dict(asignacion):
    estacion = (
        db.session.get(Estacion, asignacion.id_estacion)
        if asignacion.id_estacion is not None
        else None
    )
    return {
        "id_asignacion": asignacion.id_asignacion,
        "categoria": asignacion.categoria,
        "id_activo": asignacion.id_activo,
        "id_estacion": asignacion.id_estacion,
        "estacion": estacion.nombre if estacion is not None else "Sin asignar",
        "sin_asignar": asignacion.id_estacion is None,
        "fecha_desde": asignacion.fecha_desde.isoformat() if asignacion.fecha_desde else None,
        "fecha_hasta": asignacion.fecha_hasta.isoformat() if asignacion.fecha_hasta else None,
        "vigente": asignacion.fecha_hasta is None,
        "motivo": asignacion.motivo,
        "registrado_por": asignacion.registrado_por,
        "clave_operacion": asignacion.clave_operacion,
    }


def historial_asignaciones(tipo, id_registro):
    exigir_modelo("Historial de asignaciones")
    categoria, modelo = _modelo(tipo)
    registro = _registro(categoria, modelo, id_registro)
    filas = (
        AsignacionActivo.query.filter(
            AsignacionActivo.categoria == categoria,
            AsignacionActivo.id_activo == _id_activo(registro, categoria),
        )
        .order_by(AsignacionActivo.fecha_desde.desc())
        .all()
    )
    return [_asignacion_a_dict(fila) for fila in filas]


def asignar_activo(tipo, id_registro, datos, usuario=None, permitir_auto=False):
    """Endpoint único de asignación/reasignación, con idempotencia opcional."""
    exigir_modelo("Asignación de activos")
    if not isinstance(datos, dict):
        raise ErrorModulo("Los datos de la asignación no son válidos")
    categoria, modelo = _modelo(tipo)
    registro = _registro(categoria, modelo, id_registro)
    if _esta_de_baja(registro, categoria):
        raise ErrorModulo(
            "El activo está dado de baja; reactívalo antes de asignarlo", "estado", codigo=409
        )

    clave = _clave_operacion(datos)
    if clave:
        repetida = AsignacionActivo.query.filter_by(clave_operacion=clave).first()
        if repetida is not None:
            resultado = {
                "idempotente": True,
                "asignacion": _asignacion_a_dict(repetida),
            }
            from app.services.recursos_service import _serializar

            resultado["registro"] = _serializar(
                db.session.get(modelo, id_registro), categoria.lower()
            )
            return resultado

    origen_id = registro.id_estacion
    destino = None
    distancia = None
    if permitir_auto and datos.get("id_estacion") in (None, ""):
        from app.services.estaciones_service import estaciones_cercanas

        if origen_id is None:
            raise ErrorModulo(
                "El registro no tiene estación: elige una estación de destino", "id_estacion"
            )
        candidatas = estaciones_cercanas(origen_id)
        if not candidatas:
            raise ErrorModulo(
                "No hay estaciones activas con unidades disponibles para reasignar",
                "id_estacion",
                codigo=409,
            )
        distancia = candidatas[0].get("distancia_km")
        datos = {**datos, "id_estacion": candidatas[0]["id_estacion"]}
    destino = _estacion_destino(datos)

    cambio = origen_id is not None and origen_id != destino.id_estacion
    motivo = _motivo(datos, obligatorio=cambio)
    _, asignacion = registrar_cambio_estacion(
        registro,
        categoria,
        destino.id_estacion,
        usuario=usuario,
        motivo=motivo,
        clave=clave,
        actualizar_estado=bool(datos.get("reactivar")) or cambio,
    )
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo registrar la asignación. Intenta de nuevo", codigo=500)

    from app.services.recursos_service import _serializar

    resultado = {
        "mensaje": "Asignación registrada correctamente",
        "asignacion": _asignacion_a_dict(asignacion),
        "registro": _serializar(registro, categoria.lower(), destino),
        "reasignado_desde": (
            estacion_origen.nombre
            if (estacion_origen := db.session.get(Estacion, origen_id)) is not None
            else None
        ),
    }
    if distancia is not None:
        resultado["distancia_km"] = distancia
    return resultado


def mover_parte_recurso(id_recurso, datos, usuario=None):
    """Traslada parte de un lote: crea lote destino con código nuevo y auditoría."""
    exigir_modelo("Traslado parcial de insumos")
    if not isinstance(datos, dict):
        raise ErrorModulo("Los datos del traslado no son válidos")
    origen = db.session.get(Recurso, id_recurso)
    if origen is None:
        raise ErrorModulo("El recurso no existe", codigo=404)
    if getattr(origen, "fecha_baja", None) is not None or origen.estado == "DE_BAJA":
        raise ErrorModulo("El lote está dado de baja", "estado", codigo=409)
    if not (origen.tipo_recurso == "insumo" or (origen.cantidad or 0) > 1):
        raise ErrorModulo(
            "Este recurso es un objeto individual: asígnalo completo desde Asignar estación",
            "cantidad",
            codigo=409,
        )

    cantidad = datos.get("cantidad")
    try:
        cantidad = int(cantidad)
    except (TypeError, ValueError):
        raise ErrorModulo("Cantidad: debe ser un entero mayor que 0", "cantidad")
    if cantidad <= 0:
        raise ErrorModulo("Cantidad: debe ser mayor que 0", "cantidad")
    if cantidad > origen.cantidad:
        raise ErrorModulo(
            f"Cantidad: el lote de origen solo tiene {origen.cantidad} unidades", "cantidad"
        )

    destino = _estacion_destino(datos)
    if origen.id_estacion == destino.id_estacion:
        raise ErrorModulo(
            "Estación: elige una estación distinta de la actual", "id_estacion"
        )
    motivo = _motivo(datos, obligatorio=True)
    clave = _clave_operacion(datos)
    if clave:
        repetida = MovimientoInventario.query.filter_by(clave_operacion=clave).first()
        if repetida is not None:
            return {
                "idempotente": True,
                "movimiento": _movimiento_a_dict(repetida),
            }

    esquema_compat.cargar_extras(Recurso, [origen])
    destino_lote = Recurso(
        codigo=generar_codigo(origen.tipo_recurso),
        id_catalogo=origen.id_catalogo,
        nombre=origen.nombre,
        tipo_recurso=origen.tipo_recurso,
        cantidad=cantidad,
        estado="DISPONIBLE",
        motivo_estado=None,
        id_estacion=destino.id_estacion,
        id_administrador=origen.id_administrador,
    )
    db.session.add(destino_lote)
    db.session.flush()
    destino_lote.codigo = normalizar_codigo(
        generar_codigo(origen.tipo_recurso, destino_lote.id_recurso),
        "codigo",
        excluir_id=destino_lote.id_recurso,
    )
    esquema_compat.escribir_extras(
        destino_lote,
        {
            "descripcion": getattr(origen, "descripcion", None),
            "unidad_medida": getattr(origen, "unidad_medida", None),
        },
    )

    origen.cantidad -= cantidad
    if origen.cantidad == 0:
        origen.estado = "AGOTADO"
        origen.motivo_estado = motivo
    origen.updated_at = _ahora()

    _, asignacion = mover_sin_commit(
        destino_lote,
        "RECURSO",
        destino.id_estacion,
        usuario=usuario,
        motivo=motivo,
        clave=None,
    )
    movimiento = _registrar_movimiento(
        origen,
        "TRASLADO_PARCIAL",
        origen.id_estacion,
        destino.id_estacion,
        cantidad,
        motivo,
        _id_persona(usuario),
        clave,
        id_lote_origen=origen.id_recurso,
        id_lote_destino=destino_lote.id_recurso,
    )
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo completar el traslado parcial", codigo=500)

    from app.services.recursos_service import _serializar

    return {
        "mensaje": "Traslado parcial registrado correctamente",
        "origen": _serializar(origen, "recurso"),
        "destino": _serializar(destino_lote, "recurso", destino),
        "asignacion": _asignacion_a_dict(asignacion),
        "movimiento": _movimiento_a_dict(movimiento),
    }


def _movimiento_a_dict(movimiento):
    def nombre(id_estacion):
        if id_estacion is None:
            return "Sin asignar"
        estacion = db.session.get(Estacion, id_estacion)
        return estacion.nombre if estacion is not None else None

    return {
        "id_movimiento": movimiento.id_movimiento,
        "tipo_movimiento": movimiento.tipo_movimiento,
        "id_recurso": movimiento.id_recurso,
        "id_lote_origen": movimiento.id_lote_origen,
        "id_lote_destino": movimiento.id_lote_destino,
        "cantidad": movimiento.cantidad,
        "origen": nombre(movimiento.id_estacion_origen),
        "destino": nombre(movimiento.id_estacion_destino),
        "motivo": movimiento.motivo,
        "fecha_movimiento": (
            movimiento.fecha_movimiento.isoformat() if movimiento.fecha_movimiento else None
        ),
    }


def movimientos_recurso(id_recurso):
    exigir_modelo("Movimientos de inventario")
    if db.session.get(Recurso, id_recurso) is None:
        raise ErrorModulo("El recurso no existe", codigo=404)
    filas = (
        MovimientoInventario.query.filter(
            (MovimientoInventario.id_recurso == id_recurso)
            | (MovimientoInventario.id_lote_origen == id_recurso)
            | (MovimientoInventario.id_lote_destino == id_recurso)
        )
        .order_by(MovimientoInventario.fecha_movimiento.desc())
        .all()
    )
    return [_movimiento_a_dict(fila) for fila in filas]


def registrar_ajuste_cantidad(
    recurso, cantidad_anterior, cantidad_nueva, motivo, usuario, clave=None
):
    """Deja constancia de los ajustes de stock hechos desde la ficha de estación."""
    exigir_modelo("Ajustes de inventario")
    delta = abs(int(cantidad_nueva) - int(cantidad_anterior))
    if delta == 0:
        return None
    return _registrar_movimiento(
        recurso,
        "AJUSTE",
        recurso.id_estacion,
        recurso.id_estacion,
        delta,
        motivo or "Ajuste de inventario desde la ficha de la estación",
        _id_persona(usuario),
        clave,
    )


def _cantidad_segura(valor):
    try:
        return max(0, int(valor or 0))
    except (TypeError, ValueError):
        return 0


def stock_por_estacion(id_estacion):
    """Existencias agrupadas por catálogo; los códigos quedan como trazabilidad."""
    exigir_modelo("Stock de la estación")
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación: no existe", "id_estacion", codigo=404)

    registros = Recurso.query.filter_by(id_estacion=id_estacion).all()
    esquema_compat.cargar_extras(Recurso, registros)

    filas = []
    por_clave = {}
    for catalogo in listar_catalogo():
        fila = {
            "id_catalogo": catalogo["id_catalogo"],
            "nombre": catalogo["nombre_canonico"],
            "tipo_recurso": catalogo["tipo_recurso"],
            "unidad_medida": catalogo["unidad_medida"],
            "descripcion": catalogo["descripcion"],
            "cantidad": 0,
            "registros": 0,
        }
        clave = ("catalogo", catalogo["id_catalogo"])
        por_clave[clave] = fila
        filas.append(fila)

    for registro in registros:
        if _esta_de_baja(registro, "RECURSO"):
            continue
        if registro.id_catalogo is not None and (
            "catalogo", registro.id_catalogo
        ) in por_clave:
            clave = ("catalogo", registro.id_catalogo)
        else:
            clave = (
                "libre",
                str(registro.tipo_recurso or "").lower(),
                (registro.nombre or "").strip().lower(),
            )
            if clave not in por_clave:
                fila = {
                    "id_catalogo": None,
                    "nombre": registro.nombre,
                    "tipo_recurso": registro.tipo_recurso,
                    "unidad_medida": getattr(registro, "unidad_medida", None),
                    "descripcion": getattr(registro, "descripcion", None),
                    "cantidad": 0,
                    "registros": 0,
                }
                por_clave[clave] = fila
                filas.append(fila)
        fila = por_clave[clave]
        fila["cantidad"] += _cantidad_segura(registro.cantidad)
        fila["registros"] += 1

    filas.sort(key=lambda fila: (fila["cantidad"] == 0, fila["nombre"].lower()))
    return filas


def inventario_por_recurso():
    """Inventario consolidado: cada recurso y las estaciones donde está.

    Es la vista inversa de `stock_por_estacion`: sirve para responder
    «¿en qué estación está este recurso?» sin recorrer estación por estación.
    """
    exigir_modelo("Inventario por recurso")
    registros = Recurso.query.order_by(Recurso.nombre, Recurso.id_recurso).all()
    esquema_compat.cargar_extras(Recurso, registros)
    ids = [registro.id_recurso for registro in registros]
    bajas = esquema_compat.ids_con_baja("recursos", ids) if ids else set()
    estaciones = {estacion.id_estacion: estacion for estacion in Estacion.query.all()}

    grupos = {}
    for registro in registros:
        if getattr(registro, "fecha_baja", None) is not None:
            continue
        if registro.estado == "DE_BAJA" or registro.id_recurso in bajas:
            continue
        cantidad = _cantidad_segura(registro.cantidad)
        if cantidad <= 0:
            continue

        nombre = (registro.nombre or "").strip() or "Sin nombre"
        if registro.id_catalogo is not None:
            clave = ("catalogo", registro.id_catalogo)
        else:
            clave = (
                "libre",
                str(registro.tipo_recurso or "").lower(),
                nombre.lower(),
            )

        grupo = grupos.get(clave)
        if grupo is None:
            grupo = {
                "id_catalogo": registro.id_catalogo,
                "nombre": nombre,
                "tipo_recurso": registro.tipo_recurso,
                "unidad_medida": None,
                "total": 0,
                "sin_asignar": 0,
                "estaciones": {},
                "codigos": [],
            }
            grupos[clave] = grupo
        if not grupo["unidad_medida"]:
            grupo["unidad_medida"] = getattr(registro, "unidad_medida", None)

        grupo["total"] += cantidad
        if registro.codigo:
            grupo["codigos"].append(registro.codigo)

        if registro.id_estacion is None:
            grupo["sin_asignar"] += cantidad
            continue

        estacion = estaciones.get(registro.id_estacion)
        detalle = grupo["estaciones"].get(registro.id_estacion)
        if detalle is None:
            detalle = {
                "id_estacion": registro.id_estacion,
                "nombre": estacion.nombre if estacion is not None else "Sin asignar",
                "cantidad": 0,
                "registros": 0,
                "codigos": [],
            }
            grupo["estaciones"][registro.id_estacion] = detalle
        detalle["cantidad"] += cantidad
        detalle["registros"] += 1
        if registro.codigo:
            detalle["codigos"].append(registro.codigo)

    recursos = []
    for grupo in grupos.values():
        grupo["estaciones"] = sorted(
            grupo["estaciones"].values(),
            key=lambda item: (-item["cantidad"], item["nombre"].lower()),
        )
        grupo["codigos"].sort()
        recursos.append(grupo)
    recursos.sort(key=lambda item: item["nombre"].lower())

    total_unidades = sum(item["total"] for item in recursos)
    sin_asignar = sum(item["sin_asignar"] for item in recursos)
    return {
        "recursos": recursos,
        "totales": {
            "tipos": len(recursos),
            "unidades": total_unidades,
            "asignados": total_unidades - sin_asignar,
            "sin_asignar": sin_asignar,
        },
    }


def _crear_registro_stock(catalogo, id_estacion, cantidad, usuario, motivo, clave):
    """Alta de un objeto/lote con código automático y auditoría de asignación."""
    # PostgreSQL exige el código en el propio INSERT: se genera antes de persistir.
    codigo = normalizar_codigo(generar_codigo(catalogo.tipo_recurso), "codigo")
    registro = Recurso(
        codigo=codigo,
        id_catalogo=catalogo.id_catalogo,
        nombre=catalogo.nombre_canonico,
        tipo_recurso=catalogo.tipo_recurso,
        cantidad=cantidad,
        estado="DISPONIBLE",
        motivo_estado=None,
        id_estacion=None,
        id_administrador=_id_persona(usuario),
    )
    try:
        db.session.add(registro)
        db.session.flush()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo(
            "No se pudo registrar el recurso con código automático", codigo=500
        )
    esquema_compat.escribir_extras(
        registro,
        {
            "descripcion": catalogo.descripcion,
            "unidad_medida": catalogo.unidad_medida,
        },
    )
    registrar_asignacion_inicial(
        registro,
        "RECURSO",
        id_estacion,
        usuario=usuario,
        motivo=motivo,
        clave=clave,
    )
    return registro


def ajustar_stock(id_estacion, datos, usuario=None):
    """Aplica +/− sobre el stock agrupado de una estación con auditoría."""
    exigir_modelo("Ajuste de stock")
    if not isinstance(datos, dict):
        raise ErrorModulo("Los datos del ajuste no son válidos")
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación: no existe", "id_estacion", codigo=404)
    if estacion.estado == "DE_BAJA":
        raise ErrorModulo(
            "Estación: está dada de baja; reactívala antes de ajustar el stock",
            "id_estacion",
            codigo=409,
        )

    try:
        id_catalogo = int(datos.get("id_catalogo"))
    except (TypeError, ValueError):
        raise ErrorModulo("Catálogo: selecciona un tipo de recurso", "id_catalogo")
    catalogo = db.session.get(CatalogoRecurso, id_catalogo)
    if catalogo is None or not catalogo.activo:
        raise ErrorModulo("Catálogo: el tipo seleccionado no está activo", "id_catalogo")

    try:
        delta = int(datos.get("delta"))
    except (TypeError, ValueError):
        raise ErrorModulo("Cantidad: usa los botones + o −", "delta")
    if delta == 0 or abs(delta) > 1000:
        raise ErrorModulo("Cantidad: el ajuste debe estar entre -1000 y 1000", "delta")
    if catalogo.tipo_recurso != "insumo" and abs(delta) != 1:
        raise ErrorModulo(
            "Cantidad: equipos y herramientas se ajustan de uno en uno", "delta"
        )

    motivo = _motivo(datos) or "Ajuste de stock desde la ficha de la estación"
    clave = _clave_operacion(datos)
    if clave:
        repetida = MovimientoInventario.query.filter_by(clave_operacion=clave).first()
        if repetida is not None:
            return {
                "idempotente": True,
                "mensaje": "El ajuste ya había sido registrado",
                "stock": stock_por_estacion(id_estacion),
                "item": next(
                    (
                        fila
                        for fila in stock_por_estacion(id_estacion)
                        if fila["id_catalogo"] == id_catalogo
                    ),
                    None,
                ),
                "movimiento": _movimiento_a_dict(repetida),
            }

    registros = Recurso.query.filter(
        Recurso.id_estacion == id_estacion,
        Recurso.id_catalogo == id_catalogo,
    ).all()
    esquema_compat.cargar_extras(Recurso, registros)
    activos = [
        registro for registro in registros if not _esta_de_baja(registro, "RECURSO")
    ]
    bajas = [registro for registro in registros if _esta_de_baja(registro, "RECURSO")]
    movimiento = None

    if delta > 0:
        if catalogo.tipo_recurso == "insumo":
            lote = next(
                (item for item in activos if _cantidad_segura(item.cantidad) > 0),
                None,
            )
            if lote is not None:
                anterior = _cantidad_segura(lote.cantidad)
                lote.cantidad = anterior + delta
                if lote.estado == "AGOTADO":
                    lote.estado = "DISPONIBLE"
                    lote.motivo_estado = motivo
                lote.updated_at = _ahora()
                movimiento = registrar_ajuste_cantidad(
                    lote, anterior, lote.cantidad, motivo, usuario, clave
                )
            else:
                registro = _crear_registro_stock(
                    catalogo, id_estacion, delta, usuario, motivo, clave
                )
        else:
            reactivable = sorted(bajas, key=lambda item: item.id_recurso, reverse=True)
            if reactivable:
                objeto = reactivable[0]
                anterior = _cantidad_segura(objeto.cantidad)
                objeto.cantidad = 1
                objeto.estado = "DISPONIBLE"
                objeto.motivo_estado = motivo
                objeto.updated_at = _ahora()
                esquema_compat.escribir_extras(
                    objeto,
                    {
                        "fecha_baja": None,
                        "tipo_baja": None,
                        "justificativo_baja": motivo,
                        "fecha_reactivacion": None,
                        "id_estacion_reasignada": None,
                    },
                )
                movimiento = _registrar_movimiento(
                    objeto,
                    "ALTA",
                    id_estacion,
                    id_estacion,
                    max(1, abs(1 - anterior)),
                    motivo,
                    _id_persona(usuario),
                    clave,
                )
            else:
                registro = _crear_registro_stock(
                    catalogo, id_estacion, 1, usuario, motivo, clave
                )
    else:
        if catalogo.tipo_recurso == "insumo":
            lotes = [
                item for item in activos if _cantidad_segura(item.cantidad) > 0
            ]
            if not lotes:
                raise ErrorModulo("No hay existencias para retirar", "cantidad", codigo=409)
            lote = sorted(lotes, key=lambda item: item.id_recurso, reverse=True)[0]
            anterior = _cantidad_segura(lote.cantidad)
            lote.cantidad = max(0, anterior + delta)
            if lote.cantidad == 0:
                lote.estado = "AGOTADO"
                lote.motivo_estado = motivo
            lote.updated_at = _ahora()
            movimiento = registrar_ajuste_cantidad(
                lote, anterior, lote.cantidad, motivo, usuario, clave
            )
        else:
            disponibles = [
                item
                for item in activos
                if item.estado == "DISPONIBLE" and _cantidad_segura(item.cantidad) > 0
            ]
            if not disponibles:
                raise ErrorModulo(
                    "No hay ejemplares disponibles para retirar", "cantidad", codigo=409
                )
            objeto = sorted(disponibles, key=lambda item: item.id_recurso, reverse=True)[0]
            objeto.estado = "DE_BAJA"
            objeto.motivo_estado = motivo
            objeto.updated_at = _ahora()
            esquema_compat.escribir_extras(
                objeto,
                {
                    "fecha_baja": _ahora(),
                    "tipo_baja": "TEMPORAL",
                    "justificativo_baja": motivo,
                    "fecha_reactivacion": None,
                    "id_estacion_reasignada": None,
                },
            )
            movimiento = _registrar_movimiento(
                objeto,
                "BAJA",
                id_estacion,
                id_estacion,
                1,
                motivo,
                _id_persona(usuario),
                clave,
            )

    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo ajustar el stock. Intenta de nuevo", codigo=500)

    stock = stock_por_estacion(id_estacion)
    return {
        "mensaje": "Stock actualizado correctamente",
        "stock": stock,
        "item": next(
            (fila for fila in stock if fila["id_catalogo"] == id_catalogo), None
        ),
        "movimiento": _movimiento_a_dict(movimiento) if movimiento is not None else None,
    }


def reasignar_activos_por_baja_estacion(id_estacion, justificativo, usuario=None):
    """Al dar de baja una estación: reasigna activos o los deja en 'Sin asignar'."""
    exigir_modelo("Baja de estación con activos")
    origen = db.session.get(Estacion, id_estacion)
    if origen is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)

    from app.services.estaciones_service import estaciones_cercanas

    candidatas = estaciones_cercanas(id_estacion)
    destino_id = candidatas[0]["id_estacion"] if candidatas else None
    motivo = justificativo or "Estación dada de baja"
    ahora = _ahora()

    unidades = Unidad.query.filter_by(id_estacion=id_estacion).all()
    recursos = Recurso.query.filter_by(id_estacion=id_estacion).all()
    bajas_unidades = esquema_compat.ids_con_baja(
        "unidades", [unidad.id_unidad for unidad in unidades]
    )
    bajas_recursos = esquema_compat.ids_con_baja(
        "recursos", [recurso.id_recurso for recurso in recursos]
    )

    reasignados = []
    sin_asignar = []
    for categoria, lista, bajas in (
        ("UNIDAD", unidades, bajas_unidades),
        ("RECURSO", recursos, bajas_recursos),
    ):
        for registro in lista:
            id_activo = _id_activo(registro, categoria)
            if getattr(registro, "fecha_baja", None) is not None or id_activo in bajas:
                continue
            if getattr(registro, "estado", None) in ("DE_BAJA", "FUERA_DE_SERVICIO"):
                continue
            anterior, _ = mover_sin_commit(
                registro,
                categoria,
                destino_id,
                usuario=usuario,
                motivo=motivo,
                tipo_movimiento="REASIGNACION" if categoria == "RECURSO" else None,
                ahora=ahora,
            )
            identificador = (
                registro.codigo if categoria == "UNIDAD" else getattr(registro, "codigo", None)
            ) or getattr(registro, "nombre", None) or f"{categoria}-{id_activo}"
            if destino_id is None:
                sin_asignar.append(identificador)
            else:
                reasignados.append(identificador)

    return {
        "destino": destino_id,
        "destino_nombre": candidatas[0]["nombre"] if candidatas else None,
        "reasignados": len(reasignados),
        "detalle_reasignados": reasignados,
        "sin_asignar": len(sin_asignar),
        "detalle_sin_asignar": sin_asignar,
        "motivo": motivo,
    }
