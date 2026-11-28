"""Controladores de caso de uso: registro, edición, baja y reasignación."""

from flask import g, jsonify, request

from app.services import recursos_service
from app.services.estaciones_service import ErrorModulo


def _datos():
    datos = request.get_json(silent=True)
    return datos if isinstance(datos, dict) else {}


def _error(exc):
    return jsonify({"error": exc.mensaje, "campo": exc.campo}), exc.codigo


def ctrlCURegistrarUnidadRecurso():
    """CU-02: alta de unidad o recurso ligada a la estación elegida."""
    try:
        registro = recursos_service.crear_unidad_recurso(_datos(), g.usuario)
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"mensaje": "Registrado correctamente", "registro": registro}), 201


def ctrlEditarUnidadRecurso(tipo, id_registro):
    try:
        registro = recursos_service.editar_unidad_recurso(
            tipo, id_registro, _datos(), g.usuario
        )
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"mensaje": "Registro actualizado correctamente", "registro": registro})


def ctrlCUActualizarEstado(tipo, id_registro):
    """CU-03: cambio de estado con motivo/justificativo obligatorio en la baja."""
    try:
        registro = recursos_service.cambiar_estado(
            tipo, id_registro, _datos(), g.usuario
        )
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"mensaje": "Estado actualizado correctamente", "registro": registro})


def ctrlReactivar(tipo, id_registro):
    try:
        registro = recursos_service.reactivar(tipo, id_registro, g.usuario)
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"mensaje": "Registro reactivado", "registro": registro})


def ctrlReasignar(tipo, id_registro):
    try:
        registro = recursos_service.reasignar_a_estacion_cercana(
            tipo, id_registro, _datos(), g.usuario
        )
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"mensaje": "Registro reasignado a la estación cercana", "registro": registro})
