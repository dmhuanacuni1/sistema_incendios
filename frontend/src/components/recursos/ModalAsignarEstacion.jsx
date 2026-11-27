import { useState } from "react";

export default function ModalAsignarEstacion({
  item,
  estaciones,
  guardando,
  onCancelar,
  onGuardar,
}) {
  const [destino, setDestino] = useState("");
  const [error, setError] = useState("");

  function enviar(evento) {
    evento.preventDefault();
    if (!destino) {
      setError("Selecciona la estación a la que quieres asignar este registro.");
      return;
    }
    setError("");
    onGuardar(item, { id_estacion: Number(destino) });
  }

  return (
    <div className="modal-fondo">
      <div
        className="cuenta-tarjeta modal-caja"
        role="dialog"
        aria-modal="true"
        aria-label="Asignar estación"
      >
        <h2>Asignar estación</h2>
        <p className="bajada">
          {item.categoria === "UNIDAD" ? "Unidad" : "Recurso"} {item.identificador} · sin estación
        </p>
        <p>Elige una estación activa. El registro aparecerá en esa estación al actualizar la consulta.</p>
        {error && <p className="aviso">{error}</p>}
        <form className="form-acceso" onSubmit={enviar}>
          <label className="campo" htmlFor="asignar-estacion-destino">
            <span>Estación de destino</span>
            <select
              id="asignar-estacion-destino"
              value={destino}
              onChange={(evento) => setDestino(evento.target.value)}
              required
            >
              <option value="">Selecciona una estación</option>
              {estaciones.map((estacion) => (
                <option key={estacion.id_estacion} value={estacion.id_estacion}>
                  {estacion.nombre}
                  {estacion.sector ? ` · ${estacion.sector}` : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="acciones-form">
            <button className="boton boton-oscuro" type="submit" disabled={guardando}>
              {guardando ? "Asignando…" : "Asignar"}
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
