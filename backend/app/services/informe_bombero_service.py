"""Servicio de negocio para informes de bombero en campo."""

import json
from typing import Any

from app.config.database import db
from app.middleware.error_handler import (
    AppError,
    ConflictError,
    NotFoundError,
    ValidationError,
)
from app.models.evaluacion_dano import EvaluacionDano, NIVELES_DANO
from app.models.incidente import Incidente
from app.models.incidente_brigada import IncidenteBrigada
from app.models.informe_bombero import InformeBombero
from app.models.referencias import BrigadaMiembroRef
from app.services.evaluacion_dano_service import EvaluacionDanoService
from app.services.referencias_service import (
    ReferenciaValidatorProtocol,
    SQLAlchemyReferenciaValidator,
)
from app.utils.validators import require_non_empty_str, require_positive_int
from app.views.incidentes_view import (
    MARCADOR_INFORME_FINAL,
    es_informe_final,
    extraer_danos_campo,
    limpiar_observaciones_informe,
)


def _normalizar_danos_campo(raw: Any) -> dict[str, Any] | None:
    """Valida y normaliza un reporte preliminar de daños registrado por un bombero."""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise ValidationError("El campo 'danos_campo' debe ser un objeto JSON")
    tipo = str(raw.get("tipo_dano") or "").strip()
    if not tipo:
        return None
    nivel = str(raw.get("nivel_dano") or "MODERADO").strip().upper()
    if nivel not in NIVELES_DANO:
        raise ValidationError(
            f"Nivel de daño en campo inválido: '{nivel}'. Permitidos: {', '.join(NIVELES_DANO)}"
        )
    try:
        costo = float(raw.get("costo_estimado") or 0)
    except (TypeError, ValueError):
        raise ValidationError("El campo 'costo_estimado' de daños en campo debe ser numérico")
    if costo < 0:
        raise ValidationError("El campo 'costo_estimado' de daños en campo no puede ser negativo")
    desc = str(raw.get("descripcion") or "").strip() or None
    return {
        "tipo_dano": tipo,
        "nivel_dano": nivel,
        "costo_estimado": round(costo, 2),
        "descripcion": desc,
    }


def _formatear_observaciones(
    observaciones: Any,
    es_final: bool,
    danos_campo: dict[str, Any] | None = None,
) -> str | None:
    """Agrega marcadores internos de informe final y/o daños de campo sin alterar el esquema SQL."""
    texto = str(observaciones).strip() if observaciones is not None else ""
    texto = limpiar_observaciones_informe(texto) or ""
    partes: list[str] = []
    if es_final:
        partes.append(MARCADOR_INFORME_FINAL)
    if texto:
        partes.append(texto)
    if danos_campo:
        partes.append(
            f"[DANOS_CAMPO:{json.dumps(danos_campo, ensure_ascii=False, separators=(',', ':'))}]"
        )
    return "\n".join(partes) if partes else None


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

    def _asegurar_bombero_participo(self, id_incidente: int, id_persona: int) -> None:
        """Verifica que el bombero pertenezca a una brigada asignada al incidente."""
        brigadas_inc = [
            fila[0]
            for fila in db.session.query(IncidenteBrigada.id_brigada)
            .filter_by(id_incidente=id_incidente)
            .all()
        ]
        if not brigadas_inc:
            raise AppError(
                "Solo los bomberos pertenecientes a una brigada asignada a este incidente pueden registrar informes y daños en campo.",
                status_code=403,
            )
        participo = (
            BrigadaMiembroRef.query.filter(
                BrigadaMiembroRef.id_persona == id_persona,
                BrigadaMiembroRef.estado == "ACTIVO",
                BrigadaMiembroRef.id_brigada.in_(brigadas_inc),
            ).first()
            is not None
        )
        if not participo:
            raise AppError(
                "Solo los bomberos pertenecientes a una brigada asignada a este incidente pueden registrar informes y daños en campo.",
                status_code=403,
            )

    def crear_informe(self, id_incidente: int, data: dict[str, Any]) -> InformeBombero:
        incidente = self._asegurar_incidente(id_incidente)
        if incidente.estado == "CERRADO":
            raise ConflictError(
                "No se pueden registrar nuevos informes en un incidente CERRADO"
            )
        id_bombero = require_positive_int(data, "id_bombero")
        self._referencias.asegurar_persona(id_bombero, "Bombero")

        if data.get("_validar_participacion_bombero"):
            self._asegurar_bombero_participo(id_incidente, id_bombero)

        acciones = require_non_empty_str(data, "acciones")
        es_final = bool(data.get("es_final", False))
        evaluacion_payload = data.get("evaluacion_danos")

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
            ya_tiene_eval = (
                EvaluacionDano.query.filter_by(id_incidente=id_incidente).first()
                is not None
            )
            tiene_eval_payload = (
                isinstance(evaluacion_payload, dict)
                and bool(str(evaluacion_payload.get("tipo_dano") or "").strip())
            )
            if not tiene_eval_payload and not ya_tiene_eval:
                raise ValidationError(
                    "El informe final debe incluir obligatoriamente una evaluación de daños consolidada"
                )

        danos_campo = (
            None
            if es_final
            else _normalizar_danos_campo(data.get("danos_campo"))
        )

        informe = InformeBombero(
            id_incidente=id_incidente,
            id_bombero=id_bombero,
            acciones=acciones,
            observaciones=_formatear_observaciones(
                data.get("observaciones"), es_final, danos_campo
            ),
            evidencia=data.get("evidencia"),
        )
        db.session.add(informe)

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
        danos_campo_prev = extraer_danos_campo(informe.observaciones)

        if data.get("id_bombero") is not None:
            id_bombero = require_positive_int(data, "id_bombero")
            self._referencias.asegurar_persona(id_bombero, "Bombero")
            informe.id_bombero = id_bombero

        if "acciones" in data:
            informe.acciones = require_non_empty_str(data, "acciones")

        if "observaciones" in data or "danos_campo" in data:
            obs_base = (
                data.get("observaciones")
                if "observaciones" in data
                else limpiar_observaciones_informe(informe.observaciones)
            )
            danos_campo_nuevo = (
                None
                if era_final
                else (
                    _normalizar_danos_campo(data.get("danos_campo"))
                    if "danos_campo" in data
                    else danos_campo_prev
                )
            )
            informe.observaciones = _formatear_observaciones(
                obs_base, era_final, danos_campo_nuevo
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
