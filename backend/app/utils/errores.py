"""Errores de validación y de disponibilidad de esquema compartidos por los servicios."""


class ErrorApp(Exception):
    """Error de aplicación con código HTTP asociado."""

    def __init__(self, mensaje, codigo=400):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.codigo = codigo


class ErrorModulo(ErrorApp):
    """Error de validación o persistencia con el campo responsable."""

    def __init__(self, mensaje, campo=None, codigo=400):
        super().__init__(mensaje, codigo=codigo)
        self.campo = campo


class ErrorEsquema(ErrorModulo):
    """La función solicitada necesita la migración aditiva 009."""

    def __init__(self, etiqueta):
        super().__init__(
            f"{etiqueta}: esta función requiere aplicar la migración 009 en la base de datos",
            codigo=503,
        )
