"""Controladores de los reportes operativos (bajas y atención por estación)."""

from flask import jsonify, request, Response

from app.services import reportes_atencion_archivos, reportes_atencion_service, reportes_service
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


def atencion_estaciones():
    try:
        datos = reportes_atencion_service.consultar(request.args)
    except ErrorModulo as exc:
        return jsonify({"error": exc.mensaje, "campo": exc.campo}), exc.codigo

    formato = str(request.args.get("formato", "")).strip().lower()
    if formato in ("pdf", "excel", "xlsx"):
        es_excel = formato in ("excel", "xlsx")
        contenido = (
            reportes_atencion_archivos.generar_excel(datos, datos["filtros"])
            if es_excel
            else reportes_atencion_archivos.generar_pdf(datos, datos["filtros"])
        )
        return Response(
            contenido,
            mimetype=(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                if es_excel
                else "application/pdf"
            ),
            headers={
                "Content-Disposition": (
                    'attachment; filename="reporte_atencion_estaciones.xlsx"'
                    if es_excel
                    else 'attachment; filename="reporte_atencion_estaciones.pdf"'
                ),
                "Cache-Control": "no-store",
            },
        )
    return jsonify(datos)
