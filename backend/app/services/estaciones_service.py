"""Reglas de negocio de estaciones y consulta de infraestructura.

Incluye la revisión de recursos: tres teléfonos, responsables, coordenadas
exactas, descripción/unidad de medida, baja lógica con justificativo y fechas,
histórico de bajas, llamadas, sectores y reasignación por proximidad.
"""

import base64
import math
import re
import unicodedata
from datetime import date, datetime, timezone

from sqlalchemy import or_
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import defer

from app.config.database import db
from app.models.estacion import Estacion, Recurso, Unidad
from app.utils import esquema_compat
from app.utils.errores import ErrorModulo
from app.models.gestion_recursos import (
    EstacionIncidente,
    LlamadaEstacion,
    MovimientoSector,
    RegistroBaja,
)
from app.models.incidente import Incidente
from app.models.incidente_brigada import IncidenteBrigada
from app.models.referencias import BrigadaRef
from app.models.usuario import Persona, Usuario
from app.views.recursos_view import (
    estacion_a_dict,
    recurso_a_dict,
    unidad_a_dict,
)

TELEFONO_RE = re.compile(r"^[0-9()+\-\s]{7,20}$")
MIN_DIGITOS_TELEFONO = 7
MAX_DIGITOS_TELEFONO = 8
FOTO_RE = re.compile(
    r"^data:image/(?P<tipo>png|jpe?g|webp|gif);base64,(?P<datos>[A-Za-z0-9+/]+={0,2})$",
    re.I,
)
# Las altas se comprimen en el navegador; el límite evita volver a llenar el TOAST.
FOTO_ALTA_RE = re.compile(
    r"^data:image/(?:png|jpe?g|webp);base64,(?P<datos>[A-Za-z0-9+/]+={0,2})$", re.I
)
MAX_FOTO_BYTES = 700_000

# Valores exactos de los CHECK de la base de datos (no etiquetas de la UI).
ESTADOS_UNIDAD = ("DISPONIBLE", "EN_MISION", "MANTENIMIENTO", "FUERA_DE_SERVICIO")
ESTADOS_RECURSO = (
    "DISPONIBLE",
    "EN_USO",
    "AGOTADO",
    "DANADO",
    "MANTENIMIENTO",
    "DE_BAJA",
)
ESTADOS_CON_MOTIVO = ("MANTENIMIENTO", "FUERA_DE_SERVICIO", "DE_BAJA", "DANADO")
# La baja de estaciones NO elimina la fila: solo cambia este estado.
ESTADOS_ESTACION = ("ACTIVA", "DE_BAJA")
TIPOS_BAJA = ("TEMPORAL", "PERMANENTE")
TIPOS_RECURSO = ("equipo", "herramienta", "insumo")
RESULTADOS_LLAMADA = ("CONTACTADO", "SIN_RESPUESTA", "OCUPADO", "DERIVADO")


def texto(data, campo, etiqueta, maximo, obligatorio=True):
    valor = data.get(campo, "")
    if valor is None:
        valor = ""
    if not isinstance(valor, str):
        raise ErrorModulo(f"{etiqueta}: debe ser texto", campo)
    valor = valor.strip().upper()
    if obligatorio and not valor:
        raise ErrorModulo(f"{etiqueta}: es obligatorio", campo)
    if len(valor) > maximo:
        raise ErrorModulo(f"{etiqueta}: admite como máximo {maximo} caracteres", campo)
    return valor or None


def _texto_opcional(data, campo, etiqueta, maximo):
    return texto(data, campo, etiqueta, maximo, obligatorio=False)


def normalizar_estado(valor):
    """Acepta códigos de la BD y etiquetas escritas por el usuario."""
    if valor is None:
        raise ErrorModulo("Estado: es obligatorio", "estado")
    texto_plano = unicodedata.normalize("NFKD", str(valor)).encode("ascii", "ignore").decode()
    codigo = re.sub(r"[\s\-]+", "_", texto_plano.strip()).strip("_").upper()
    alias = {
        "EN_SERVICIO": "EN_MISION",
        "FUERA_DE_SERVICIO": "FUERA_DE_SERVICIO",
        "EN_MANTENIMIENTO": "MANTENIMIENTO",
    }
    codigo = alias.get(codigo, codigo)
    if codigo not in ESTADOS_UNIDAD + ESTADOS_RECURSO:
        raise ErrorModulo("Estado: no es un estado válido", "estado")
    return codigo


def normalizar_estado_estacion(valor):
    """Acepta el código de la BD y alias usados por la interfaz."""
    texto_plano = unicodedata.normalize("NFKD", str(valor)).encode("ascii", "ignore").decode()
    codigo = re.sub(r"[\s\-]+", "_", texto_plano.strip()).strip("_").upper()
    alias = {"ACTIVO": "ACTIVA", "INACTIVO": "DE_BAJA", "BAJA": "DE_BAJA"}
    codigo = alias.get(codigo, codigo)
    if codigo not in ESTADOS_ESTACION:
        raise ErrorModulo("Estado: usa ACTIVA o DE_BAJA", "estado")
    return codigo


def estado_estacion_desde(datos):
    """El estado puede enviarse como texto o como booleano `activo`."""
    if "estado" in datos and datos["estado"] not in (None, ""):
        return normalizar_estado_estacion(datos["estado"])
    if isinstance(datos.get("activo"), bool):
        return "ACTIVA" if datos["activo"] else "DE_BAJA"
    return None


def normalizar_tipo_baja(valor, obligatorio=False):
    if valor is None or not str(valor).strip():
        if obligatorio:
            raise ErrorModulo("Tipo de baja: elige TEMPORAL o PERMANENTE", "tipo_baja")
        return None
    plano = unicodedata.normalize("NFKD", str(valor)).encode("ascii", "ignore").decode()
    codigo = plano.strip().upper()
    if codigo not in TIPOS_BAJA:
        raise ErrorModulo("Tipo de baja: elige TEMPORAL o PERMANENTE", "tipo_baja")
    return codigo


def fecha_desde_texto(datos, campo, etiqueta, obligatorio=False):
    """Acepta fechas ISO (YYYY-MM-DD o ISO-8601) y devuelve `date`."""
    valor = datos.get(campo)
    if valor is None or (isinstance(valor, str) and not valor.strip()):
        if obligatorio:
            raise ErrorModulo(f"{etiqueta}: es obligatoria", campo)
        return None
    try:
        if isinstance(valor, date) and not isinstance(valor, datetime):
            return valor
        return datetime.fromisoformat(str(valor).strip().replace("Z", "+00:00")).date()
    except (TypeError, ValueError):
        raise ErrorModulo(f"{etiqueta}: usa el formato AAAA-MM-DD", campo)


def _justificativo(datos, obligatorio=False):
    valor = _texto_opcional(datos, "justificativo_baja", "Justificativo de baja", 500)
    if obligatorio and not valor:
        raise ErrorModulo(
            "Justificativo de baja: es obligatorio para dar de baja", "justificativo_baja"
        )
    return valor


def _telefono(data, campo="telefono", obligatorio=True):
    etiqueta = "Teléfono" if campo == "telefono" else f"Teléfono {campo[-1]}"
    valor = texto(data, campo, etiqueta, 20, obligatorio=obligatorio)
    if not valor:
        return None
    digitos = sum(c.isdigit() for c in valor)
    if not TELEFONO_RE.fullmatch(valor) or digitos < MIN_DIGITOS_TELEFONO or digitos > MAX_DIGITOS_TELEFONO:
        raise ErrorModulo(
            f"{etiqueta}: debe tener entre {MIN_DIGITOS_TELEFONO} y {MAX_DIGITOS_TELEFONO} dígitos numéricos (puede incluir espacios, +, - o paréntesis)",
            campo,
        )
    return valor


def _coordenada(datos, campo, limite):
    valor = datos.get(campo)
    if valor is None or valor == "":
        return None, None
    if isinstance(valor, bool):
        raise ErrorModulo("Coordenadas: no son válidas", campo)
    try:
        numero = float(valor)
    except (TypeError, ValueError):
        raise ErrorModulo("Coordenadas: usa números decimales", campo)
    if not math.isfinite(numero) or not -limite <= numero <= limite:
        raise ErrorModulo(f"Coordenadas: {campo} está fuera de rango", campo)
    return numero, None


def _coordenadas(datos):
    latitud, error = _coordenada(datos, "latitud", 90)
    if error:
        raise ErrorModulo(error, "latitud")
    longitud, error = _coordenada(datos, "longitud", 180)
    if error:
        raise ErrorModulo(error, "longitud")
    if (latitud is None) != (longitud is None):
        raise ErrorModulo("Coordenadas: indica latitud y longitud juntas", "latitud")
    return latitud, longitud


def _persona(data, campo, etiqueta):
    valor = data.get(campo)
    if valor is None or valor == "":
        return None
    try:
        id_persona = int(valor)
    except (TypeError, ValueError):
        raise ErrorModulo(f"{etiqueta}: selecciona una persona válida", campo)
    if db.session.get(Persona, id_persona) is None:
        raise ErrorModulo(f"{etiqueta}: la persona no existe", campo)
    return id_persona


def _nombre_persona(id_persona):
    if id_persona is None:
        return None
    persona = db.session.get(Persona, id_persona)
    if persona is None:
        return None
    return f"{persona.nombres} {persona.apellidos}".strip() or None


def _operador_activo_en(estacion):
    """Devuelve el id_persona del operador activo a cargo de la estación."""
    esquema_compat.exigir_columna("estaciones", "id_operador", "Asignación de incidentes")
    esquema_compat.cargar_extras(Estacion, [estacion])
    valor = estacion.id_operador
    if valor in (None, ""):
        raise ErrorModulo(
            "La estación no tiene un operador asignado", "id_operador", codigo=409
        )
    try:
        id_operador = int(valor)
    except (TypeError, ValueError):
        raise ErrorModulo(
            "El operador asignado a la estación no es válido", "id_operador", codigo=409
        )
    operador = (
        db.session.query(Usuario)
        .filter(Usuario.id_persona == id_operador)
        .filter(Usuario.estado == "ACTIVO")
        .filter(Usuario.rol.has(nombre_rol="OPERADOR"))
        .first()
    )
    if operador is None:
        raise ErrorModulo(
            "La estación no tiene un operador activo a cargo", "id_operador", codigo=409
        )
    return id_operador


def brigadas_disponibles_en(id_estacion):
    """Brigadas activas de la estación que no están ocupadas en otro incidente."""
    ocupadas = {
        fila[0]
        for fila in db.session.query(IncidenteBrigada.id_brigada)
        .filter(IncidenteBrigada.estado_asignacion != "LIBERADA")
        .all()
    }
    consulta = BrigadaRef.query.filter_by(id_estacion=id_estacion, estado="ACTIVA")
    if ocupadas:
        consulta = consulta.filter(~BrigadaRef.id_brigada.in_(ocupadas))
    return consulta.order_by(BrigadaRef.nombre).all()


def asignar_brigadas(id_estacion, datos):
    """Asocia brigadas ACTIVAS y libres a una estación.

    El responsable de elegir qué brigada se despacha después es el operador,
    siempre que su estación esté asignada al incidente. Aquí solo se define a
    qué estación pertenece cada brigada.
    """
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    if estacion.estado == "DE_BAJA":
        raise ErrorModulo(
            "No se pueden asignar brigadas a una estación dada de baja",
            "id_estacion",
            codigo=409,
        )
    if not isinstance(datos, dict):
        raise ErrorModulo("Los datos de las brigadas no son válidos")

    valores = datos.get("ids_brigadas")
    if not isinstance(valores, list) or not valores:
        raise ErrorModulo(
            "Selecciona al menos una brigada disponible", "ids_brigadas"
        )
    ids = []
    for valor in valores:
        try:
            id_brigada = int(valor)
        except (TypeError, ValueError):
            raise ErrorModulo(
                "Hay una brigada seleccionada que no es válida", "ids_brigadas"
            )
        if id_brigada <= 0:
            raise ErrorModulo(
                "Hay una brigada seleccionada que no es válida", "ids_brigadas"
            )
        if id_brigada not in ids:
            ids.append(id_brigada)

    ocupadas = {
        fila[0]
        for fila in db.session.query(IncidenteBrigada.id_brigada)
        .filter(
            or_(
                IncidenteBrigada.estado_asignacion == "ASIGNADA",
                IncidenteBrigada.estado_asignacion == "EN_CAMINO",
                IncidenteBrigada.estado_asignacion == "EN_SITIO",
            )
        )
        .all()
    }
    asignadas = []
    for id_brigada in ids:
        brigada = db.session.get(BrigadaRef, id_brigada)
        if brigada is None:
            raise ErrorModulo(
                f"La brigada #{id_brigada} no existe", "ids_brigadas", codigo=404
            )
        if brigada.estado != "ACTIVA":
            raise ErrorModulo(
                f"La brigada '{brigada.nombre}' no está activa",
                "ids_brigadas",
                codigo=409,
            )
        if id_brigada in ocupadas:
            raise ErrorModulo(
                f"La brigada '{brigada.nombre}' está desplegada en otro incidente",
                "ids_brigadas",
                codigo=409,
            )
        brigada.id_estacion = id_estacion
        asignadas.append({"id_brigada": id_brigada, "nombre": brigada.nombre})

    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudieron asignar las brigadas", codigo=500)
    return {
        "mensaje": "Brigadas asignadas a la estación",
        "id_estacion": id_estacion,
        "brigadas": asignadas,
    }


def recursos_disponibles_en(id_estacion):
    """Recursos no dados de baja, disponibles y con existencia mayor a cero."""
    filas = (
        Recurso.query.filter(Recurso.id_estacion == id_estacion)
        .filter(Recurso.estado == "DISPONIBLE")
        .filter(Recurso.cantidad > 0)
        .all()
    )
    bajas = esquema_compat.ids_con_baja(
        "recursos", [recurso.id_recurso for recurso in filas]
    )
    return [recurso for recurso in filas if recurso.id_recurso not in bajas]


def disponibilidad_para_atencion(id_estacion):
    """Dotación mínima exigida para asignar un incidente a una estación."""
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)

    faltantes = []
    try:
        id_operador = _operador_activo_en(estacion)
    except ErrorModulo as exc:
        id_operador = None
        faltantes.append(exc.mensaje)

    brigadas = brigadas_disponibles_en(id_estacion)
    if not brigadas:
        faltantes.append("una brigada activa disponible")

    unidades = unidades_disponibles_en(id_estacion)
    if unidades < 1:
        faltantes.append("una unidad disponible")

    recursos = recursos_disponibles_en(id_estacion)
    if not recursos:
        faltantes.append("un recurso con existencia disponible")

    return {
        "id_estacion": id_estacion,
        "estacion": estacion.nombre,
        "id_operador": id_operador,
        "operador": getattr(estacion, "operador", None),
        "brigadas_disponibles": len(brigadas),
        "unidades_disponibles": unidades,
        "recursos_disponibles": len(recursos),
        "faltantes": faltantes,
    }


def _foto(data):
    """Acepta una data URL de imagen y la conserva como texto en la estación."""
    valor = data.get("foto_url")
    if valor is None or (isinstance(valor, str) and not valor.strip()):
        return None
    if not isinstance(valor, str):
        raise ErrorModulo("Foto: el formato no es válido", "foto_url")

    valor = valor.strip()
    coincidencia = FOTO_ALTA_RE.fullmatch(valor)
    if coincidencia is None:
        raise ErrorModulo("Foto: usa una imagen PNG, JPG o WEBP", "foto_url")

    try:
        tamano = len(base64.b64decode(coincidencia.group("datos"), validate=True))
    except (ValueError, TypeError):
        raise ErrorModulo("Foto: la imagen no es válida", "foto_url")
    if tamano > MAX_FOTO_BYTES:
        raise ErrorModulo("Foto: la imagen debe pesar menos de 700 KB", "foto_url")
    return valor


def listar_estaciones(incluir_bajas=True):
    """Lista estaciones sin traer el blob base64 de la foto.

    `foto_url` es un TEXT con una data URL grande: leerlo en cada listado
    dispara el TOAST de Postgres y hace que la carga tarde más de 10 s.
    """
    consulta = (
        db.session.query(Estacion)
        .options(defer(Estacion.foto_url))
        .add_columns(Estacion.foto_url.isnot(None).label("tiene_foto"))
    )
    if not incluir_bajas:
        consulta = consulta.filter(Estacion.estado == "ACTIVA")
    filas = consulta.order_by(Estacion.nombre).all()
    resultado = []
    for estacion, tiene_foto in filas:
        estacion.tiene_foto = bool(tiene_foto)
        resultado.append(estacion)
    esquema_compat.cargar_extras(Estacion, resultado)
    return resultado


def obtener_foto(id_estacion):
    """Devuelve (bytes, mimetype) de una sola estación, bajo demanda."""
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)

    coincidencia = FOTO_RE.fullmatch((estacion.foto_url or "").strip())
    if coincidencia is None:
        raise ErrorModulo("La estación no tiene una foto registrada", codigo=404)

    tipo = coincidencia.group("tipo").lower()
    if tipo == "jpg":
        tipo = "jpeg"
    try:
        contenido = base64.b64decode(coincidencia.group("datos"), validate=True)
    except (ValueError, TypeError):
        raise ErrorModulo("La foto registrada no es válida", codigo=500)
    return contenido, f"image/{tipo}"


def _validar_nombre_unico(nombre, id_estacion=None):
    consulta = db.session.query(Estacion).filter(
        db.func.lower(Estacion.nombre) == nombre.lower()
    )
    if id_estacion is not None:
        consulta = consulta.filter(Estacion.id_estacion != id_estacion)
    if consulta.first() is not None:
        raise ErrorModulo(
            "Nombre: ya existe una estación con ese nombre. Elige otro.", "nombre"
        )


def crear_estacion(data, administrador):
    """CU-01: validar y registrar una estación para el administrador en sesión."""
    if not isinstance(data, dict):
        raise ErrorModulo("Los datos de la estación no son válidos")

    nombre = texto(data, "nombre", "Nombre", 100)
    direccion = texto(data, "direccion", "Dirección", 255)
    telefono = _telefono(data)
    telefono2 = _telefono(data, "telefono2", obligatorio=True)
    telefono3 = _telefono(data, "telefono3", obligatorio=False)
    id_operador = _persona(data, "id_operador", "Operador")
    id_bombero = _persona(data, "id_bombero", "Bombero")
    responsable = _nombre_persona(id_operador)
    latitud, longitud = _coordenadas(data)
    if latitud is None or longitud is None:
        raise ErrorModulo(
            "Coordenadas: marca la ubicación exacta de la estación en el mapa",
            "latitud",
        )
    sector = _texto_opcional(data, "sector", "Sector", 100)
    foto_url = _foto(data)
    _validar_nombre_unico(nombre)

    estacion = Estacion(
        nombre=nombre,
        direccion=direccion,
        telefono=telefono,
        foto_url=foto_url,
        estado="ACTIVA",
        id_administrador=administrador.persona.id_persona,
    )
    db.session.add(estacion)
    db.session.flush()
    esquema_compat.escribir_extras(
        estacion,
        {
            "telefono2": telefono2,
            "telefono3": telefono3,
            "responsable": responsable,
            "latitud": latitud,
            "longitud": longitud,
            "sector": sector,
            "id_operador": id_operador,
            "id_bombero": id_bombero,
        },
    )
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo guardar la estación. Intenta de nuevo", codigo=500)
    estacion.tiene_foto = foto_url is not None
    return estacion


def _registrar_baja(categoria, registro, id_estacion, datos, id_persona):
    if not esquema_compat.tiene_tabla("historial_bajas"):
        return
    db.session.add(
        RegistroBaja(
            categoria=categoria,
            id_registro=registro.id_registro,
            nombre=registro.nombre,
            id_estacion=id_estacion,
            motivo=registro.motivo,
            justificativo=registro.justificativo,
            tipo_baja=registro.tipo_baja,
            fecha_desde=registro.fecha_desde,
            fecha_hasta=registro.fecha_hasta,
            registrado_por=id_persona,
        )
    )


class _BajaTemporal:
    """Adapter con la forma que espera `historial_bajas`."""

    def __init__(self, id_registro, nombre, motivo, justificativo, tipo_baja, fecha_desde, fecha_hasta):
        self.id_registro = id_registro
        self.nombre = nombre
        self.motivo = motivo
        self.justificativo = justificativo
        self.tipo_baja = tipo_baja
        self.fecha_desde = fecha_desde
        self.fecha_hasta = fecha_hasta


def actualizar_estacion(id_estacion, datos, usuario=None):
    """Edita una estación; `DE_BAJA` es baja lógica con justificativo y fechas.

    Acepta campos parciales: los que no vienen se conservan. Enviar `foto_url`
    vacío quita la foto; no enviarlo la deja intacta.
    """
    if not isinstance(datos, dict):
        raise ErrorModulo("Los datos de la estación no son válidos")

    esquema_compat.cargar_extras(Estacion, [db.session.get(Estacion, id_estacion)])
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    estado_anterior = estacion.estado

    cambios = {}
    extras = {}
    if "nombre" in datos:
        cambios["nombre"] = texto(datos, "nombre", "Nombre", 100)
    if "direccion" in datos:
        cambios["direccion"] = texto(datos, "direccion", "Dirección", 255)
    if "sector" in datos:
        extras["sector"] = _texto_opcional(datos, "sector", "Sector", 100)
    if "telefono" in datos:
        cambios["telefono"] = _telefono(datos, "telefono")
    if "telefono2" in datos:
        extras["telefono2"] = _telefono(datos, "telefono2", obligatorio=True)
    if "telefono3" in datos:
        extras["telefono3"] = _telefono(datos, "telefono3", obligatorio=False)

    # Regla: una estación debe mantener al menos 2 teléfonos.
    telefono_final = cambios.get("telefono", estacion.telefono)
    telefono2_final = extras["telefono2"] if "telefono2" in extras else getattr(estacion, "telefono2", None)
    if not telefono_final or not telefono2_final:
        raise ErrorModulo(
            "Debe registrar al menos 2 teléfonos para la estación (Teléfono 1 y Teléfono 2)",
            "telefono2",
        )
    if "foto_url" in datos:
        cambios["foto_url"] = _foto(datos)
    if "latitud" in datos or "longitud" in datos:
        extras["latitud"], extras["longitud"] = _coordenadas(datos)
    for campo, etiqueta in (("id_operador", "Operador"), ("id_bombero", "Bombero")):
        if campo in datos:
            extras[campo] = _persona(datos, campo, etiqueta)
    # El responsable de la estación es el operador asignado (no el administrador).
    if "id_operador" in datos:
        extras["responsable"] = _nombre_persona(extras.get("id_operador"))
    elif "responsable" in datos:
        # Compatibilidad: ignorar edición manual; se deriva del operador.
        pass

    estado = estado_estacion_desde(datos)
    if estado is not None:
        cambios["estado"] = estado
        if estado == "DE_BAJA":
            justificativo = _justificativo(datos, obligatorio=True)
            tipo_baja = normalizar_tipo_baja(
                datos.get("tipo_baja") or "TEMPORAL", obligatorio=False
            )
            fecha_hasta = fecha_desde_texto(
                datos, "fecha_reactivacion", "Fecha de reactivación",
                obligatorio=tipo_baja == "TEMPORAL",
            )
            if tipo_baja == "TEMPORAL" and fecha_hasta < date.today():
                raise ErrorModulo(
                    "Fecha de reactivación: debe ser hoy o una fecha futura",
                    "fecha_reactivacion",
                )
            ahora = datetime.now(timezone.utc)
            # 008 ya garantiza estas tres columnas en la base.
            cambios.update(
                motivo_baja=justificativo,
                fecha_baja=ahora,
            )
            extras.update(
                justificativo_baja=justificativo,
                tipo_baja=tipo_baja,
                fecha_reactivacion=fecha_hasta,
            )
            _registrar_baja(
                "ESTACION",
                _BajaTemporal(
                    id_estacion,
                    cambios.get("nombre", estacion.nombre),
                    justificativo,
                    justificativo,
                    tipo_baja,
                    ahora,
                    fecha_hasta,
                ),
                id_estacion,
                datos,
                usuario.persona.id_persona if usuario else None,
            )
        else:
            cambios.update(motivo_baja=None, fecha_baja=None)
            extras.update(
                justificativo_baja=None,
                tipo_baja=None,
                fecha_reactivacion=None,
                sector_anterior=None,
            )

    sector_nuevo = extras.get("sector")
    if sector_nuevo and estacion.estado == "DE_BAJA":
        if sector_nuevo != estacion.sector:
            extras["sector_anterior"] = estacion.sector
            if esquema_compat.tiene_tabla("movimientos_sector"):
                db.session.add(
                    MovimientoSector(
                        id_estacion=id_estacion,
                        sector_anterior=estacion.sector,
                        sector_nuevo=sector_nuevo,
                        justificativo=(
                            extras.get("justificativo_baja")
                            or estacion.justificativo_baja
                            or "Traslado de estación dada de baja"
                        ),
                        fecha_movimiento=datetime.now(timezone.utc),
                        registrado_por=usuario.persona.id_persona if usuario else None,
                    )
                )

    nombre = cambios.get("nombre", estacion.nombre)
    _validar_nombre_unico(nombre, id_estacion)

    for campo, valor in cambios.items():
        setattr(estacion, campo, valor)
    esquema_compat.escribir_extras(estacion, extras)
    for campo, valor in extras.items():
        setattr(estacion, campo, valor)

    reasignacion_activos = None
    if estado == "DE_BAJA" and estado_anterior != "DE_BAJA":
        # Los activos no pueden quedar apuntando a una estación inactiva: se
        # reasignan a la cercana o pasan a la cola "Sin asignar", con auditoría.
        from app.services import inventario_service

        reasignacion_activos = inventario_service.reasignar_activos_por_baja_estacion(
            id_estacion,
            extras.get("justificativo_baja") or cambios.get("motivo_baja"),
            usuario=usuario,
        )
        estacion._reasignacion_activos = reasignacion_activos

    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo actualizar la estación. Intenta de nuevo", codigo=500)

    if estado == "DE_BAJA":
        estacion._reasignacion_automatica = reasignar_atenciones_por_capacidad(
            id_estacion, extras.get("justificativo_baja") or cambios.get("motivo_baja")
        )

    if "foto_url" in cambios:
        estacion.tiene_foto = bool(cambios["foto_url"])
    else:
        estacion.tiene_foto = bool(
            db.session.query(Estacion.foto_url.isnot(None))
            .filter(Estacion.id_estacion == id_estacion)
            .scalar()
        )
    return estacion


def mover_sector(id_estacion, datos, usuario=None):
    """Traslada una estación de baja a otro sector y deja constancia."""
    esquema_compat.exigir_tabla("movimientos_sector", "Mover de sector")
    esquema_compat.exigir_columna("estaciones", "sector", "Sector")
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    esquema_compat.cargar_extras(Estacion, [estacion])
    if estacion.estado != "DE_BAJA":
        raise ErrorModulo("Solo se puede mover de sector una estación dada de baja", "estado")
    sector_nuevo = texto(datos, "sector_nuevo", "Sector de destino", 100)
    justificativo = _justificativo(datos, obligatorio=True)
    movimiento = MovimientoSector(
        id_estacion=id_estacion,
        sector_anterior=estacion.sector,
        sector_nuevo=sector_nuevo,
        justificativo=justificativo,
        fecha_movimiento=datetime.now(timezone.utc),
        registrado_por=usuario.persona.id_persona if usuario else None,
    )
    esquema_compat.escribir_extras(
        estacion, {"sector_anterior": estacion.sector, "sector": sector_nuevo}
    )
    estacion.sector = sector_nuevo
    db.session.add(movimiento)
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo mover la estación de sector", codigo=500)
    return estacion


SIN_ESTACION = {
    "id_estacion": None,
    "nombre": "Sin asignar",
    "direccion": "Registros creados antes de asignar una estación",
    "telefono": None,
    "telefonos": [],
    "telefono2": None,
    "telefono3": None,
    "responsable": None,
    "id_operador": None,
    "id_bombero": None,
    "operador": None,
    "bombero": None,
    "latitud": None,
    "longitud": None,
    "sector": None,
    "sector_anterior": None,
    "tiene_foto": False,
    "estado": "ACTIVA",
    "activo": True,
    "motivo_baja": None,
    "justificativo_baja": None,
    "tipo_baja": None,
    "fecha_baja": None,
    "fecha_reactivacion": None,
    "id_administrador": None,
    "created_at": None,
    "updated_at": None,
    "sin_asignar": True,
    "unidades": [],
    "recursos": [],
}


def consultar(estado=None, incluir_bajas=False):
    """CU-04: estaciones con sus unidades y recursos vigentes.

    Por defecto NO se muestran las estaciones dadas de baja ni los recursos o
    unidades dados de baja al observar una estación. `incluir_bajas=True` los
    trae para la vista de activo/inactivo. Los registros sin estación se agrupan
    en una entrada virtual `Sin asignar` para poder asignarlos después.
    """
    filtro = None
    if estado is not None and str(estado).strip() and str(estado).lower() != "todos":
        filtro = normalizar_estado(estado)

    estaciones = listar_estaciones(incluir_bajas=incluir_bajas)
    por_id = {estacion.id_estacion: estacion for estacion in estaciones}
    ids = list(por_id)

    en_consultar = or_(Unidad.id_estacion.in_(ids), Unidad.id_estacion.is_(None))
    consulta_unidades = Unidad.query.filter(en_consultar)
    consulta_recursos = Recurso.query.filter(
        or_(Recurso.id_estacion.in_(ids), Recurso.id_estacion.is_(None))
    )
    if filtro:
        if filtro in ESTADOS_UNIDAD:
            consulta_unidades = consulta_unidades.filter_by(estado=filtro)
        if filtro in ESTADOS_RECURSO:
            consulta_recursos = consulta_recursos.filter_by(estado=filtro)

    unidades = {id_estacion: [] for id_estacion in ids}
    recursos = {id_estacion: [] for id_estacion in ids}
    unidades[None] = []
    recursos[None] = []
    lista_unidades = consulta_unidades.order_by(Unidad.codigo).all()
    lista_recursos = consulta_recursos.order_by(Recurso.nombre).all()
    esquema_compat.cargar_extras(Unidad, lista_unidades)
    esquema_compat.cargar_extras(Recurso, lista_recursos)
    # El filtro de bajas debe usar los IDs de unidades/recursos consultados,
    # no los IDs de estación (incluye también los registros "Sin asignar").
    unidades_baja = esquema_compat.ids_con_baja(
        "unidades", [unidad.id_unidad for unidad in lista_unidades]
    )
    recursos_baja = esquema_compat.ids_con_baja(
        "recursos", [recurso.id_recurso for recurso in lista_recursos]
    )
    for unidad in lista_unidades:
        if not incluir_bajas and unidad.id_unidad in unidades_baja:
            continue
        unidades[unidad.id_estacion].append(
            unidad_a_dict(unidad, por_id.get(unidad.id_estacion))
        )
    for recurso in lista_recursos:
        if not incluir_bajas and recurso.id_recurso in recursos_baja:
            continue
        recursos[recurso.id_estacion].append(
            recurso_a_dict(recurso, por_id.get(recurso.id_estacion))
        )

    asignados = {}
    if esquema_compat.tiene_tabla("estacion_incidentes") and ids:
        for vinculo in (
            db.session.query(EstacionIncidente)
            .filter(EstacionIncidente.id_estacion.in_(ids))
            .all()
        ):
            asignados.setdefault(vinculo.id_estacion, []).append(vinculo.id_incidente)

    resultado = [
        {
            **estacion_a_dict(estacion),
            "unidades": unidades[estacion.id_estacion],
            "recursos": recursos[estacion.id_estacion],
            "incidentes_asignados": asignados.get(estacion.id_estacion, []),
            "unidades_disponibles": sum(
                1
                for unidad in unidades[estacion.id_estacion]
                if unidad["estado"] == "DISPONIBLE" and not unidad["dada_de_baja"]
            ),
            "recursos_disponibles": sum(
                1
                for recurso in recursos[estacion.id_estacion]
                if recurso["estado"] == "DISPONIBLE"
                and not recurso["dada_de_baja"]
                and (recurso["cantidad"] or 0) > 0
            ),
            "brigadas_disponibles": len(brigadas_disponibles_en(estacion.id_estacion)),
        }
        for estacion in estaciones
    ]
    if unidades[None] or recursos[None]:
        resultado.append(
            {
                **SIN_ESTACION,
                "unidades": unidades[None],
                "recursos": recursos[None],
            }
        )
    return resultado


def distancia_km(origen, destino):
    """Haversine: distancia en km entre dos puntos lat/lng."""
    if not origen or not destino:
        return None
    rad = math.pi / 180
    dlat = (destino["lat"] - origen["lat"]) * rad
    dlng = (destino["lng"] - origen["lng"]) * rad
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(origen["lat"] * rad)
        * math.cos(destino["lat"] * rad)
        * math.sin(dlng / 2) ** 2
    )
    return 6371 * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estaciones_cercanas(id_estacion):
    """Estaciones activas con unidades disponibles, ordenadas por proximidad."""
    origen = db.session.get(Estacion, id_estacion)
    if origen is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    esquema_compat.cargar_extras(Estacion, [origen])
    punto = (
        {"lat": origen.latitud, "lng": origen.longitud}
        if origen.latitud is not None and origen.longitud is not None
        else None
    )
    candidatas = (
        db.session.query(Estacion)
        .filter(Estacion.estado == "ACTIVA")
        .filter(Estacion.id_estacion != id_estacion)
        .order_by(Estacion.nombre)
        .all()
    )
    esquema_compat.cargar_extras(Estacion, candidatas)
    resultado = []
    for estacion in candidatas:
        disponibles = unidades_disponibles_en(estacion.id_estacion)
        if not disponibles:
            continue
        destino = (
            {"lat": estacion.latitud, "lng": estacion.longitud}
            if estacion.latitud is not None and estacion.longitud is not None
            else None
        )
        resultado.append(
            {
                **estacion_a_dict(estacion),
                "distancia_km": (
                    round(distancia_km(punto, destino), 2)
                    if punto and destino
                    else None
                ),
                "unidades_disponibles": disponibles,
            }
        )
    ordenadas = sorted(
        resultado,
        key=lambda item: item["distancia_km"]
        if item["distancia_km"] is not None
        else float("inf"),
    )
    return ordenadas


def unidades_disponibles_en(id_estacion):
    """Cantidad de unidades operativas de una estación (excluye bajas)."""
    unidades = Unidad.query.filter_by(
        id_estacion=id_estacion, estado="DISPONIBLE"
    ).all()
    if not unidades:
        return 0
    bajas = esquema_compat.ids_con_baja(
        "unidades", [unidad.id_unidad for unidad in unidades]
    )
    return sum(1 for unidad in unidades if unidad.id_unidad not in bajas)


def reasignar_atenciones_por_capacidad(id_estacion, justificativo=None):
    """Reasigna automáticamente la atención de incidentes a la estación cercana.

    Se dispara cuando la estación se queda sin unidades habilitadas/disponibles.
    El destino es la primera estación activa con unidades libres, ordenada por
    distancia (Haversine). No modifica el estado de las unidades falladas.
    """
    esquema_compat.exigir_tabla("estacion_incidentes", "Reasignación automática")
    origen = db.session.get(Estacion, id_estacion)
    if origen is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)

    atenciones = (
        db.session.query(EstacionIncidente)
        .filter(EstacionIncidente.id_estacion == id_estacion)
        .all()
    )
    if not atenciones:
        return {
            "reasignadas": 0,
            "destino": None,
            "detalle": "No hay incidentes atendidos por esta estación",
        }

    candidatas = estaciones_cercanas(id_estacion)
    if not candidatas:
        return {
            "reasignadas": 0,
            "destino": None,
            "detalle": (
                "No hay estaciones activas con unidades disponibles; "
                "registra coordenadas y unidades en otra estación"
            ),
        }

    destino = candidatas[0]
    nota = (justificativo or "Reasignación automática por falta de unidades disponibles").strip()
    ahora = datetime.now(timezone.utc)
    reasignadas = []
    for vinculo in atenciones:
        observacion = _texto_opcional(
            {"observaciones": vinculo.observaciones}, "observaciones", "Observaciones", 500
        )
        texto_observacion = f"{nota}: {observacion}" if observacion else nota
        db.session.merge(
            EstacionIncidente(
                id_estacion=destino["id_estacion"],
                id_incidente=vinculo.id_incidente,
                fecha_atencion=ahora,
                rol=vinculo.rol,
                observaciones=texto_observacion[:500],
            )
        )
        reasignadas.append(vinculo.id_incidente)
        db.session.delete(vinculo)

    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo reasignar la atención automáticamente", codigo=500)
    return {
        "reasignadas": len(reasignadas),
        "destino": destino["id_estacion"],
        "destino_nombre": destino["nombre"],
        "distancia_km": destino["distancia_km"],
        "incidentes": reasignadas,
    }


def incidentes_atendidos(id_estacion):
    """Incidentes atendidos por una estación (vínculo de la migración 009)."""
    esquema_compat.exigir_tabla("estacion_incidentes", "Incidentes atendidos")
    if db.session.get(Estacion, id_estacion) is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    filas = (
        db.session.query(EstacionIncidente, Incidente)
        .join(Incidente, Incidente.id_incidente == EstacionIncidente.id_incidente)
        .filter(EstacionIncidente.id_estacion == id_estacion)
        .order_by(EstacionIncidente.fecha_atencion.desc())
        .all()
    )
    return [
        {
            "id_incidente": incidente.id_incidente,
            "ubicacion": incidente.ubicacion,
            "estado": incidente.estado,
            "gravedad": incidente.gravedad,
            "fecha_inicio": _fecha(incidente.fecha_inicio),
            "fecha_atencion": _fecha(vinculo.fecha_atencion),
            "rol": vinculo.rol,
            "observaciones": vinculo.observaciones,
        }
        for vinculo, incidente in filas
    ]


def registrar_atencion(id_estacion, datos, usuario=None, permitir_faltantes=False):
    """Asigna SOLO la estación a un incidente.

    Por defecto verifica que la estación tenga la dotación mínima para atender
    (operador, brigada, unidad y recurso). Con ``permitir_faltantes=True`` el
    administrador puede designar la estación aunque le falte dotación: el
    operador asignado recibirá la solicitud y podrá aceptarla o rechazarla
    indicando los recursos faltantes.

    Las brigadas se despachan después desde el incidente; este registro no crea
    ni modifica asignaciones de brigadas.
    """
    esquema_compat.exigir_tabla("estacion_incidentes", "Asignación de incidente")
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    if estacion.estado == "DE_BAJA":
        raise ErrorModulo(
            "Estación: no se puede asignar un incidente a una estación dada de baja",
            "id_estacion",
            codigo=409,
        )
    if not isinstance(datos, dict):
        raise ErrorModulo("Los datos de la asignación no son válidos")
    if "id_brigada" in datos:
        raise ErrorModulo(
            "Aquí solo se asigna la estación; las brigadas se despachan desde el incidente",
            "id_brigada",
        )
    try:
        id_incidente = int(datos.get("id_incidente"))
    except (TypeError, ValueError):
        raise ErrorModulo("Incidente: selecciona uno válido", "id_incidente")
    incidente = db.session.get(Incidente, id_incidente)
    if incidente is None:
        raise ErrorModulo("Incidente: no existe", "id_incidente")
    if incidente.estado == "CERRADO":
        raise ErrorModulo(
            "Incidente: no se puede asignar una estación a un incidente CERRADO",
            "id_incidente",
            codigo=409,
        )

    disponibilidad = disponibilidad_para_atencion(id_estacion)
    if disponibilidad["faltantes"] and not permitir_faltantes:
        raise ErrorModulo(
            "No se puede asignar el incidente: faltan "
            + "; ".join(disponibilidad["faltantes"]),
            "id_estacion",
            codigo=409,
        )

    vinculo = EstacionIncidente(
        id_estacion=id_estacion,
        id_incidente=id_incidente,
        fecha_atencion=datetime.now(timezone.utc),
        rol=_texto_opcional(datos, "rol", "Rol", 50) or "ESTACION_ASIGNADA",
        observaciones=_texto_opcional(datos, "observaciones", "Observaciones", 500),
    )
    db.session.merge(vinculo)
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo registrar la atención", codigo=500)
    disponibilidad.pop("faltantes", None)
    return {
        "incidentes": incidentes_atendidos(id_estacion),
        "disponibilidad": disponibilidad,
    }


def registrar_llamada(id_estacion, datos, usuario=None):
    """Guarda a quién se llama y quién está a cargo de la estación."""
    esquema_compat.exigir_tabla("llamadas_estacion", "Registro de llamadas")
    estacion = db.session.get(Estacion, id_estacion)
    if estacion is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    esquema_compat.cargar_extras(Estacion, [estacion])
    telefonos = [
        valor
        for valor in (estacion.telefono, estacion.telefono2, estacion.telefono3)
        if valor
    ]
    telefono = texto(datos, "telefono", "Teléfono", 20)
    if telefono not in telefonos:
        raise ErrorModulo(
            "Teléfono: usa uno de los tres teléfonos registrados de la estación", "telefono"
        )
    destinatario = texto(datos, "destinatario", "A quién se llama", 100)
    resultado = str(datos.get("resultado") or "CONTACTADO").upper()
    if resultado not in RESULTADOS_LLAMADA:
        raise ErrorModulo("Resultado: no es válido", "resultado")
    llamada = LlamadaEstacion(
        id_estacion=id_estacion,
        fecha_hora=datetime.now(timezone.utc),
        telefono=telefono,
        destinatario=destinatario,
        motivo=_texto_opcional(datos, "motivo", "Motivo", 255),
        responsable=estacion.responsable,
        operador=getattr(estacion, "operador", None),
        bombero=getattr(estacion, "bombero", None),
        resultado=resultado,
        registrado_por=usuario.persona.id_persona if usuario else None,
    )
    db.session.add(llamada)
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise ErrorModulo("No se pudo registrar la llamada", codigo=500)
    return _llamada_a_dict(llamada)


def listar_llamadas(id_estacion):
    esquema_compat.exigir_tabla("llamadas_estacion", "Registro de llamadas")
    if db.session.get(Estacion, id_estacion) is None:
        raise ErrorModulo("Estación no encontrada", codigo=404)
    filas = (
        LlamadaEstacion.query.filter_by(id_estacion=id_estacion)
        .order_by(LlamadaEstacion.fecha_hora.desc())
        .limit(50)
        .all()
    )
    return [_llamada_a_dict(llamada) for llamada in filas]


def _fecha(valor):
    return valor.isoformat() if valor is not None else None


def _llamada_a_dict(llamada):
    return {
        "id_llamada": llamada.id_llamada,
        "id_estacion": llamada.id_estacion,
        "fecha_hora": _fecha(llamada.fecha_hora),
        "telefono": llamada.telefono,
        "destinatario": llamada.destinatario,
        "motivo": llamada.motivo,
        "responsable": llamada.responsable,
        "operador": llamada.operador,
        "bombero": llamada.bombero,
        "resultado": llamada.resultado,
    }
