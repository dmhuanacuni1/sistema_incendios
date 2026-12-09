"""Carga inicial de existencias por estación usando los servicios de dominio.

Es idempotente: cada ajuste lleva una ``clave_operacion`` determinista, así que
volver a ejecutarlo no duplica altas ni movimientos. No ejecuta DDL: exige que
la migración 011 ya esté aplicada, igual que el resto del sistema.

Uso (desde ``backend``):
    .\\venv\\Scripts\\python.exe scripts\\seed_stock_inicial.py
"""

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import create_app
from app.models.estacion import Estacion
from app.models.gestion_recursos import CatalogoRecurso
from app.models.usuario import Usuario
from app.services import inventario_service
from app.services.estaciones_service import ErrorModulo

MOTIVO = "Carga inicial de existencias disponibles para asignación"

# (id_catalogo, mínimo de existencias por estación activa)
OBJETIVOS = (
    (2, 5),   # Botiquin completo (insumo)
    (3, 1),   # Botiquín de Trauma Forestal
    (4, 2),   # Manguera (herramienta)
    (6, 2),   # Matafuegos / Batefuegos Forestal
    (7, 2),   # Mochila Aspersora 20L
    (8, 1),   # Motosierra Stihl MS 381
    (9, 1),   # Pulaski (Hacha-Azadón)
    (10, 2),  # Rastrillo McLeod
    (11, 60), # Retardante Químico de Fuego (litros)
    (12, 6),  # Retardante Químico de Fuego (Bidón 20L)
)


def _administrador():
    return Usuario.query.filter(
        Usuario.rol.has(nombre_rol="ADMINISTRADOR")
    ).first()


def _ajustar(id_estacion, id_catalogo, delta, clave, usuario):
    return inventario_service.ajustar_stock(
        id_estacion,
        {
            "id_catalogo": id_catalogo,
            "delta": delta,
            "motivo": MOTIVO,
            "clave_operacion": clave,
        },
        usuario,
    )


def cargar():
    app = create_app()
    with app.app_context():
        inventario_service.exigir_modelo("Carga inicial de stock")

        estaciones = (
            Estacion.query.filter_by(estado="ACTIVA")
            .order_by(Estacion.id_estacion)
            .all()
        )
        if not estaciones:
            print("No hay estaciones activas; no se cargaron existencias.")
            return

        catalogos = {
            item.id_catalogo: item
            for item in CatalogoRecurso.query.filter_by(activo=True).all()
        }
        faltantes = [id_catalogo for id_catalogo, _ in OBJETIVOS if id_catalogo not in catalogos]
        if faltantes:
            raise ErrorModulo(
                f"Faltan tipos de recurso en el catálogo: {', '.join(map(str, faltantes))}"
            )

        usuario = _administrador()
        altas = 0
        ya_registradas = 0

        for estacion in estaciones:
            id_estacion = estacion.id_estacion
            stock_actual = {
                fila["id_catalogo"]: fila
                for fila in inventario_service.stock_por_estacion(id_estacion)
            }

            for id_catalogo, objetivo in OBJETIVOS:
                catalogo = catalogos[id_catalogo]
                actual = int(stock_actual.get(id_catalogo, {}).get("cantidad", 0) or 0)
                falta = objetivo - actual
                if falta <= 0:
                    continue

                if catalogo.tipo_recurso == "insumo":
                    clave = f"seed-stock-v1-{id_estacion}-{id_catalogo}-lote"
                    resultado = _ajustar(
                        id_estacion, id_catalogo, falta, clave, usuario
                    )
                    if resultado.get("idempotente"):
                        ya_registradas += 1
                    else:
                        altas += 1
                    continue

                for indice in range(1, falta + 1):
                    clave = f"seed-stock-v1-{id_estacion}-{id_catalogo}-{indice}"
                    resultado = _ajustar(
                        id_estacion, id_catalogo, 1, clave, usuario
                    )
                    if resultado.get("idempotente"):
                        ya_registradas += 1
                    else:
                        altas += 1

            resumen = [
                f"{fila['nombre']}: {fila['cantidad']}"
                for fila in inventario_service.stock_por_estacion(id_estacion)
                if fila["cantidad"] > 0
            ]
            print(f"Estación {id_estacion} — {estacion.nombre}")
            print("  " + ("; ".join(resumen) if resumen else "sin existencias"))

        print(f"Altas aplicadas: {altas} · operaciones ya registradas: {ya_registradas}")


if __name__ == "__main__":
    try:
        cargar()
    except ErrorModulo as exc:
        print(f"Error: {exc.mensaje}", file=sys.stderr)
        sys.exit(1)
    except Exception as exc:  # pragma: no cover - diagnóstico de carga inicial
        print(f"Error inesperado: {exc}", file=sys.stderr)
        sys.exit(1)
