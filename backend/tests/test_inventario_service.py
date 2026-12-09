"""Reglas del modelo de producción de recursos (migración 011).

Se ejecutan sobre SQLite en memoria con el esquema ORM completo. Como
`esquema_compat` cachea las columnas al crear la app (antes de `create_all`),
hay que volver a inicializarlo después de crear las tablas.
"""

import sys
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import create_app
from app.config.database import db
from app.models.estacion import Estacion, Recurso
from app.models.gestion_recursos import AsignacionActivo, CatalogoRecurso, MovimientoInventario
from app.services import inventario_service
from app.services.estaciones_service import ErrorModulo
from app.utils import esquema_compat


class InventarioServiceTestCase(unittest.TestCase):
    def setUp(self):
        self.app = create_app(
            {
                "TESTING": True,
                "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
            }
        )
        self.ctx = self.app.app_context()
        self.ctx.push()
        db.create_all()
        esquema_compat.inicializar()

        self.centro = Estacion(nombre="Centro", direccion="Av. 1", estado="ACTIVA")
        self.norte = Estacion(nombre="Norte", direccion="Av. 2", estado="ACTIVA")
        db.session.add_all([self.centro, self.norte])
        db.session.flush()
        self.catalogo_herramienta = CatalogoRecurso(
            nombre_canonico="Manguera",
            tipo_recurso="herramienta",
            unidad_medida="unidades",
            activo=True,
        )
        self.catalogo_insumo = CatalogoRecurso(
            nombre_canonico="Retardante",
            tipo_recurso="insumo",
            unidad_medida="litros",
            activo=True,
        )
        db.session.add_all([self.catalogo_herramienta, self.catalogo_insumo])
        db.session.commit()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.ctx.pop()

    def _crear_recurso(self, catalogo, codigo, cantidad, id_estacion):
        registro = Recurso(
            codigo=codigo,
            id_catalogo=catalogo.id_catalogo,
            nombre=catalogo.nombre_canonico,
            tipo_recurso=catalogo.tipo_recurso,
            cantidad=cantidad,
            estado="DISPONIBLE",
            id_estacion=None,
        )
        db.session.add(registro)
        db.session.flush()
        if id_estacion is not None:
            inventario_service.registrar_asignacion_inicial(
                registro, "RECURSO", id_estacion
            )
        db.session.commit()
        return registro

    def test_nombre_repetido_en_distinta_estacion(self):
        """El nombre puede repetirse: la identidad es el código del objeto."""
        primero = self._crear_recurso(
            self.catalogo_herramienta, "HER-0001", 1, self.centro.id_estacion
        )
        segundo = self._crear_recurso(
            self.catalogo_herramienta, "HER-0002", 1, self.norte.id_estacion
        )

        self.assertEqual(primero.nombre, segundo.nombre)
        self.assertNotEqual(primero.codigo, segundo.codigo)
        self.assertEqual(Recurso.query.filter_by(nombre="Manguera").count(), 2)

    def test_codigo_duplicado(self):
        """Un código ya usado se rechaza aunque el nombre sea distinto."""
        self._crear_recurso(self.catalogo_herramienta, "HER-0001", 1, self.centro.id_estacion)

        with self.assertRaises(ErrorModulo) as salida:
            inventario_service.normalizar_codigo("her-0001")
        self.assertIn("ya existe", salida.exception.mensaje)
        self.assertEqual(Recurso.query.count(), 1)

    def test_historial_asignaciones(self):
        """Cada cambio de estación cierra la asignación anterior y abre una nueva."""
        recurso = self._crear_recurso(
            self.catalogo_herramienta, "HER-0001", 1, self.centro.id_estacion
        )
        resultado = inventario_service.asignar_activo(
            "recurso",
            recurso.id_recurso,
            {
                "id_estacion": self.norte.id_estacion,
                "motivo": "Refuerzo de dotación",
            },
        )

        historial = inventario_service.historial_asignaciones(
            "recurso", recurso.id_recurso
        )
        vigentes = [item for item in historial if item["vigente"]]
        self.assertEqual(len(historial), 2)
        self.assertEqual(len(vigentes), 1)
        self.assertEqual(vigentes[0]["id_estacion"], self.norte.id_estacion)
        self.assertEqual(vigentes[0]["estacion"], "Norte")
        self.assertEqual(resultado["reasignado_desde"], "Centro")
        self.assertEqual(
            AsignacionActivo.query.filter_by(
                categoria="RECURSO", id_activo=recurso.id_recurso
            ).count(),
            2,
        )

    def test_traslado_parcial_de_insumo(self):
        """Mover parte de un lote crea lote destino, descuenta origen y audita."""
        lote = self._crear_recurso(
            self.catalogo_insumo, "INS-0001", 10, self.centro.id_estacion
        )
        resultado = inventario_service.mover_parte_recurso(
            lote.id_recurso,
            {
                "id_estacion": self.norte.id_estacion,
                "cantidad": 4,
                "motivo": "Refuerzo de retardante",
            },
        )

        self.assertEqual(resultado["origen"]["cantidad"], 6)
        self.assertEqual(resultado["destino"]["cantidad"], 4)
        self.assertNotEqual(resultado["destino"]["codigo"], lote.codigo)
        self.assertEqual(Recurso.query.count(), 2)

        movimientos = inventario_service.movimientos_recurso(lote.id_recurso)
        tipos = [item["tipo_movimiento"] for item in movimientos]
        self.assertIn("ASIGNACION", tipos)
        self.assertIn("TRASLADO_PARCIAL", tipos)
        traslado = next(
            item for item in movimientos if item["tipo_movimiento"] == "TRASLADO_PARCIAL"
        )
        self.assertEqual(traslado["cantidad"], 4)
        self.assertEqual(traslado["destino"], "Norte")
        self.assertEqual(MovimientoInventario.query.count(), 2)

        destino = db.session.get(Recurso, traslado["id_lote_destino"])
        asignaciones = AsignacionActivo.query.filter_by(
            categoria="RECURSO", id_activo=destino.id_recurso, fecha_hasta=None
        ).all()
        self.assertEqual(len(asignaciones), 1)
        self.assertEqual(asignaciones[0].id_estacion, self.norte.id_estacion)


    def test_stock_agrupado_por_catalogo_sin_listar_codigos(self):
        self._crear_recurso(
            self.catalogo_herramienta, "HER-0001", 1, self.centro.id_estacion
        )
        self._crear_recurso(
            self.catalogo_herramienta, "HER-0002", 1, self.centro.id_estacion
        )
        self._crear_recurso(
            self.catalogo_insumo, "INS-0001", 10, self.centro.id_estacion
        )

        stock = inventario_service.stock_por_estacion(self.centro.id_estacion)
        por_nombre = {fila["nombre"]: fila for fila in stock}
        self.assertEqual(por_nombre["Manguera"]["cantidad"], 2)
        self.assertEqual(por_nombre["Manguera"]["registros"], 2)
        self.assertEqual(por_nombre["Retardante"]["cantidad"], 10)
        self.assertTrue(all("codigo" not in fila for fila in stock))

    def test_ajuste_stock_insumo_suma_y_resta_lote(self):
        lote = self._crear_recurso(
            self.catalogo_insumo, "INS-0001", 5, self.centro.id_estacion
        )

        suma = inventario_service.ajustar_stock(
            self.centro.id_estacion,
            {"id_catalogo": self.catalogo_insumo.id_catalogo, "delta": 3},
        )
        self.assertEqual(suma["item"]["cantidad"], 8)
        self.assertEqual(db.session.get(Recurso, lote.id_recurso).cantidad, 8)
        self.assertEqual(Recurso.query.count(), 1)

        resta = inventario_service.ajustar_stock(
            self.centro.id_estacion,
            {"id_catalogo": self.catalogo_insumo.id_catalogo, "delta": -2},
        )
        self.assertEqual(resta["item"]["cantidad"], 6)
        ajustes = [
            item
            for item in inventario_service.movimientos_recurso(lote.id_recurso)
            if item["tipo_movimiento"] == "AJUSTE"
        ]
        self.assertEqual(len(ajustes), 2)

    def test_ajuste_stock_equipo_crea_da_de_baja_y_reactiva(self):
        alta = inventario_service.ajustar_stock(
            self.centro.id_estacion,
            {
                "id_catalogo": self.catalogo_herramienta.id_catalogo,
                "delta": 1,
                "motivo": "Refuerzo de dotación",
            },
        )
        self.assertEqual(alta["item"]["cantidad"], 1)
        creado = Recurso.query.one()
        self.assertTrue(creado.codigo.startswith("HER-"))
        self.assertEqual(creado.cantidad, 1)

        baja = inventario_service.ajustar_stock(
            self.centro.id_estacion,
            {
                "id_catalogo": self.catalogo_herramienta.id_catalogo,
                "delta": -1,
                "motivo": "Retiro por desgaste",
            },
        )
        self.assertEqual(baja["item"]["cantidad"], 0)
        self.assertEqual(db.session.get(Recurso, creado.id_recurso).estado, "DE_BAJA")

        alta_nueva = inventario_service.ajustar_stock(
            self.centro.id_estacion,
            {
                "id_catalogo": self.catalogo_herramienta.id_catalogo,
                "delta": 1,
                "motivo": "Reposición",
            },
        )
        self.assertEqual(alta_nueva["item"]["cantidad"], 1)
        self.assertEqual(Recurso.query.count(), 1)
        self.assertEqual(db.session.get(Recurso, creado.id_recurso).estado, "DISPONIBLE")
        tipos = [
            item["tipo_movimiento"]
            for item in inventario_service.movimientos_recurso(creado.id_recurso)
        ]
        self.assertIn("ASIGNACION", tipos)
        self.assertIn("BAJA", tipos)
        self.assertIn("ALTA", tipos)

    def test_ajuste_stock_rechaza_delta_cero(self):
        with self.assertRaises(ErrorModulo) as salida:
            inventario_service.ajustar_stock(
                self.centro.id_estacion,
                {"id_catalogo": self.catalogo_insumo.id_catalogo, "delta": 0},
            )
        self.assertEqual(salida.exception.campo, "delta")


if __name__ == "__main__":
    unittest.main()
