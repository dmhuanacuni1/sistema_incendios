import { useState } from "react";

// Códigos exactos de los CHECK de la base de datos, con etiqueta legible.
export const OPCIONES_ESTADO = {
  UNIDAD: [
    ["DISPONIBLE", "Disponible"],
    ["EN_MISION", "En servicio"],
    ["MANTENIMIENTO", "En mantenimiento"],
    ["FUERA_DE_SERVICIO", "Fuera de servicio"],
    ["DE_BAJA", "De baja"],
  ],
  RECURSO: [
    ["DISPONIBLE", "Disponible"],
    ["EN_USO", "En uso"],
    ["AGOTADO", "Agotado"],
    ["DANADO", "Dañado"],
    ["MANTENIMIENTO", "En mantenimiento"],
    ["DE_BAJA", "De baja"],
  ],
};

const CON_MOTIVO = new Set([
  "MANTENIMIENTO",
  "FUERA_DE_SERVICIO",
  "DE_BAJA",
  "DANADO",
]);

export function requiereMotivo(estado) {
  return CON_MOTIVO.has(estado);
}

export function etiquetaEstado(estado, registro) {
  if (registro?.dada_de_baja) return "De baja";
  for (const opciones of Object.values(OPCIONES_ESTADO)) {
    const encontrada = opciones.find(([codigo]) => codigo === estado);
    if (encontrada) return encontrada[1];
  }
  return estado;
}

function fechaLocalHoy() {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
}

export default function ModalCambioEstado({ item, onCancelar, onGuardar, guardando }) {
  const [estado, setEstado] = useState(item.estado);
  const [motivo, setMotivo] = useState(item.motivo_estado || "");
  const [tipoBaja, setTipoBaja] = useState(item.tipo_baja || "TEMPORAL");
  const [justificativo, setJustificativo] = useState(
    item.justificativo_baja || item.motivo_estado || ""
  );
  const [fechaReactivacion, setFechaReactivacion] = useState(
    item.fecha_reactivacion?.slice(0, 10) || ""
  );
  const opciones = OPCIONES_ESTADO[item.categoria] || [];
  // FUERA_DE_SERVICIO es un estado operativo normal; solo es baja cuando el
  // registro tiene fecha_baja (el backend guarda DE_BAJA así por el CHECK existente).
  const esBaja =
    estado === "DE_BAJA" ||
    (Boolean(item.dada_de_baja) && estado === "FUERA_DE_SERVICIO");

  return (
    <div className="modal-fondo">
      <div className="cuenta-tarjeta modal-caja" role="dialog" aria-modal="true" aria-label="Cambiar estado">
        <h2>Cambiar estado</h2>
        <p className="bajada">
          {item.categoria === "UNIDAD" ? "Unidad" : "Recurso"} {item.identificador} · {item.estacion}
        </p>
        <form
          className="form-acceso"
          onSubmit={(event) => {
            event.preventDefault();
            onGuardar(item, estado, motivo, {
              tipo_baja: tipoBaja,
              justificativo_baja: justificativo,
              fecha_reactivacion: fechaReactivacion,
            });
          }}
        >
          <label className="campo" htmlFor="cambio-estado">
            <span>Nuevo estado</span>
            <select id="cambio-estado" value={estado} onChange={(event) => setEstado(event.target.value)}>
              {opciones.map(([codigo, etiqueta]) => (
                <option key={codigo} value={codigo}>
                  {etiqueta}
                </option>
              ))}
            </select>
          </label>

          {requiereMotivo(estado) && (
            <label className="campo" htmlFor="cambio-motivo">
              <span>Motivo del cambio (obligatorio)</span>
              <textarea
                id="cambio-motivo"
                value={motivo}
                onChange={(event) => setMotivo(event.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Explica por qué se cambia el estado"
                required
              />
            </label>
          )}

          {esBaja && (
            <div className="baja-form">
              <label className="campo" htmlFor="cambio-tipo-baja">
                <span>Tipo de baja</span>
                <select id="cambio-tipo-baja" value={tipoBaja} onChange={(event) => setTipoBaja(event.target.value)}>
                  <option value="TEMPORAL">Temporal (con fecha de reactivación)</option>
                  <option value="PERMANENTE">Permanente</option>
                </select>
              </label>
              {tipoBaja === "TEMPORAL" && (
                <label className="campo" htmlFor="cambio-fecha-reactivacion">
                  <span>Fecha estimada de reactivación</span>
                  <input
                    id="cambio-fecha-reactivacion"
                    type="date"
                    min={fechaLocalHoy()}
                    value={fechaReactivacion}
                    onChange={(event) => setFechaReactivacion(event.target.value)}
                    required
                  />
                </label>
              )}
              <label className="campo" htmlFor="cambio-justificativo">
                <span>Justificativo de la baja (obligatorio)</span>
                <textarea
                  id="cambio-justificativo"
                  value={justificativo}
                  onChange={(event) => setJustificativo(event.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="Describe la razón de la baja para el reporte"
                  required
                />
              </label>
            </div>
          )}

          <div className="acciones-form">
            <button className="boton boton-oscuro" type="submit" disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar estado"}
            </button>
            <button className="boton" type="button" onClick={onCancelar} disabled={guardando}>
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
