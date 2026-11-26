import { useEffect, useState } from "react";
import * as estacionesService from "../../services/estacionesService";

export default function ModalReasignar({ item, onCancelar, onGuardar, guardando }) {
  const [opciones, setOpciones] = useState([]);
  const [destino, setDestino] = useState("");
  const [justificativo, setJustificativo] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let activo = true;
    estacionesService
      .cercanas(item.id_estacion)
      .then((lista) => {
        if (!activo) return;
        setOpciones(Array.isArray(lista) ? lista : []);
        if (Array.isArray(lista) && lista.length) {
          setDestino(String(lista[0].id_estacion));
        }
      })
      .catch((err) => {
        if (activo) setError(err.message);
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [item.id_estacion]);

  return (
    <div className="modal-fondo">
      <div className="cuenta-tarjeta modal-caja" role="dialog" aria-modal="true" aria-label="Reasignar a estación cercana">
        <h2>Reasignar a estación cercana</h2>
        <p className="bajada">
          {item.categoria === "UNIDAD" ? "Unidad" : "Recurso"} {item.identificador} · {item.estacion}
        </p>
        <p>
          Se muestran estaciones activas con unidades disponibles, ordenadas por distancia
          (coordenadas registradas).
        </p>
        {error && <p className="aviso">{error}</p>}
        <form
          className="form-acceso"
          onSubmit={(evento) => {
            evento.preventDefault();
            onGuardar(item, { id_estacion_destino: destino, justificativo_baja: justificativo });
          }}
        >
          {cargando && <p className="estado">Buscando estaciones cercanas…</p>}
          {!cargando && opciones.length === 0 && (
            <p className="aviso">
              No hay estaciones activas con unidades disponibles. Registra coordenadas y unidades
              en otra estación para poder reasignar.
            </p>
          )}
          {opciones.length > 0 && (
            <label className="campo" htmlFor="reasignar-destino">
              <span>Estación de destino</span>
              <select id="reasignar-destino" value={destino} onChange={(evento) => setDestino(evento.target.value)}>
                {opciones.map((estacion) => (
                  <option key={estacion.id_estacion} value={estacion.id_estacion}>
                    {estacion.nombre}
                    {estacion.distancia_km != null ? ` · ${estacion.distancia_km} km` : ""}
                    {` · ${estacion.unidades_disponibles} unidades libres`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="campo" htmlFor="reasignar-justificativo">
            <span>Justificativo de la reasignación (obligatorio)</span>
            <textarea
              id="reasignar-justificativo"
              value={justificativo}
              onChange={(evento) => setJustificativo(evento.target.value)}
              rows={3}
              maxLength={500}
              required
              placeholder="Ej. La estación original quedó sin capacidad operativa"
            />
          </label>
          <div className="acciones-form">
            <button className="boton boton-oscuro" type="submit" disabled={guardando || opciones.length === 0}>
              {guardando ? "Reasignando…" : "Reasignar"}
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
