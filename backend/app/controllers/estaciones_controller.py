"""Controladores de caso de uso: estaciones y consulta de infraestructura."""

from flask import Response, g, jsonify, request

from app.services import estaciones_service, inventario_service
from app.services.estaciones_service import ErrorModulo
from app.views.recursos_view import estacion_a_dict


def _datos():
    datos = request.get_json(silent=True)
    return datos if isinstance(datos, dict) else {}


def _error(exc):
    return jsonify({"error": exc.mensaje, "campo": exc.campo}), exc.codigo


def ctrlListarEstaciones():
    return jsonify(
        [estacion_a_dict(estacion) for estacion in estaciones_service.listar_estaciones()]
    )


def ctrlObtenerFotoEstacion(id_estacion):
    """Sirve la foto de una estación sin exponerla en los listados."""
    try:
        contenido, mimetype = estaciones_service.obtener_foto(id_estacion)
    except ErrorModulo as exc:
        return _error(exc)
    return Response(
        contenido,
        mimetype=mimetype,
        # La foto se reemplaza desde el modal: evitar que el navegador sirva una copia vieja.
        headers={"Cache-Control": "no-store"},
    )


def ctrlCURegistrarEstacion():
    """CU-01: alta de estación; el administrador se toma del token."""
    try:
        estacion = estaciones_service.crear_estacion(_datos(), g.usuario)
    except ErrorModulo as exc:
        return _error(exc)
    return (
        jsonify(
            {
                "mensaje": "Estación registrada correctamente",
                "estacion": estacion_a_dict(estacion),
            }
        ),
        201,
    )


def ctrlActualizarEstacion(id_estacion):
    """Edita datos, foto y/o estado (baja lógica) de una estación."""
    try:
        estacion = estaciones_service.actualizar_estacion(id_estacion, _datos(), g.usuario)
    except ErrorModulo as exc:
        return _error(exc)
    mensaje = (
        "Estación dada de baja. La ficha se conserva en el sistema."
        if estacion.estado == "DE_BAJA"
        else "Estación actualizada correctamente"
    )
    respuesta = {"mensaje": mensaje, "estacion": estacion_a_dict(estacion)}
    reasignacion = getattr(estacion, "_reasignacion_automatica", None)
    if reasignacion:
        respuesta["reasignacion_automatica"] = reasignacion
    activos = getattr(estacion, "_reasignacion_activos", None)
    if activos:
        respuesta["reasignacion_activos"] = activos
    return jsonify(respuesta)


def ctrlMoverSector(id_estacion):
    try:
        estacion = estaciones_service.mover_sector(id_estacion, _datos(), g.usuario)
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify(
        {
            "mensaje": "Estación movida de sector y justificada",
            "estacion": estacion_a_dict(estacion),
        }
    )


def ctrlAsignarBrigadas(id_estacion):
    """Asocia brigadas activas y libres a la estación (solo administrador)."""
    try:
        return jsonify(estaciones_service.asignar_brigadas(id_estacion, _datos()))
    except ErrorModulo as exc:
        return _error(exc)


def ctrlStockEstacion(id_estacion):
    """Existencias agrupadas por tipo (sin exponer el listado de códigos)."""
    try:
        return jsonify(inventario_service.stock_por_estacion(id_estacion))
    except ErrorModulo as exc:
        return _error(exc)


def ctrlAjustarStockEstacion(id_estacion):
    """Suma o resta existencias de un tipo con código automático y auditoría."""
    try:
        return jsonify(
            inventario_service.ajustar_stock(
                id_estacion, _datos(), getattr(g, "usuario", None)
            )
        )
    except ErrorModulo as exc:
        return _error(exc)


def ctrlCUConsultar():
    """CU-04: estaciones con unidades y recursos vigentes.

    `?incluir_bajas=1` muestra también estaciones y registros inactivos.
    """
    try:
        datos = estaciones_service.consultar(
            request.args.get("estado"),
            incluir_bajas=str(request.args.get("incluir_bajas", "")).lower()
            in ("1", "true", "si"),
        )
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify(datos)


def ctrlEstacionesCercanas(id_estacion):
    try:
        return jsonify(estaciones_service.estaciones_cercanas(id_estacion))
    except ErrorModulo as exc:
        return _error(exc)


def ctrlIncidentesAtendidos(id_estacion):
    try:
        return jsonify(estaciones_service.incidentes_atendidos(id_estacion))
    except ErrorModulo as exc:
        return _error(exc)


def ctrlRegistrarAtencion(id_estacion):
    try:
        resultado = estaciones_service.registrar_atencion(
            id_estacion, _datos(), getattr(g, "usuario", None)
        )
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({
        "mensaje": "Estación asignada al incidente",
        **resultado,
    }), 201


def ctrlRegistrarLlamada(id_estacion):
    try:
        llamada = estaciones_service.registrar_llamada(id_estacion, _datos(), g.usuario)
    except ErrorModulo as exc:
        return _error(exc)
    return jsonify({"mensaje": "Llamada registrada", "llamada": llamada}), 201


def ctrlListarLlamadas(id_estacion):
    try:
        return jsonify(estaciones_service.listar_llamadas(id_estacion))
    except ErrorModulo as exc:
        return _error(exc)
