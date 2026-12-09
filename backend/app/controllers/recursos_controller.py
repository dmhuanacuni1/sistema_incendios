"""Controladores de caso de uso: registro, edición, baja y reasignación."""

from flask import g, jsonify, request

from app.services import inventario_service, recursos_service
from app.services.estaciones_service import ErrorModulo


def _datos():
    datos = request.get_json(silent=True)
    return datos if isinstance(datos, dict) else {}


def _error(exc):
    return jsonify({"error": exc.mensaje, "campo": exc.campo}), exc.codigo


def ctrlCURegistrarUnidadRecurso():
    """CU-02: alta de unidad o recurso ligada a la estación elegida."""
    try:
        registros = recursos_service.crear_unidad_recurso(_datos(), g.usuario)
    except ErrorModulo as exc:
        return _error(exc)
    if isinstance(registros, dict):
        registros = [registros]
    total = len(registros)
    mensaje = (
        "Registrado correctamente"
        if total == 1
        else f"{total} recursos registrados con códigos automáticos"
    )
    return jsonify(
        {
            "mensaje": mensaje,
            "registro": registros[0],
            "registros": registros,
            "cantidad": total,
        }
    ), 201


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


def ctrlCatalogo():
    """Catálogo de nombres canónicos para altas y ediciones."""
    try:
        catalogo = inventario_service.listar_catalogo(_datos().get("tipo_recurso"))
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"catalogo": catalogo})


def ctrlInventarioPorRecurso():
    """Vista consolidada: qué recursos hay y en qué estación están."""
    try:
        return jsonify(inventario_service.inventario_por_recurso())
    except ErrorModulo as exc:
        return _error(exc)


def ctrlAsignar(tipo, id_registro):
    """Operación única de asignación/reasignación con historial y auditoría."""
    try:
        resultado = inventario_service.asignar_activo(
            tipo, id_registro, _datos(), g.usuario
        )
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify(resultado)


def ctrlHistorialAsignaciones(tipo, id_registro):
    try:
        historial = inventario_service.historial_asignaciones(tipo, id_registro)
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"historial": historial})


def ctrlMoverParte(id_recurso):
    """Traslado parcial de un lote de insumo a otra estación activa."""
    try:
        resultado = inventario_service.mover_parte_recurso(
            id_recurso, _datos(), g.usuario
        )
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify(resultado)


def ctrlMovimientos(id_recurso):
    try:
        movimientos = inventario_service.movimientos_recurso(id_recurso)
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"movimientos": movimientos})
