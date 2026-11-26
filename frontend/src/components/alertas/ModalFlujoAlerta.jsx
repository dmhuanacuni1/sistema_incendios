import { useEffect, useState } from "react";
import Icono from "../layout/IconosVigia";
import * as alertasService from "../../services/alertasService";
import * as brigadasService from "../../services/brigadasService";
import { listarZonas } from "../../services/zonasService";
import { incidentesService } from "../../services/incidentesService";

/**
 * Vincula una alerta con el incidente que originó el aviso, las brigadas
 * despachadas y las zonas de riesgo involucradas (migración 009).
 */
export default function ModalFlujoAlerta({ alerta, onCerrar, onGuardado }) {
  const [incidentes, setIncidentes] = useState([]);
  const [brigadas, setBrigadas] = useState([]);
  const [zonas, setZonas] = useState([]);
  const [idIncidente, setIdIncidente] = useState("");
  const [idsBrigadas, setIdsBrigadas] = useState([]);
  const [idsZonas, setIdsZonas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");

  useEffect(() => {
    let activo = true;
    Promise.all([
      incidentesService.listar({}).then((r) => r.data || []).catch(() => []),
      brigadasService.listar({}).catch(() => []),
      listarZonas().then((r) => r.data || []).catch(() => []),
      alertasService.obtenerFlujo(alerta.id_alerta).catch(() => null),
    ]).then(([listaIncidentes, listaBrigadas, listaZonas, flujo]) => {
      if (!activo) return;
      setIncidentes(Array.isArray(listaIncidentes) ? listaIncidentes : []);
      setBrigadas(Array.isArray(listaBrigadas) ? listaBrigadas : []);
      setZonas(Array.isArray(listaZonas) ? listaZonas : []);
      if (flujo) {
        setIdIncidente(flujo.id_incidente || "");
        setIdsBrigadas((flujo.brigadas || []).map((item) => String(item.id_brigada)));
        setIdsZonas((flujo.zonas || []).map((item) => String(item.id_zona)));
      }
      setCargando(false);
    });
    return () => {
      activo = false;
    };
  }, [alerta.id_alerta]);

  function alternar(valor, lista, establecer) {
    establecer(
      lista.includes(valor) ? lista.filter((item) => item !== valor) : [...lista, valor]
    );
  }

  async function guardar(evento) {
    evento.preventDefault();
    setGuardando(true);
    setError("");
    setMensaje("");
    try {
      const respuesta = await alertasService.vincularFlujo(alerta.id_alerta, {
        id_incidente: idIncidente,
        id_brigada: idsBrigadas,
        id_zona: idsZonas,
      });
      setMensaje(respuesta.mensaje || "Flujo de alerta actualizado");
      onGuardado?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="modal-fondo">
      <div
        className="cuenta-tarjeta modal-caja modal-flujo"
        role="dialog"
        aria-modal="true"
        aria-label="Flujo de la alerta"
      >
        <div className="dash-hero-cabecera">
          <div>
            <span className="dash-etiqueta">Alerta #{alerta.id_alerta}</span>
            <h2>Gestionar flujo de la alerta</h2>
            <p className="bajada">{alerta.mensaje}</p>
          </div>
          <button type="button" className="vg-icono-boton" onClick={onCerrar} aria-label="Cerrar">
            <Icono nombre="cerrar" tamano={18} />
          </button>
        </div>

        {cargando && <p className="estado">Cargando referencias…</p>}
        {error && <p className="aviso">{error}</p>}
        {mensaje && <p className="ok">{mensaje}</p>}

        {!cargando && (
          <form className="form-acceso" onSubmit={guardar}>
            <label className="campo" htmlFor="flujo-incidente">
              <span>Incidente asociado</span>
              <select
                id="flujo-incidente"
                value={idIncidente}
                onChange={(evento) => setIdIncidente(evento.target.value)}
              >
                <option value="">Sin vincular</option>
                {incidentes.map((item) => (
                  <option key={item.id_incidente} value={item.id_incidente}>
                    #{item.id_incidente} · {item.ubicacion || "sin ubicación"}
                  </option>
                ))}
              </select>
            </label>

            <fieldset className="flujo-grupo">
              <legend>Brigadas despachadas</legend>
              {brigadas.length === 0 && <p className="estado">No hay brigadas registradas.</p>}
              {brigadas.map((brigada) => (
                <label className="flujo-opcion" key={brigada.id_brigada}>
                  <input
                    type="checkbox"
                    checked={idsBrigadas.includes(String(brigada.id_brigada))}
                    onChange={() =>
                      alternar(String(brigada.id_brigada), idsBrigadas, setIdsBrigadas)
                    }
                  />
                  <span>
                    {brigada.nombre}
                    {brigada.estado ? ` · ${brigada.estado}` : ""}
                  </span>
                </label>
              ))}
            </fieldset>

            <fieldset className="flujo-grupo">
              <legend>Zonas de riesgo involucradas</legend>
              {zonas.length === 0 && <p className="estado">No hay zonas registradas.</p>}
              {zonas.map((zona) => (
                <label className="flujo-opcion" key={zona.id_zona}>
                  <input
                    type="checkbox"
                    checked={idsZonas.includes(String(zona.id_zona))}
                    onChange={() => alternar(String(zona.id_zona), idsZonas, setIdsZonas)}
                  />
                  <span>
                    {zona.nombre}
                    {zona.nivel_riesgo ? ` · riesgo ${zona.nivel_riesgo}` : ""}
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="acciones-form">
              <button type="submit" className="boton boton-oscuro" disabled={guardando}>
                <Icono nombre="check" tamano={16} /> {guardando ? "Guardando…" : "Guardar vínculos"}
              </button>
              <button type="button" className="boton" onClick={onCerrar} disabled={guardando}>
                Cerrar
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
