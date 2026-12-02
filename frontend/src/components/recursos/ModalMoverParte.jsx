import { useState } from "react";

export default function ModalMoverParte({ item, estaciones, guardando, onCancelar, onGuardar }) {
  const [destino, setDestino] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");

  function enviar(evento) {
    evento.preventDefault();
    const valor = Number(cantidad);
    if (!destino) {
      setError("Selecciona la estación de destino.");
      return;
    }
    if (!Number.isInteger(valor) || valor < 1 || valor > Number(item.cantidad || 0)) {
      setError(`La cantidad debe ser un entero entre 1 y ${item.cantidad || 0}.`);
      return;
    }
    if (!motivo.trim()) {
      setError("Indica el motivo del traslado.");
      return;
    }
    setError("");
    onGuardar(item, {
      id_estacion: Number(destino),
      cantidad: valor,
      motivo: motivo.trim(),
      clave_operacion: `traslado-${item.id}-${destino}-${valor}-${motivo.trim()}`,
    });
  }

  return (
    <div className="modal-fondo">
      <div className="cuenta-tarjeta modal-caja" role="dialog" aria-modal="true" aria-label="Mover parte del lote">
        <h2>Mover parte del lote</h2>
        <p className="bajada">
          {item.identificador} · {item.cantidad} {item.unidad_medida || "unidades"} · {item.estacion}
        </p>
        <p>
          Se crea un lote destino con código nuevo. El lote de origen se descuenta y el
          traslado queda registrado en el inventario.
        </p>
        {error && <p className="aviso">{error}</p>}
        <form className="form-acceso" onSubmit={enviar}>
          <label className="campo" htmlFor="mover-destino">
            <span>Estación de destino</span>
            <select id="mover-destino" value={destino} onChange={(evento) => setDestino(evento.target.value)} required>
              <option value="">Selecciona una estación</option>
              {estaciones
                .filter((estacion) => estacion.id_estacion !== item.id_estacion)
                .map((estacion) => (
                  <option key={estacion.id_estacion} value={estacion.id_estacion}>
                    {estacion.nombre}
                    {estacion.direccion ? ` · ${estacion.direccion}` : ""}
                  </option>
                ))}
            </select>
          </label>
          <label className="campo" htmlFor="mover-cantidad">
            <span>Cantidad a trasladar</span>
            <input
              id="mover-cantidad"
              type="number"
              min="1"
              max={item.cantidad}
              step="1"
              value={cantidad}
              onChange={(evento) => setCantidad(evento.target.value)}
              required
            />
          </label>
          <label className="campo" htmlFor="mover-motivo">
            <span>Motivo del traslado</span>
            <textarea
              id="mover-motivo"
              value={motivo}
              onChange={(evento) => setMotivo(evento.target.value)}
              rows={3}
              maxLength={500}
              required
              placeholder="Ej. Refuerzo de retardante para la estación Norte"
            />
          </label>
          <div className="acciones-form">
            <button className="boton boton-oscuro" type="submit" disabled={guardando}>
              {guardando ? "Trasladando…" : "Trasladar"}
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
