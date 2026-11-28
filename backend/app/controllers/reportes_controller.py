"""Controlador del reporte de bajas de estaciones, unidades y recursos."""

from flask import jsonify, request, Response

from app.services import reportes_service
from app.services.estaciones_service import ErrorModulo


def bajas():
    try:
        filas = reportes_service.consultar_bajas(request.args)
    except ErrorModulo as exc:
        return jsonify({"error": exc.mensaje, "campo": exc.campo}), exc.codigo

    if str(request.args.get("formato", "")).lower() == "csv":
        return Response(
            "\ufeff" + reportes_service.a_csv(filas),
            mimetype="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": 'attachment; filename="reporte_bajas.csv"',
                "Cache-Control": "no-store",
            },
        )
    return jsonify({"resumen": reportes_service.resumen_bajas(filas), "bajas": filas})
