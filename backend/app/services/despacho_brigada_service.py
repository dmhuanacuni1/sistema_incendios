"""Servicio de negocio para despacho y seguimiento de brigadas en incidentes."""

from datetime import datetime, timezone
import re
from typing import Any

from sqlalchemy import text

from app.config.database import db
from app.middleware.error_handler import ConflictError, NotFoundError
from app.models.estacion import Estacion, Recurso, Unidad
from app.models.gestion_recursos import EstacionIncidente
from app.models.incidente import Incidente
from app.models.incidente_brigada import (
    ESTADOS_ASIGNACION_BRIGADA,
    IncidenteBrigada,
)
from app.models.referencias import BrigadaRef
from app.services.referencias_service import (
    ReferenciaValidatorProtocol,
    SQLAlchemyReferenciaValidator,
)
from app.utils import esquema_compat
from app.utils.geo_utils import estimar_eta_min, extract_coordinates, haversine_km
from app.utils.validators import require_positive_int, validate_enum

META_BRIGADAS_POR_GRAVEDAD: dict[str, int] = {
    "BAJA": 1,
    "MEDIA": 1,
    "ALTA": 2,
    "CATASTROFICA": 3,
}

TRANSICIONES_ASIGNACION: dict[str, set[str]] = {
    "ASIGNADA": {"EN_CAMINO", "EN_SITIO", "LIBERADA"},
    "EN_CAMINO": {"EN_SITIO", "LIBERADA"},
    "EN_SITIO": {"LIBERADA"},
    "LIBERADA": set(),
}


_TAG_BRIGADAS_RE = re.compile(r"\[Brigadas:\s*([0-9,\s]+)\]", re.IGNORECASE)


def _liberar_recursos_de_brigada(
    id_incidente: int, id_brigada: int
) -> tuple[int, int]:
    """Retorna a DISPONIBLE unidades y recursos vinculados a la brigada liberada."""
    marca_incidente = f"Incidente #{id_incidente}"
    brigada = db.session.get(BrigadaRef, id_brigada)
    id_estacion_brigada = brigada.id_estacion if brigada is not None else None

    activas_incidente = (
        IncidenteBrigada.query.filter_by(id_incidente=id_incidente)
        .filter(
            IncidenteBrigada.estado_asignacion != "LIBERADA",
            IncidenteBrigada.id_brigada != id_brigada,
        )
        .all()
    )
    ids_otras_activas = {a.id_brigada for a in activas_incidente}
    otras_en_misma_estacion = False
    if id_estacion_brigada is not None and ids_otras_activas:
        otras_en_misma_estacion = (
            BrigadaRef.query.filter(
                BrigadaRef.id_brigada.in_(ids_otras_activas),
                BrigadaRef.id_estacion == id_estacion_brigada,
            ).first()
            is not None
        )

    ahora = datetime.now(timezone.utc)

    def procesar_items(items: list[Any], estado_en_uso: str, prefijo_retorno: str) -> int:
        liberados = 0
        for item in items:
            if getattr(item, "estado", None) != estado_en_uso:
                continue
            motivo = str(getattr(item, "motivo_estado", "") or "")
            if marca_incidente not in motivo:
                continue

            match = _TAG_BRIGADAS_RE.search(motivo)
            if match is not None:
                ids_tag = [
                    int(x.strip())
                    for x in match.group(1).split(",")
                    if x.strip().isdigit()
                ]
                if id_brigada not in ids_tag:
                    continue
                restantes_activas = [
                    bid for bid in ids_tag if bid in ids_otras_activas
                ]
                if restantes_activas:
                    nuevo_tag = f"[Brigadas: {','.join(str(x) for x in restantes_activas)}]"
                    item.motivo_estado = _TAG_BRIGADAS_RE.sub(nuevo_tag, motivo)
                    continue
            else:
                if (
                    id_estacion_brigada is None
                    or getattr(item, "id_estacion", None) != id_estacion_brigada
                    or otras_en_misma_estacion
                ):
                    continue

            item.estado = "DISPONIBLE"
            item.motivo_estado = f"{prefijo_retorno} (Brigada #{id_brigada} liberada en {marca_incidente})"
            if hasattr(item, "updated_at"):
                item.updated_at = ahora
            liberados += 1
        return liberados

    unidades = Unidad.query.filter(
        Unidad.estado == "EN_MISION",
        Unidad.motivo_estado.like(f"%{marca_incidente}%"),
    ).all()
    recursos = Recurso.query.filter(
        Recurso.estado == "EN_USO",
        Recurso.motivo_estado.like(f"%{marca_incidente}%"),
    ).all()

    u_lib = procesar_items(unidades, "EN_MISION", "Retornó a base")
    r_lib = procesar_items(recursos, "EN_USO", "Liberado")
    return u_lib, r_lib


class DespachoBrigadaService:
    """Gestiona la asignación y evolución operativa de brigadas en un incidente."""

    def __init__(
        self,
        referencias: ReferenciaValidatorProtocol | None = None,
    ) -> None:
        self._referencias = referencias or SQLAlchemyReferenciaValidator()

    def _asegurar_incidente(self, id_incidente: int) -> Incidente:
        incidente = db.session.get(Incidente, id_incidente)
        if incidente is None:
            raise NotFoundError(f"Incidente con id {id_incidente} no encontrado")
        return incidente

    def listar_por_incidente(self, id_incidente: int) -> list[IncidenteBrigada]:
        self._asegurar_incidente(id_incidente)
        return (
            IncidenteBrigada.query.filter_by(id_incidente=id_incidente)
            .order_by(IncidenteBrigada.fecha_asignacion.desc())
            .all()
        )

    def _sincronizar_estado_brigada_al_liberar(
        self, id_brigada: int, id_incidente_actual: int
    ) -> None:
        otra_activa = (
            IncidenteBrigada.query.filter_by(id_brigada=id_brigada)
            .filter(
                IncidenteBrigada.estado_asignacion != "LIBERADA",
                IncidenteBrigada.id_incidente != id_incidente_actual,
            )
            .first()
        )
        if otra_activa is not None:
            return
        brigada = db.session.get(BrigadaRef, id_brigada)
        if brigada is not None and brigada.estado == "EN_OPERACION":
            brigada.estado = "ACTIVA"
            brigada.motivo_estado = f"Liberada desde Incidente #{id_incidente_actual}"

    def _es_operador(self, usuario) -> bool:
        rol = getattr(getattr(usuario, "rol", None), "nombre_rol", None)
        return rol == "OPERADOR"

    def _estacion_del_operador(self, usuario):
        """Estación activa a cargo del operador; None para administrador/pruebas."""
        if not self._es_operador(usuario):
            return None
        esquema_compat.exigir_columna(
            "estaciones", "id_operador", "Despacho de brigadas"
        )
        id_persona = getattr(getattr(usuario, "persona", None), "id_persona", None)
        if id_persona is None:
            raise ConflictError("Tu usuario no tiene una persona asociada como operador")
        id_estacion = db.session.execute(
            text(
                "SELECT id_estacion FROM estaciones "
                "WHERE id_operador = :id AND estado = 'ACTIVA' "
                "ORDER BY id_estacion LIMIT 1"
            ),
            {"id": id_persona},
        ).scalar_one_or_none()
        if id_estacion is None:
            raise ConflictError(
                "Tu usuario no está asignado como operador de una estación activa"
            )
        return id_estacion

    def _ids_estaciones_asignadas(self, id_incidente: int) -> set[int]:
        esquema_compat.exigir_tabla(
            "estacion_incidentes", "Despacho por estaciones asignadas"
        )
        filas = (
            db.session.query(EstacionIncidente.id_estacion)
            .filter(EstacionIncidente.id_incidente == id_incidente)
            .all()
        )
        return {fila[0] for fila in filas}

    def _exigir_estacion_asignada(self, id_incidente: int, id_estacion: int) -> None:
        esquema_compat.exigir_tabla(
            "estacion_incidentes", "Despacho de brigadas por operador"
        )
        vinculo = (
            db.session.query(EstacionIncidente)
            .filter_by(id_estacion=id_estacion, id_incidente=id_incidente)
            .first()
        )
        if vinculo is not None:
            return
        estacion = db.session.get(Estacion, id_estacion)
        nombre = estacion.nombre if estacion is not None else f"#{id_estacion}"
        raise ConflictError(
            f"La estación {nombre} todavía no está asignada a este incidente. "
            "Pide al administrador que la asigne primero."
        )

    def asignar_brigada(
        self, id_incidente: int, data: dict[str, Any], usuario=None
    ) -> IncidenteBrigada:
        incidente = self._asegurar_incidente(id_incidente)
        if incidente.estado == "CERRADO":
            raise ConflictError("No se pueden asignar brigadas a un incidente CERRADO")

        id_brigada = require_positive_int(data, "id_brigada")

        # El operador despacha solo desde su estación; el administrador puede
        # usar cualquier estación, pero el incidente debe tener al menos una
        # asignada y la brigada debe pertenecer a una de ellas.
        if self._es_operador(usuario):
            id_estacion_operador = self._estacion_del_operador(usuario)
            self._exigir_estacion_asignada(id_incidente, id_estacion_operador)
            ids_permitidas = {id_estacion_operador}
            mensaje_ajena = f"Solo puedes despachar brigadas de tu estación (id {id_estacion_operador})"
        else:
            ids_permitidas = self._ids_estaciones_asignadas(id_incidente)
            if not ids_permitidas:
                raise ConflictError(
                    "El incidente todavía no tiene estaciones asignadas. "
                    "Asigna una estación antes de despachar brigadas."
                )
            mensaje_ajena = (
                "La brigada pertenece a una estación que no está asignada a este incidente"
            )

        brigada = db.session.get(BrigadaRef, id_brigada)
        if brigada is not None and brigada.id_estacion not in ids_permitidas:
            raise ConflictError(mensaje_ajena)

        asignacion_activa = (
            IncidenteBrigada.query.filter_by(id_brigada=id_brigada)
            .filter(IncidenteBrigada.estado_asignacion != "LIBERADA")
            .first()
        )
        if asignacion_activa is not None:
            if asignacion_activa.id_incidente == id_incidente:
                raise ConflictError(
                    f"La brigada {id_brigada} ya tiene una asignación activa en el incidente {id_incidente}"
                )
            raise ConflictError(
                f"La brigada {id_brigada} ya se encuentra ocupada en el incidente {asignacion_activa.id_incidente}"
            )

        self._referencias.asegurar_brigada_disponible(id_brigada)

        # =====================================================================
        # NUEVA VALIDACIÓN: Límite de brigadas permitidas según la gravedad
        # =====================================================================
        # Usamos el diccionario META_BRIGADAS_POR_GRAVEDAD que ya tienes definido arriba
        meta_brigadas = META_BRIGADAS_POR_GRAVEDAD.get(incidente.gravedad, 1)
        
        # Contamos cuántas brigadas activas tiene el incidente actualmente
        asignadas_actuales = (
            IncidenteBrigada.query.filter_by(id_incidente=id_incidente)
            .filter(IncidenteBrigada.estado_asignacion != "LIBERADA")
            .count()
        )

        if asignadas_actuales >= meta_brigadas:
            raise ConflictError(
                f"El incidente tiene gravedad {incidente.gravedad}. "
                f"El límite máximo es de {meta_brigadas} brigada(s) y ya cuenta con {asignadas_actuales} asignada(s)."
            )
        # =====================================================================

        estado_inicial = data.get("estado_asignacion", "ASIGNADA")
        validate_enum(estado_inicial, ESTADOS_ASIGNACION_BRIGADA, "estado_asignacion")

        asignacion = IncidenteBrigada(
            id_incidente=id_incidente,
            id_brigada=id_brigada,
            estado_asignacion=estado_inicial,
        )
        db.session.add(asignacion)

        if estado_inicial != "LIBERADA":
            brigada = db.session.get(BrigadaRef, id_brigada)
            if brigada is not None and brigada.estado == "ACTIVA":
                brigada.estado = "EN_OPERACION"
                brigada.motivo_estado = f"Desplegada en Incidente #{id_incidente}"

        db.session.commit()
        return asignacion
    
    def cambiar_estado_asignacion(
        self, id_incidente: int, id_brigada: int, nuevo_estado: str
    ) -> IncidenteBrigada:
        self._asegurar_incidente(id_incidente)
        validate_enum(nuevo_estado, ESTADOS_ASIGNACION_BRIGADA, "estado_asignacion")

        asignacion = (
            IncidenteBrigada.query.filter_by(
                id_incidente=id_incidente, id_brigada=id_brigada
            )
            .order_by(IncidenteBrigada.fecha_asignacion.desc())
            .first()
        )
        if asignacion is None:
            raise NotFoundError(
                f"No existe asignación de brigada {id_brigada} en el incidente {id_incidente}"
            )

        if asignacion.estado_asignacion == nuevo_estado:
            return asignacion

        permitidos = TRANSICIONES_ASIGNACION.get(asignacion.estado_asignacion, set())
        if nuevo_estado not in permitidos:
            raise ConflictError(
                f"Transición de asignación inválida: '{asignacion.estado_asignacion}' -> '{nuevo_estado}'"
            )

        asignacion.estado_asignacion = nuevo_estado
        if nuevo_estado == "LIBERADA":
            self._sincronizar_estado_brigada_al_liberar(id_brigada, id_incidente)
            _liberar_recursos_de_brigada(id_incidente, id_brigada)
        db.session.commit()
        return asignacion

    def sugerir_despacho(
        self, id_incidente: int, usuario=None
    ) -> dict[str, Any]:
        """Sugiere brigadas y estaciones asignadas al incidente, por disponibilidad.

        El operador solo ve su estación; el administrador ve cualquiera de las
        estaciones asignadas al incidente.
        """
        incidente = self._asegurar_incidente(id_incidente)
        catalogos = self._referencias.listar_catalogos()
        if self._es_operador(usuario):
            id_estacion_operador = self._estacion_del_operador(usuario)
            ids_permitidas = {id_estacion_operador}
        else:
            id_estacion_operador = None
            ids_permitidas = self._ids_estaciones_asignadas(id_incidente)

        coords_inc = extract_coordinates(incidente.ubicacion)
        if coords_inc is None and incidente.id_zona is not None:
            zona = next(
                (z for z in catalogos["zonas"] if z["id_zona"] == incidente.id_zona),
                None,
            )
            if zona:
                coords_inc = zona.get("coordenadas")

        asignaciones = self.listar_por_incidente(id_incidente)
        ids_activas_aqui = {
            a.id_brigada for a in asignaciones if a.estado_asignacion != "LIBERADA"
        }
        activas_en_incidente = len(ids_activas_aqui)
        meta_brigadas = META_BRIGADAS_POR_GRAVEDAD.get(incidente.gravedad, 1)
        faltantes = max(0, meta_brigadas - activas_en_incidente)

        def _distancia_y_eta(coords_origen: dict[str, float] | None):
            if coords_inc is None or coords_origen is None:
                return None, None
            dist = round(
                haversine_km(
                    coords_inc["lat"],
                    coords_inc["lng"],
                    coords_origen["lat"],
                    coords_origen["lng"],
                ),
                2,
            )
            return dist, estimar_eta_min(dist)

        brigadas_enriquecidas: list[dict[str, Any]] = []
        for b in catalogos["brigadas"]:
            if b.get("id_estacion") not in ids_permitidas:
                continue
            dist_km, eta_min = _distancia_y_eta(b.get("estacion_coordenadas"))
            disp = bool(
                b.get("disponible") and b["id_brigada"] not in ids_activas_aqui
            )
            brigadas_enriquecidas.append(
                {
                    **b,
                    "disponible": disp,
                    "distancia_km": dist_km,
                    "eta_min": eta_min,
                }
            )

        brigadas_ordenadas = sorted(
            brigadas_enriquecidas,
            key=lambda b: (
                0 if b["disponible"] else 1,
                b["distancia_km"] if b["distancia_km"] is not None else float("inf"),
                0 if (b.get("cantidad_miembros") or 0) > 0 else 1,
                b["id_brigada"],
            ),
        )

        brigada_recomendada = next(
            (b for b in brigadas_ordenadas if b["disponible"]), None
        )

        estaciones_cercanas: list[dict[str, Any]] = []
        for est in catalogos.get("estaciones_geo", []):
            if est.get("id_estacion") not in ids_permitidas:
                continue
            dist_km, eta_min = _distancia_y_eta(est.get("coordenadas"))
            estaciones_cercanas.append(
                {
                    **est,
                    "distancia_km": dist_km,
                    "eta_min": eta_min,
                }
            )
        estaciones_cercanas.sort(
            key=lambda e: (
                e["distancia_km"] if e["distancia_km"] is not None else float("inf"),
                e["id_estacion"],
            )
        )

        return {
            "id_incidente": incidente.id_incidente,
            "id_estacion_operador": id_estacion_operador,
            "gravedad": incidente.gravedad,
            "coordenadas_incidente": coords_inc,
            "meta_brigadas": meta_brigadas,
            "activas_en_incidente": activas_en_incidente,
            "faltantes": faltantes,
            "brigada_recomendada": brigada_recomendada,
            "brigadas": brigadas_ordenadas,
            "estaciones_cercanas": estaciones_cercanas,
        }
