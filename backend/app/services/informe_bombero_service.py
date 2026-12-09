"""Servicio de negocio para informes de bombero en campo."""

from typing import Any

from app.config.database import db
from app.middleware.error_handler import ConflictError, NotFoundError, ValidationError
from app.models.incidente import Incidente
from app.models.informe_bombero import InformeBombero
from app.services.evaluacion_dano_service import EvaluacionDanoService
from app.services.referencias_service import (
    ReferenciaValidatorProtocol,
    SQLAlchemyReferenciaValidator,
)
from app.utils.validators import require_non_empty_str, require_positive_int
from app.views.incidentes_view import (
    MARCADOR_INFORME_FINAL,
    es_informe_final,
    limpiar_observaciones_informe,
)


def _formatear_observaciones(observaciones: Any, es_final: bool) -> str | None:
    """Agrega o limpia el marcador interno de informe final sin alterar el esquema SQL."""
    texto = str(observaciones).strip() if observaciones is not None else ""
    texto = limpiar_observaciones_informe(texto) or ""
    if es_final:
        return f"{MARCADOR_INFORME_FINAL}\n{texto}" if texto else MARCADOR_INFORME_FINAL
    return texto or None


class InformeBomberoService:
    """Gestiona la bitácora de informes de campo por incidente."""

    def __init__(
        self,
        referencias: ReferenciaValidatorProtocol | None = None,
        evaluacion_service: EvaluacionDanoService | None = None,
    ) -> None:
        self._referencias = referencias or SQLAlchemyReferenciaValidator()
        self._evaluaciones = evaluacion_service or EvaluacionDanoService()

    def _asegurar_incidente(self, id_incidente: int) -> Incidente:
        incidente = db.session.get(Incidente, id_incidente)
        if incidente is None:
            raise NotFoundError(f"Incidente con id {id_incidente} no encontrado")
        return incidente

    def listar_por_incidente(self, id_incidente: int) -> list[InformeBombero]:
        self._asegurar_incidente(id_incidente)
        return (
            InformeBombero.query.filter_by(id_incidente=id_incidente)
            .order_by(InformeBombero.fecha_hora.desc())
            .all()
        )

    def crear_informe(self, id_incidente: int, data: dict[str, Any]) -> InformeBombero:
        incidente = self._asegurar_incidente(id_incidente)
        if incidente.estado == "CERRADO":
            raise ConflictError(
                "No se pueden registrar nuevos informes en un incidente CERRADO"
            )
        id_bombero = require_positive_int(data, "id_bombero")
        self._referencias.asegurar_persona(id_bombero, "Bombero")

        acciones = require_non_empty_str(data, "acciones")
        es_final = bool(data.get("es_final", False))
        if es_final:
            existente = (
                InformeBombero.query.filter_by(id_incidente=id_incidente)
                .filter(
                    InformeBombero.observaciones.like(f"{MARCADOR_INFORME_FINAL}%")
                )
                .first()
            )
            if existente is not None:
                raise ConflictError(
                    "Ya existe un informe final para este incidente. Edítalo antes del cierre."
                )

        informe = InformeBombero(
            id_incidente=id_incidente,
            id_bombero=id_bombero,
            acciones=acciones,
            observaciones=_formatear_observaciones(data.get("observaciones"), es_final),
            evidencia=data.get("evidencia"),
        )
        db.session.add(informe)

        evaluacion_payload = data.get("evaluacion_danos")
        if evaluacion_payload is not None:
            if not isinstance(evaluacion_payload, dict):
                raise ValidationError(
                    "El campo 'evaluacion_danos' debe ser un objeto JSON"
                )
            if evaluacion_payload:
                self._evaluaciones.upsert_en_sesion(id_incidente, evaluacion_payload)

        db.session.commit()
        return informe

    def actualizar_informe(
        self, id_incidente: int, id_informe: int, data: dict[str, Any]
    ) -> InformeBombero:
        """Permite editar un informe (p. ej. el informe final del operador) antes del cierre."""
        incidente = self._asegurar_incidente(id_incidente)
        if incidente.estado == "CERRADO":
            raise ConflictError(
                "No se puede editar un informe en un incidente CERRADO"
            )

        informe = InformeBombero.query.filter_by(
            id_informe=id_informe, id_incidente=id_incidente
        ).first()
        if informe is None:
            raise NotFoundError(
                f"Informe {id_informe} no encontrado en el incidente {id_incidente}"
            )

        era_final = es_informe_final(informe)

        if data.get("id_bombero") is not None:
            id_bombero = require_positive_int(data, "id_bombero")
            self._referencias.asegurar_persona(id_bombero, "Bombero")
            informe.id_bombero = id_bombero

        if "acciones" in data:
            informe.acciones = require_non_empty_str(data, "acciones")

        if "observaciones" in data:
            informe.observaciones = _formatear_observaciones(
                data.get("observaciones"), era_final
            )

        if "evidencia" in data:
            informe.evidencia = data.get("evidencia")

        evaluacion_payload = data.get("evaluacion_danos")
        if evaluacion_payload is not None:
            if not isinstance(evaluacion_payload, dict):
                raise ValidationError(
                    "El campo 'evaluacion_danos' debe ser un objeto JSON"
                )
            if evaluacion_payload:
                self._evaluaciones.upsert_en_sesion(id_incidente, evaluacion_payload)

        db.session.commit()
        return informe
