"""Compatibilidad con la migración aditiva 009 sin ejecutarla automáticamente.

El código de la revisión debe seguir funcionando en la base actual de Neon, que
solo tiene 001-008. Por eso el modelo ORM no mapea las columnas nuevas: se leen
y se escriben con SQL dinámico únicamente cuando existen. Si no existen, las
funciones que dependen de ellas devuelven un error 503 claro en lugar de romper
los listados y las altas existentes.
"""

from flask import current_app, has_app_context
from sqlalchemy import bindparam, inspect, text

from app.config.database import db
from app.utils.errores import ErrorEsquema

# Columnas agregadas por 009 (008 ya estaba aplicada: estado, motivo_baja, fecha_baja).
COLUMNAS = {
    "estaciones": {
        "telefono2", "telefono3", "responsable", "id_operador", "id_bombero",
        "latitud", "longitud", "sector", "sector_anterior", "justificativo_baja",
        "tipo_baja", "fecha_reactivacion",
    },
    "unidades": {
        "descripcion", "unidad_medida", "justificativo_baja", "tipo_baja",
        "fecha_baja", "fecha_reactivacion", "id_estacion_reasignada",
    },
    "recursos": {
        "descripcion", "unidad_medida", "justificativo_baja", "tipo_baja",
        "fecha_baja", "fecha_reactivacion", "id_estacion_reasignada",
    },
}

TABLAS = {
    "historial_bajas",
    "movimientos_sector",
    "llamadas_estacion",
    "estacion_incidentes",
    "alerta_brigadas",
    "alerta_zonas",
}

_estado = {"listo": False, "tablas": set(), "columnas": {}}


def _cargar():
    inspector = inspect(db.engine)
    tablas = set(inspector.get_table_names())
    _estado["tablas"] = tablas
    columnas = {}
    for tabla in COLUMNAS:
        columnas[tabla] = (
            {fila["name"] for fila in inspector.get_columns(tabla)}
            if tabla in tablas
            else set()
        )
    _estado["columnas"] = columnas
    _estado["listo"] = True


def inicializar(app=None):
    """Cachea el esquema una vez por proceso. No crea ni modifica tablas."""
    contexto = app.app_context() if app is not None else None
    if contexto:
        contexto.push()
    try:
        _cargar()
    except Exception:
        # Si la base no responde, las peticiones seguirán fallando por su causa;
        # no queremos impedir que la aplicación arranque por este chequeo.
        _estado.update({"listo": True, "tablas": set(), "columnas": {}})
    finally:
        if contexto:
            contexto.pop()


def _asegurar():
    if not _estado["listo"]:
        if has_app_context():
            inicializar()
        else:
            _estado["listo"] = True


def tiene_tabla(tabla):
    _asegurar()
    return tabla in _estado["tablas"]


def tiene(tabla, columna):
    _asegurar()
    return columna in _estado["columnas"].get(tabla, set())


def disponibles(tabla):
    _asegurar()
    return set(COLUMNAS.get(tabla, set())) & _estado["columnas"].get(tabla, set())


def _pk(modelo):
    return modelo.__mapper__.primary_key[0].key


def cargar_extras(modelo, objetos):
    """Carga en cada objeto las columnas de 009 que realmente existen."""
    objetos = [objeto for objeto in objetos if objeto is not None]
    if not objetos:
        return
    tabla = modelo.__tablename__
    columnas = sorted(disponibles(tabla))
    if columnas:
        pk = _pk(modelo)
        ids = [getattr(objeto, pk) for objeto in objetos]
        consulta = text(
            f"SELECT {pk}, {', '.join(columnas)} FROM {tabla} "
            f"WHERE {pk} IN :ids"
        ).bindparams(bindparam("ids", expanding=True))
        filas = db.session.execute(consulta, {"ids": ids}).mappings().all()
        por_id = {fila[pk]: dict(fila) for fila in filas}
        for objeto in objetos:
            datos = por_id.get(getattr(objeto, pk), {})
            for columna in columnas:
                setattr(objeto, columna, datos.get(columna))
    if tabla == "estaciones":
        _cargar_nombres_personas(objetos)


def _cargar_nombres_personas(estaciones):
    if not (tiene("estaciones", "id_operador") or tiene("estaciones", "id_bombero")):
        return
    ids = set()
    for estacion in estaciones:
        for campo in ("id_operador", "id_bombero"):
            valor = getattr(estacion, campo, None)
            if valor is not None:
                ids.add(int(valor))
    if not ids:
        return
    consulta = text(
        "SELECT id_persona, nombres, apellidos FROM personas WHERE id_persona IN :ids"
    ).bindparams(bindparam("ids", expanding=True))
    filas = db.session.execute(consulta, {"ids": list(ids)}).mappings().all()
    nombres = {
        fila["id_persona"]: f"{fila['nombres']} {fila['apellidos']}".strip()
        for fila in filas
    }
    for estacion in estaciones:
        id_operador = getattr(estacion, "id_operador", None)
        id_bombero = getattr(estacion, "id_bombero", None)
        estacion.operador = nombres.get(int(id_operador)) if id_operador is not None else None
        estacion.bombero = nombres.get(int(id_bombero)) if id_bombero is not None else None


def escribir_extras(objeto, valores):
    """Actualiza solo las columnas de 009 que existen. Devuelve True si escribió."""
    tabla = objeto.__tablename__
    columnas = [
        columna for columna in valores
        if columna in COLUMNAS.get(tabla, set()) and tiene(tabla, columna)
    ]
    if not columnas:
        return False
    pk = _pk(objeto.__class__)
    asignaciones = ", ".join(f"{columna} = :{columna}" for columna in columnas)
    consulta = text(
        f"UPDATE {tabla} SET {asignaciones} WHERE {pk} = :__pk"
    )
    parametros = {columna: valores[columna] for columna in columnas}
    parametros["__pk"] = getattr(objeto, pk)
    db.session.execute(consulta, parametros)
    for columna in columnas:
        setattr(objeto, columna, valores[columna])
    return True


def ids_con_baja(tabla, ids):
    """Ids con fecha_baja, o conjunto vacío si la columna todavía no existe."""
    if not ids or not tiene(tabla, "fecha_baja"):
        return set()
    pk = "id_unidad" if tabla == "unidades" else "id_recurso"
    consulta = text(
        f"SELECT {pk} FROM {tabla} WHERE {pk} IN :ids AND fecha_baja IS NOT NULL"
    ).bindparams(bindparam("ids", expanding=True))
    return {fila[0] for fila in db.session.execute(consulta, {"ids": list(ids)}).all()}


def exigir_tabla(tabla, etiqueta):
    _asegurar()
    if tabla not in _estado["tablas"]:
        raise ErrorEsquema(etiqueta)


def exigir_columna(tabla, columna, etiqueta):
    if not tiene(tabla, columna):
        raise ErrorEsquema(etiqueta)
