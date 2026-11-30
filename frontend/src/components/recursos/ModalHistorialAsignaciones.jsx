import { useEffect, useState } from "react";
import * as estacionesService from "../../services/estacionesService";

function fechaLegible(valor) {
  if (!valor) return "—";
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? valor : fecha.toLocaleString();
}

export default function ModalHistorialAsignaciones({ item, onCerrar }) {
  const [historial, setHistorial] = useState([]);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let activo = true;
    estacionesService
      .historialAsignaciones(item.categoria.toLowerCase(), item.id)
      .then((respuesta) => {
        if (activo) setHistorial(respuesta.historial || []);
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
  }, [item]);

  return (
    <div className="modal-fondo">
      <div className="cuenta-tarjeta modal-caja" role="dialog" aria-modal="true" aria-label="Historial de asignaciones">
        <h2>Historial de asignaciones</h2>
        <p className="bajada">{item.identificador}</p>
        {error && <p className="aviso">{error}</p>}
        {cargando && <p className="estado">Cargando historial…</p>}
        {!cargando && historial.length === 0 && <p className="estado">Sin asignaciones registradas.</p>}
        {historial.length > 0 && (
          <ol className="dash-timeline">
            {historial.map((asignacion) => (
              <li key={asignacion.id_asignacion}>
                <strong>{asignacion.estacion}</strong>
                <small>
                  Desde {fechaLegible(asignacion.fecha_desde)} · Hasta{" "}
                  {fechaLegible(asignacion.fecha_hasta)}
                  {asignacion.vigente ? " (vigente)" : ""}
                </small>
                {asignacion.motivo && <p>{asignacion.motivo}</p>}
              </li>
            ))}
          </ol>
        )}
        <div className="acciones-form">
          <button className="boton" type="button" onClick={onCerrar}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
