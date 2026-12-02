"""Exportación PDF/Excel del reporte de atención por estación."""

from datetime import datetime
from io import BytesIO
from xml.sax.saxutils import escape

from openpyxl import Workbook
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

from app.services import informes_excel, informes_pdf
from app.services.reportes_atencion_service import filas_planas


def _texto(valor, por_defecto="—"):
    return str(valor) if valor not in (None, "") else por_defecto


def _fecha_legible(valor):
    if not valor:
        return "—"
    texto = str(valor)
    return texto.replace("T", " ")[:16]


def _periodo(filtros):
    inicio = filtros.get("fecha_inicio") or "inicio"
    fin = filtros.get("fecha_fin") or "hoy"
    return f"{inicio} al {fin}"


def generar_pdf(datos, filtros):
    buffer = BytesIO()
    documento = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=2 * cm,
        leftMargin=2 * cm,
        topMargin=2 * cm,
        bottomMargin=2.3 * cm,
        title="Reporte de atención por estación",
        author="Vigía Territorial",
    )

    estilos = getSampleStyleSheet()
    titulo = ParagraphStyle(
        "TituloAtencion",
        parent=estilos["Title"],
        fontName="Helvetica-Bold",
        fontSize=19,
        leading=24,
        textColor=colors.HexColor("#70203D"),
    )
    subtitulo = ParagraphStyle(
        "SubtituloAtencion",
        parent=estilos["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#6B7280"),
    )
    celda = ParagraphStyle(
        "CeldaAtencion",
        parent=estilos["Normal"],
        fontName="Helvetica",
        fontSize=7.5,
        leading=9.5,
    )
    celda_negrita = ParagraphStyle(
        "CeldaAtencionFuerte",
        parent=celda,
        fontName="Helvetica-Bold",
    )

    resumen = datos.get("resumen", {})
    historia = [
        Paragraph("Reporte de atención por estación", titulo),
        Paragraph(
            f"Periodo: {escape(_periodo(filtros))} · Generado: "
            f"{datetime.now().strftime('%d/%m/%Y %H:%M')}",
            subtitulo,
        ),
        Spacer(1, 12),
        informes_pdf.crear_tabla(
            [
                ["Indicador", "Valor"],
                ["Estaciones con atención", str(resumen.get("estaciones", 0))],
                ["Incidentes atendidos", str(resumen.get("incidentes", 0))],
                ["Incidentes con brigada", str(resumen.get("con_brigada", 0))],
                [
                    "Por estado",
                    ", ".join(
                        f"{clave}: {valor}"
                        for clave, valor in (resumen.get("por_estado") or {}).items()
                    )
                    or "—",
                ],
                [
                    "Por gravedad",
                    ", ".join(
                        f"{clave}: {valor}"
                        for clave, valor in (resumen.get("por_gravedad") or {}).items()
                    )
                    or "—",
                ],
            ],
            [5 * cm, 12 * cm],
        ),
        Spacer(1, 16),
    ]

    estaciones = datos.get("estaciones", [])
    if not estaciones:
        historia.append(
            Paragraph("No hay incidentes atendidos con los filtros seleccionados.", estilos["Normal"])
        )

    anchos = [1.2 * cm, 2.4 * cm, 2.6 * cm, 4.3 * cm, 3.0 * cm, 3.5 * cm]
    encabezados = [
        "ID", "Fecha atención", "Estado / gravedad", "Zona / ubicación",
        "Brigadas", "Observaciones",
    ]

    for estacion in estaciones:
        historia.append(
            Paragraph(
                f"{escape(estacion['nombre'])} · {estacion['total_incidentes']} incidente(s)",
                celda_negrita,
            )
        )
        if estacion.get("direccion"):
            historia.append(Paragraph(escape(estacion["direccion"]), subtitulo))
        filas = [[Paragraph(escape(texto), celda) for texto in encabezados]]
        for incidente in estacion.get("incidentes", []):
            zona = incidente.get("zona") or "Sin zona"
            filas.append(
                [
                    Paragraph(escape(str(incidente["id_incidente"])), celda),
                    Paragraph(escape(_fecha_legible(incidente["fecha_atencion"])), celda),
                    Paragraph(
                        escape(f"{incidente['estado']} / {incidente['gravedad']}"), celda
                    ),
                    Paragraph(
                        escape(f"{zona} · {incidente['ubicacion']}"), celda
                    ),
                    Paragraph(escape(", ".join(incidente.get("brigadas") or [])), celda),
                    Paragraph(escape(_texto(incidente.get("observaciones"))), celda),
                ]
            )
        historia.append(informes_pdf.crear_tabla(filas, anchos))
        historia.append(Spacer(1, 14))

    documento.build(historia, onFirstPage=informes_pdf.pie_pagina, onLaterPages=informes_pdf.pie_pagina)
    return buffer.getvalue()


def generar_excel(datos, filtros):
    libro = Workbook()

    resumen = datos.get("resumen", {})
    hoja_resumen = libro.active
    hoja_resumen.title = "Resumen"
    informes_excel.agregar_fila(hoja_resumen, ["Indicador", "Valor"])
    informes_excel.agregar_fila(
        hoja_resumen, ["Periodo", _periodo(filtros)]
    )
    informes_excel.agregar_fila(
        hoja_resumen, ["Estaciones con atención", resumen.get("estaciones", 0)]
    )
    informes_excel.agregar_fila(
        hoja_resumen, ["Incidentes atendidos", resumen.get("incidentes", 0)]
    )
    informes_excel.agregar_fila(
        hoja_resumen, ["Incidentes con brigada", resumen.get("con_brigada", 0)]
    )
    for clave, valor in (resumen.get("por_estado") or {}).items():
        informes_excel.agregar_fila(hoja_resumen, [f"Estado: {clave}", valor])
    for clave, valor in (resumen.get("por_gravedad") or {}).items():
        informes_excel.agregar_fila(hoja_resumen, [f"Gravedad: {clave}", valor])
    informes_excel.agregar_fila(hoja_resumen, [])
    informes_excel.agregar_fila(hoja_resumen, ["Estación", "Incidentes atendidos"])
    fila_encabezado_estaciones = hoja_resumen.max_row
    for estacion in datos.get("estaciones", []):
        informes_excel.agregar_fila(
            hoja_resumen, [estacion["nombre"], estacion["total_incidentes"]]
        )
    informes_excel.aplicar_estilos(hoja_resumen)
    informes_excel.aplicar_estilos(hoja_resumen, fila_encabezado_estaciones)
    hoja_resumen.column_dimensions["A"].width = 34
    hoja_resumen.column_dimensions["B"].width = 24

    columnas = [
        ("estacion", "Estación"),
        ("id_incidente", "ID incidente"),
        ("fecha_atencion", "Fecha atención"),
        ("fecha_inicio", "Fecha inicio"),
        ("estado", "Estado"),
        ("gravedad", "Gravedad"),
        ("zona", "Zona de riesgo"),
        ("ubicacion", "Ubicación"),
        ("brigadas", "Brigadas"),
        ("rol", "Rol de la estación"),
        ("observaciones", "Observaciones"),
    ]
    hoja_detalle = libro.create_sheet("Atenciones")
    informes_excel.agregar_fila(hoja_detalle, [etiqueta for _, etiqueta in columnas])
    for fila in filas_planas(datos):
        informes_excel.agregar_fila(
            hoja_detalle,
            [_texto(fila.get(clave), "") for clave, _ in columnas],
        )
    informes_excel.aplicar_estilos(hoja_detalle)
    hoja_detalle.freeze_panes = "A2"
    for indice, (_, etiqueta) in enumerate(columnas, start=1):
        hoja_detalle.column_dimensions[get_column_letter(indice)].width = min(
            max(len(etiqueta) + 4, 16), 42
        )

    hoja_filtros = libro.create_sheet("Filtros")
    informes_excel.agregar_fila(hoja_filtros, ["Filtro", "Valor"])
    for clave, valor in filtros.items():
        informes_excel.agregar_fila(hoja_filtros, [clave, _texto(valor)])
    informes_excel.aplicar_estilos(hoja_filtros)
    hoja_filtros.column_dimensions["A"].width = 20
    hoja_filtros.column_dimensions["B"].width = 40

    buffer = BytesIO()
    libro.save(buffer)
    return buffer.getvalue()
