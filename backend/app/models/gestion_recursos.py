"""Tablas de apoyo de la revisión de recursos (migración aditiva 009).

No modifica las tablas existentes: solo mapea el histórico de bajas, los
movimientos de sector, el registro de llamadas y los puentes entre estaciones,
incidentes, alertas, brigadas y zonas de riesgo.
"""

from app.config.database import db


class RegistroBaja(db.Model):
    __tablename__ = "historial_bajas"

    id_historial = db.Column(db.Integer, primary_key=True)
    categoria = db.Column(db.String(20), nullable=False)
    id_registro = db.Column(db.Integer, nullable=False)
    nombre = db.Column(db.Text, nullable=False)
    id_estacion = db.Column(
        db.Integer, db.ForeignKey("estaciones.id_estacion", ondelete="SET NULL")
    )
    motivo = db.Column(db.Text)
    justificativo = db.Column(db.Text, nullable=False)
    tipo_baja = db.Column(db.String(20), nullable=False)
    fecha_desde = db.Column(db.DateTime(timezone=True), nullable=False)
    fecha_hasta = db.Column(db.Date)
    fecha_reactivacion = db.Column(db.DateTime(timezone=True))
    registrado_por = db.Column(
        db.Integer, db.ForeignKey("personas.id_persona", ondelete="SET NULL")
    )


class MovimientoSector(db.Model):
    __tablename__ = "movimientos_sector"

    id_movimiento = db.Column(db.Integer, primary_key=True)
    id_estacion = db.Column(
        db.Integer,
        db.ForeignKey("estaciones.id_estacion", ondelete="CASCADE"),
        nullable=False,
    )
    sector_anterior = db.Column(db.String(100))
    sector_nuevo = db.Column(db.String(100), nullable=False)
    justificativo = db.Column(db.Text, nullable=False)
    fecha_movimiento = db.Column(db.DateTime(timezone=True), nullable=False)
    registrado_por = db.Column(
        db.Integer, db.ForeignKey("personas.id_persona", ondelete="SET NULL")
    )


class LlamadaEstacion(db.Model):
    __tablename__ = "llamadas_estacion"

    id_llamada = db.Column(db.Integer, primary_key=True)
    id_estacion = db.Column(
        db.Integer,
        db.ForeignKey("estaciones.id_estacion", ondelete="CASCADE"),
        nullable=False,
    )
    fecha_hora = db.Column(db.DateTime(timezone=True), nullable=False)
    telefono = db.Column(db.String(20), nullable=False)
    destinatario = db.Column(db.String(100), nullable=False)
    motivo = db.Column(db.String(255))
    responsable = db.Column(db.String(100))
    operador = db.Column(db.String(100))
    bombero = db.Column(db.String(100))
    resultado = db.Column(db.String(50), nullable=False, default="CONTACTADO")
    registrado_por = db.Column(
        db.Integer, db.ForeignKey("personas.id_persona", ondelete="SET NULL")
    )


class EstacionIncidente(db.Model):
    __tablename__ = "estacion_incidentes"

    id_estacion = db.Column(
        db.Integer,
        db.ForeignKey("estaciones.id_estacion", ondelete="CASCADE"),
        primary_key=True,
    )
    id_incidente = db.Column(
        db.Integer,
        db.ForeignKey("incidentes.id_incidente", ondelete="CASCADE"),
        primary_key=True,
    )
    fecha_atencion = db.Column(db.DateTime(timezone=True), nullable=False)
    rol = db.Column(db.String(50))
    observaciones = db.Column(db.Text)


class AlertaBrigada(db.Model):
    __tablename__ = "alerta_brigadas"

    id_alerta = db.Column(
        db.Integer,
        db.ForeignKey("alertas.id_alerta", ondelete="CASCADE"),
        primary_key=True,
    )
    id_brigada = db.Column(
        db.Integer,
        db.ForeignKey("brigadas.id_brigada", ondelete="CASCADE"),
        primary_key=True,
    )
    fecha_vinculacion = db.Column(db.DateTime(timezone=True), nullable=False)


class AlertaZona(db.Model):
    __tablename__ = "alerta_zonas"

    id_alerta = db.Column(
        db.Integer,
        db.ForeignKey("alertas.id_alerta", ondelete="CASCADE"),
        primary_key=True,
    )
    id_zona = db.Column(
        db.Integer,
        db.ForeignKey("zonas_riesgo.id_zona", ondelete="CASCADE"),
        primary_key=True,
    )
    fecha_vinculacion = db.Column(db.DateTime(timezone=True), nullable=False)
