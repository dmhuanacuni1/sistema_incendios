import { useState, useEffect } from "react";
import AppLayout from "../../components/layout/AppLayout";
import Icono from "../../components/layout/IconosVigia";
import ModalFlujoAlerta from "../../components/alertas/ModalFlujoAlerta";
import { obtenerHistorial } from "../../services/alertasService";

function claseTipo(tipo = "") {
  if (tipo.includes("ROJA")) return "alerta-roja";
  if (tipo.includes("AMARILLA")) return "alerta-amarilla";
  return "alerta-verde";
}

export default function HistorialAlertasPage() {
  const [historial, setHistorial] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [flujo, setFlujo] = useState(null);

  async function cargar() {
    setCargando(true);
    setError("");
    try {
      setHistorial(await obtenerHistorial());
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargar();
  }, []);

  return (
    <AppLayout ancha suelta>
      <section className="cuenta-tarjeta cuenta-tarjeta-ancha">
        <div className="alertas-cabecera">
          <div>
            <span className="dash-etiqueta">Iteración 6 · notificaciones</span>
            <h1>Historial de Alertas y Notificaciones</h1>
            <p className="bajada">
              Vincula cada alerta con el incidente, las brigadas despachadas y las zonas
              de riesgo involucradas.
            </p>
          </div>
          <button type="button" className="vg-boton-secundario" onClick={cargar} disabled={cargando}>
            <Icono nombre="capas" tamano={16} /> Actualizar
          </button>
        </div>

        {error && <p className="aviso">{error}</p>}
        {cargando && <p className="estado">Cargando historial…</p>}
        {!cargando && historial.length === 0 && (
          <p className="estado">No hay alertas registradas en el sistema.</p>
        )}

        {!cargando && historial.length > 0 && (
          <div className="tabla-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Incidente</th>
                  <th>Tipo</th>
                  <th>Mensaje</th>
                  <th>Fecha</th>
                  <th>Flujo</th>
                </tr>
              </thead>
              <tbody>
                {historial.map((item) => (
                  <tr key={item.id_alerta}>
                    <td data-etiqueta="ID">#{item.id_alerta}</td>
                    <td data-etiqueta="Incidente">
                      {item.id_incidente ? `#${item.id_incidente}` : "Sin vincular"}
                    </td>
                    <td data-etiqueta="Tipo">
                      <span className={`alerta-tipo ${claseTipo(item.tipo)}`}>{item.tipo}</span>
                    </td>
                    <td data-etiqueta="Mensaje">{item.mensaje}</td>
                    <td data-etiqueta="Fecha">{new Date(item.fecha_hora).toLocaleString()}</td>
                    <td>
                      <button
                        type="button"
                        className="boton boton-oscuro"
                        onClick={() => setFlujo(item)}
                      >
                        <Icono nombre="capas" tamano={15} /> Gestionar flujo
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {flujo && (
        <ModalFlujoAlerta
          alerta={flujo}
          onCerrar={() => setFlujo(null)}
          onGuardado={cargar}
        />
      )}
    </AppLayout>
  );
}
