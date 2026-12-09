import { useState } from "react";

export default function ModalAsignarEstacion({
  item,
  estaciones,
  guardando,
  onCancelar,
  onGuardar,
}) {
  const [destino, setDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const sinEstacion = item.id_estacion == null;

  function enviar(evento) {
    evento.preventDefault();
    if (!destino) {
      setError("Selecciona la estación a la que quieres asignar este registro.");
      return;
    }
    if (!sinEstacion && !motivo.trim()) {
      setError("Indica el motivo del cambio de estación.");
      return;
    }
    setError("");
    onGuardar(item, {
      id_estacion: Number(destino),
      motivo: motivo.trim(),
      clave_operacion: `asignar-${item.categoria.toLowerCase()}-${item.id}-${destino}`,
    });
  }

  return (
    <div className="modal-fondo">
      <div
        className="cuenta-tarjeta modal-caja"
        role="dialog"
        aria-modal="true"
        aria-label="Asignar estación"
      >
        <h2>{sinEstacion ? "Asignar estación" : "Cambiar estación"}</h2>
        <p className="bajada">
          {item.categoria === "UNIDAD" ? "Unidad" : "Recurso"} {item.identificador} ·{" "}
          {sinEstacion ? "sin estación" : item.estacion}
        </p>
        <p>
          La asignación queda registrada con fecha, usuario y motivo. El registro aparecerá
          en la estación elegida al actualizar la consulta.
        </p>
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
                  {estacion.direccion ? ` · ${estacion.direccion}` : ""}
                </option>
              ))}
            </select>
          </label>
          {!sinEstacion && (
            <label className="campo" htmlFor="asignar-motivo">
              <span>Motivo del cambio</span>
              <textarea
                id="asignar-motivo"
                value={motivo}
                onChange={(evento) => setMotivo(evento.target.value.toUpperCase())}
                rows={3}
                maxLength={500}
                required
                placeholder="Ej. Refuerzo de dotación decide la estación Norte"
              />
            </label>
          )}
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
