"""Mapa ORM de las tablas físicas existentes en la base de datos.

Solo se mapean las columnas presentes antes de la migración 009. Los campos de
la revisión se exponen como propiedades ligeras y `esquema_compat` los lee/escribe
con SQL dinámico únicamente cuando la columna existe. Así el sistema sigue
funcionando en la base actual y activa las funciones nuevas sin cambiar código
cuando se aplique la migración aditiva.
"""

from app.config.database import db


def _extra(nombre):
    """Propiedad no mapeada: su valor vive en el objeto, no en el ORM."""

    clave = f"_revision_{nombre}"

    def obtener(self):
        return self.__dict__.get(clave)

    def asignar(self, valor):
        self.__dict__[clave] = valor

    return property(obtener, asignar)


class Estacion(db.Model):
    __tablename__ = "estaciones"

    id_estacion = db.Column(db.Integer, primary_key=True)
    nombre = db.Column(db.String(100), nullable=False)
    direccion = db.Column(db.String(255), nullable=False)
    telefono = db.Column(db.String(20))
    foto_url = db.Column(db.Text)
    # Columnas de la migración 008, ya aplicada en Neon.
    estado = db.Column(db.String(20), nullable=False, default="ACTIVA", server_default="ACTIVA")
    motivo_baja = db.Column(db.Text)
    fecha_baja = db.Column(db.DateTime(timezone=True))
    id_administrador = db.Column(
        db.Integer, db.ForeignKey("personas.id_persona", ondelete="SET NULL")
    )
    created_at = db.Column(db.DateTime(timezone=True), server_default=db.func.now())
    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=db.func.now(),
        onupdate=db.func.now(),
    )

    # Campos de la migración 009 (se leen/escriben solo si existen).
    telefono2 = _extra("telefono2")
    telefono3 = _extra("telefono3")
    responsable = _extra("responsable")
    id_operador = _extra("id_operador")
    id_bombero = _extra("id_bombero")
    latitud = _extra("latitud")
    longitud = _extra("longitud")
    sector = _extra("sector")
    sector_anterior = _extra("sector_anterior")
    justificativo_baja = _extra("justificativo_baja")
    tipo_baja = _extra("tipo_baja")
    fecha_reactivacion = _extra("fecha_reactivacion")
    operador = _extra("operador")
    bombero = _extra("bombero")


class Unidad(db.Model):
    __tablename__ = "unidades"

    id_unidad = db.Column(db.Integer, primary_key=True)
    codigo = db.Column(db.String(50), nullable=False, unique=True)
    tipo = db.Column(db.String(50), nullable=False)
    capacidad = db.Column(db.String(50))
    estado = db.Column(db.String(30), nullable=False, default="DISPONIBLE")
    motivo_estado = db.Column(db.Text)
    # La migración 010 permite crear el registro antes de asignarlo a una estación.
    id_estacion = db.Column(
        db.Integer,
        db.ForeignKey("estaciones.id_estacion", ondelete="RESTRICT"),
        nullable=True,
    )
    id_administrador = db.Column(
        db.Integer, db.ForeignKey("personas.id_persona", ondelete="SET NULL")
    )
    created_at = db.Column(db.DateTime(timezone=True), server_default=db.func.now())
    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=db.func.now(),
        onupdate=db.func.now(),
    )

    descripcion = _extra("descripcion")
    unidad_medida = _extra("unidad_medida")
    justificativo_baja = _extra("justificativo_baja")
    tipo_baja = _extra("tipo_baja")
    fecha_baja = _extra("fecha_baja")
    fecha_reactivacion = _extra("fecha_reactivacion")
    id_estacion_reasignada = _extra("id_estacion_reasignada")


class Recurso(db.Model):
    __tablename__ = "recursos"

    id_recurso = db.Column(db.Integer, primary_key=True)
    # Modelo de producción (migración 011): el código es la identidad del objeto
    # y el nombre visible se toma del catálogo. El nombre puede repetirse entre
    # estaciones; el código no.
    codigo = db.Column(db.String(50), nullable=True, unique=True)
    id_catalogo = db.Column(
        db.Integer,
        db.ForeignKey("catalogo_recursos.id_catalogo", ondelete="SET NULL"),
        nullable=True,
    )
    nombre = db.Column(db.String(100), nullable=False)
    tipo_recurso = db.Column(db.String(30), nullable=False)
    cantidad = db.Column(db.Integer, nullable=False, default=0)
    estado = db.Column(db.String(30), nullable=False, default="DISPONIBLE")
    motivo_estado = db.Column(db.Text)
    # La migración 010 permite crear el registro antes de asignarlo a una estación.
    id_estacion = db.Column(
        db.Integer,
        db.ForeignKey("estaciones.id_estacion", ondelete="RESTRICT"),
        nullable=True,
    )
    id_administrador = db.Column(
        db.Integer, db.ForeignKey("personas.id_persona", ondelete="SET NULL")
    )
    created_at = db.Column(db.DateTime(timezone=True), server_default=db.func.now())
    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=db.func.now(),
        onupdate=db.func.now(),
    )

    descripcion = _extra("descripcion")
    unidad_medida = _extra("unidad_medida")
    justificativo_baja = _extra("justificativo_baja")
    tipo_baja = _extra("tipo_baja")
    fecha_baja = _extra("fecha_baja")
    fecha_reactivacion = _extra("fecha_reactivacion")
    id_estacion_reasignada = _extra("id_estacion_reasignada")
