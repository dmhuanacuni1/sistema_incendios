"""Reglas del flujo estación -> incidente -> brigada.

Se ejecutan sobre SQLite en memoria. `id_operador` no está mapeado en el ORM:
se agrega con SQL y se refresca `esquema_compat` después de `create_all`.
"""

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import text

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import create_app
from app.config.database import db
from app.middleware.error_handler import ConflictError
from app.models.brigada import Brigada
from app.models.estacion import Estacion, Recurso, Unidad
from app.models.gestion_recursos import CatalogoRecurso, EstacionIncidente
from app.models.incidente import Incidente
from app.models.incidente_brigada import IncidenteBrigada
from app.models.usuario import Persona, Rol, Usuario
from app.services import estaciones_service
from app.services.despacho_brigada_service import DespachoBrigadaService
from app.services.estaciones_service import ErrorModulo
from app.utils import esquema_compat


class AsignacionEstacionIncidentesTestCase(unittest.TestCase):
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
        db.session.execute(
            text("ALTER TABLE estaciones ADD COLUMN id_operador INTEGER")
        )
        db.session.commit()
        esquema_compat.inicializar()
        self._sembrar()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.ctx.pop()

    def _sembrar(self):
        rol_admin = Rol(id_rol=1, nombre_rol="ADMINISTRADOR")
        rol_operador = Rol(id_rol=2, nombre_rol="OPERADOR")
        persona_operador = Persona(
            id_persona=2,
            nombres="Lucía",
            apellidos="Fernández",
            tipo_persona="OPERADOR",
        )
        persona_admin = Persona(
            id_persona=8,
            nombres="Ana",
            apellidos="Roca",
            tipo_persona="ADMINISTRADOR",
        )
        db.session.add_all(
            [
                rol_admin,
                rol_operador,
                persona_operador,
                persona_admin,
                Usuario(
                    id_usuario=8,
                    id_persona=8,
                    id_rol=1,
                    nombre_usuario="admin1",
                    hash_contrasena="hash-de-prueba",
                    estado="ACTIVO",
                ),
                Usuario(
                    id_usuario=1,
                    id_persona=2,
                    id_rol=2,
                    nombre_usuario="operador1",
                    hash_contrasena="hash-de-prueba",
                    estado="ACTIVO",
                ),
                Estacion(
                    id_estacion=1,
                    nombre="Estación Sur",
                    direccion="Av. Petrolera (-17.4200, -66.1500)",
                    estado="ACTIVA",
                ),
                Estacion(
                    id_estacion=2,
                    nombre="Estación Norte",
                    direccion="Av. Banzeros (-17.3900, -66.1400)",
                    estado="ACTIVA",
                ),
                Brigada(
                    id_brigada=1,
                    nombre="Brigada Puma",
                    estado="ACTIVA",
                    id_estacion=1,
                ),
                Brigada(
                    id_brigada=2,
                    nombre="Brigada Cóndor",
                    estado="ACTIVA",
                    id_estacion=2,
                ),
                Unidad(
                    id_unidad=1,
                    codigo="UNI-001",
                    tipo="CAMION",
                    estado="DISPONIBLE",
                    id_estacion=1,
                ),
                CatalogoRecurso(
                    id_catalogo=1,
                    nombre_canonico="Manguera",
                    tipo_recurso="herramienta",
                    unidad_medida="unidades",
                    activo=True,
                ),
                Recurso(
                    id_recurso=1,
                    codigo="HER-001",
                    id_catalogo=1,
                    nombre="Manguera",
                    tipo_recurso="herramienta",
                    cantidad=2,
                    estado="DISPONIBLE",
                    id_estacion=1,
                ),
            ]
        )
        db.session.commit()
        db.session.execute(
            text("UPDATE estaciones SET id_operador = 2 WHERE id_estacion = 1")
        )
        db.session.commit()
        self.usuario_operador = db.session.get(Usuario, 1)
        self.usuario_admin = db.session.get(Usuario, 8)

    def _crear_incidente(self, ubicacion="Cerro San Pedro"):
        incidente = Incidente(
            ubicacion=ubicacion,
            gravedad="MEDIA",
            estado="ACTIVO",
            fecha_inicio=datetime.now(timezone.utc),
        )
        db.session.add(incidente)
        db.session.commit()
        return incidente.id_incidente

    def test_asignacion_rechaza_id_brigada(self):
        id_incidente = self._crear_incidente()
        with self.assertRaises(ErrorModulo) as contexto:
            estaciones_service.registrar_atencion(
                1, {"id_incidente": id_incidente, "id_brigada": 1}
            )
        self.assertEqual(contexto.exception.campo, "id_brigada")
        self.assertEqual(
            EstacionIncidente.query.filter_by(id_incidente=id_incidente).count(), 0
        )

    def test_asignacion_exige_operador_brigada_unidad_y_recurso(self):
        id_incidente = self._crear_incidente()
        disponibilidad = estaciones_service.disponibilidad_para_atencion(1)
        self.assertEqual(disponibilidad["faltantes"], [])

        resultado = estaciones_service.registrar_atencion(
            1, {"id_incidente": id_incidente}
        )
        self.assertEqual(len(resultado["incidentes"]), 1)
        self.assertEqual(resultado["disponibilidad"]["brigadas_disponibles"], 1)

        db.session.execute(
            text("UPDATE estaciones SET id_operador = NULL WHERE id_estacion = 1")
        )
        otro = self._crear_incidente("Sector Norte")
        with self.assertRaises(ErrorModulo) as contexto:
            estaciones_service.registrar_atencion(1, {"id_incidente": otro})
        self.assertIn("operador", contexto.exception.mensaje)

        db.session.execute(
            text("UPDATE estaciones SET id_operador = 2 WHERE id_estacion = 1")
        )
        unidad = db.session.get(Unidad, 1)
        unidad.estado = "EN_MISION"
        db.session.commit()
        with self.assertRaises(ErrorModulo) as contexto:
            estaciones_service.registrar_atencion(1, {"id_incidente": otro})
        self.assertIn("unidad disponible", contexto.exception.mensaje)

    def test_operador_sin_estacion_asignada_no_despacha_brigada(self):
        id_incidente = self._crear_incidente()
        servicio = DespachoBrigadaService()
        with self.assertRaises(ConflictError) as contexto:
            servicio.asignar_brigada(
                id_incidente, {"id_brigada": 1}, self.usuario_operador
            )
        self.assertIn("todavía no está asignada", str(contexto.exception))

    def test_operador_no_despacha_brigada_de_otra_estacion(self):
        id_incidente = self._crear_incidente()
        db.session.add(
            EstacionIncidente(
                id_estacion=1,
                id_incidente=id_incidente,
                fecha_atencion=datetime.now(timezone.utc),
                rol="ESTACION_ASIGNADA",
            )
        )
        db.session.commit()

        servicio = DespachoBrigadaService()
        with self.assertRaises(ConflictError) as contexto:
            servicio.asignar_brigada(
                id_incidente, {"id_brigada": 2}, self.usuario_operador
            )
        self.assertIn("de tu estación", str(contexto.exception))

    def test_operador_despacha_brigada_de_su_estacion_asignada(self):
        id_incidente = self._crear_incidente()
        db.session.add(
            EstacionIncidente(
                id_estacion=1,
                id_incidente=id_incidente,
                fecha_atencion=datetime.now(timezone.utc),
                rol="ESTACION_ASIGNADA",
            )
        )
        db.session.commit()

        asignacion = DespachoBrigadaService().asignar_brigada(
            id_incidente, {"id_brigada": 1}, self.usuario_operador
        )
        self.assertEqual(asignacion.id_brigada, 1)
        self.assertEqual(asignacion.id_incidente, id_incidente)

    def _asignar_estacion_al_incidente(self, id_incidente, id_estacion):
        db.session.add(
            EstacionIncidente(
                id_estacion=id_estacion,
                id_incidente=id_incidente,
                fecha_atencion=datetime.now(timezone.utc),
                rol="ESTACION_ASIGNADA",
            )
        )
        db.session.commit()

    def test_admin_no_despacha_sin_estacion_asignada(self):
        id_incidente = self._crear_incidente()
        with self.assertRaises(ConflictError) as contexto:
            DespachoBrigadaService().asignar_brigada(
                id_incidente, {"id_brigada": 1}, self.usuario_admin
            )
        self.assertIn("no tiene estaciones asignadas", str(contexto.exception))

    def test_admin_despacha_brigada_de_cualquier_estacion_asignada(self):
        id_incidente = self._crear_incidente()
        self._asignar_estacion_al_incidente(id_incidente, 2)

        asignacion = DespachoBrigadaService().asignar_brigada(
            id_incidente, {"id_brigada": 2}, self.usuario_admin
        )
        self.assertEqual(asignacion.id_brigada, 2)
        self.assertEqual(asignacion.id_incidente, id_incidente)

    def test_admin_no_despacha_brigada_de_estacion_ajena(self):
        id_incidente = self._crear_incidente()
        self._asignar_estacion_al_incidente(id_incidente, 1)
        with self.assertRaises(ConflictError) as contexto:
            DespachoBrigadaService().asignar_brigada(
                id_incidente, {"id_brigada": 2}, self.usuario_admin
            )
        self.assertIn("no está asignada", str(contexto.exception))
        self.assertEqual(
            IncidenteBrigada.query.filter_by(id_incidente=id_incidente).count(), 0
        )

    def test_asignar_brigadas_disponibles_a_la_estacion(self):
        resultado = estaciones_service.asignar_brigadas(
            1, {"ids_brigadas": [2, 2]}
        )
        self.assertEqual(resultado["id_estacion"], 1)
        self.assertEqual(len(resultado["brigadas"]), 1)
        self.assertEqual(db.session.get(Brigada, 2).id_estacion, 1)

    def test_asignar_brigadas_rechaza_lista_vacia(self):
        with self.assertRaises(ErrorModulo) as contexto:
            estaciones_service.asignar_brigadas(1, {"ids_brigadas": []})
        self.assertEqual(contexto.exception.campo, "ids_brigadas")

    def test_asignar_brigadas_rechaza_brigada_inactiva(self):
        brigada = db.session.get(Brigada, 2)
        brigada.estado = "INACTIVA"
        db.session.commit()
        with self.assertRaises(ErrorModulo) as contexto:
            estaciones_service.asignar_brigadas(1, {"ids_brigadas": [2]})
        self.assertIn("no está activa", contexto.exception.mensaje)
        self.assertEqual(db.session.get(Brigada, 2).id_estacion, 2)

    def test_asignar_brigadas_rechaza_brigada_desplegada(self):
        id_incidente = self._crear_incidente()
        db.session.add(
            IncidenteBrigada(
                id_incidente=id_incidente,
                id_brigada=2,
                estado_asignacion="ASIGNADA",
            )
        )
        db.session.commit()
        with self.assertRaises(ErrorModulo) as contexto:
            estaciones_service.asignar_brigadas(1, {"ids_brigadas": [2]})
        self.assertIn("desplegada", contexto.exception.mensaje)
        self.assertEqual(db.session.get(Brigada, 2).id_estacion, 2)

    def test_asignar_brigadas_rechaza_estacion_dada_de_baja(self):
        estacion = db.session.get(Estacion, 1)
        estacion.estado = "DE_BAJA"
        db.session.commit()
        with self.assertRaises(ErrorModulo) as contexto:
            estaciones_service.asignar_brigadas(1, {"ids_brigadas": [1]})
        self.assertIn("dada de baja", contexto.exception.mensaje)


if __name__ == "__main__":
    unittest.main()
