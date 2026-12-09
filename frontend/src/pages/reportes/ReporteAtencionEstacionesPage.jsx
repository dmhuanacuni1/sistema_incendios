import { useEffect, useState } from "react";
import AppLayout from "../../components/layout/AppLayout";
import Icono from "../../components/layout/IconosVigia";
import * as estacionesService from "../../services/estacionesService";

const VACIO = {
  id_estacion: "",
  fecha_inicio: "",
  fecha_fin: "",
  estado: "",
  gravedad: "",
  q: "",
};

const ESTADOS = ["ACTIVO", "CONTROLADO", "EXTINGUIDO", "CERRADO"];
const GRAVEDADES = ["BAJA", "MEDIA", "ALTA", "CATASTROFICA"];

function fechaLegible(valor) {
  if (!valor) return "—";
  const texto = String(valor).replace("T", " ");
  const fecha = new Date(texto);
  return Number.isNaN(fecha.getTime()) ? texto.slice(0, 16) : fecha.toLocaleString();
}

function descargarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(url);
}

export default function ReporteAtencionEstacionesPage() {
  const [filtros, setFiltros] = useState(VACIO);
  const [catalogo, setCatalogo] = useState([]);
  const [datos, setDatos] = useState({ resumen: {}, estaciones: [] });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [descargando, setDescargando] = useState("");
  const [abiertas, setAbiertas] = useState({});

  async function cargar(actuales = filtros) {
    setCargando(true);
    setError("");
    try {
      const respuesta = await estacionesService.reporteAtencionEstaciones(actuales);
      setDatos({
        resumen: respuesta.resumen || {},
        estaciones: Array.isArray(respuesta.estaciones) ? respuesta.estaciones : [],
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargar(VACIO);
    estacionesService
      .listar()
      .then((lista) => setCatalogo(Array.isArray(lista) ? lista : []))
      .catch((err) => setError(err.message));
  }, []);

  function cambiar(evento) {
    const { name, value } = evento.target;
    setFiltros((actual) => ({ ...actual, [name]: typeof value === "string" ? value.toUpperCase() : value }));
  }

  async function descargar(formato) {
    setDescargando(formato);
    setError("");
    try {
      const blob = await estacionesService.reporteAtencionArchivo(filtros, formato);
      descargarBlob(
        blob,
        formato === "excel"
          ? "reporte_atencion_estaciones.xlsx"
          : "reporte_atencion_estaciones.pdf"
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setDescargando("");
    }
  }

  const resumen = datos.resumen || {};
  const estaciones = datos.estaciones || [];

  return (
    <AppLayout ancha suelta>
      <section className="cuenta-tarjeta cuenta-tarjeta-ancha">
        <h1>Incidentes atendidos por estación</h1>
        <p className="bajada">
          Busca por estación, rango de fechas, estado, gravedad o texto. El listado muestra
          cuántos incidentes atendió cada estación y las características de cada atención:
          fechas, zona/ubicación, brigadas y observaciones. Puedes descargarlo en PDF o Excel.
        </p>

        {error && <p className="aviso">{error}</p>}

        <form
          className="form-acceso reporte-filtros"
          onSubmit={(evento) => {
            evento.preventDefault();
            cargar();
          }}
        >
          <label className="campo" htmlFor="ase-estacion">
            <span>Estación</span>
            <select
              id="ase-estacion"
              name="id_estacion"
              value={filtros.id_estacion}
              onChange={cambiar}
            >
              <option value="">Todas</option>
              {catalogo.map((estacion) => (
                <option key={estacion.id_estacion} value={estacion.id_estacion}>
                  {estacion.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="campo" htmlFor="ase-estado">
            <span>Estado del incidente</span>
            <select id="ase-estado" name="estado" value={filtros.estado} onChange={cambiar}>
              <option value="">Todos</option>
              {ESTADOS.map((estado) => (
                <option key={estado} value={estado}>
                  {estado}
                </option>
              ))}
            </select>
          </label>
          <label className="campo" htmlFor="ase-gravedad">
            <span>Gravedad</span>
            <select id="ase-gravedad" name="gravedad" value={filtros.gravedad} onChange={cambiar}>
              <option value="">Todas</option>
              {GRAVEDADES.map((gravedad) => (
                <option key={gravedad} value={gravedad}>
                  {gravedad}
                </option>
              ))}
            </select>
          </label>
          <label className="campo" htmlFor="ase-inicio">
            <span>Desde</span>
            <input
              id="ase-inicio"
              name="fecha_inicio"
              type="date"
              value={filtros.fecha_inicio}
              onChange={cambiar}
            />
          </label>
          <label className="campo" htmlFor="ase-fin">
            <span>Hasta</span>
            <input
              id="ase-fin"
              name="fecha_fin"
              type="date"
              value={filtros.fecha_fin}
              onChange={cambiar}
            />
          </label>
          <label className="campo" htmlFor="ase-buscar">
            <span>Buscar</span>
            <input
              id="ase-buscar"
              name="q"
              type="search"
              placeholder="Incidente, zona, ubicación u observación"
              value={filtros.q}
              onChange={cambiar}
            />
          </label>
          <div className="acciones-form">
            <button type="submit" className="boton boton-oscuro" disabled={cargando}>
              {cargando ? "Consultando…" : "Aplicar filtros"}
            </button>
            <button
              type="button"
              className="boton"
              onClick={() => {
                setFiltros(VACIO);
                cargar(VACIO);
              }}
              disabled={cargando}
            >
              Limpiar
            </button>
            <button
              type="button"
              className="boton"
              onClick={() => descargar("pdf")}
              disabled={Boolean(descargando)}
            >
              <Icono nombre="capas" tamano={16} />{" "}
              {descargando === "pdf" ? "Preparando…" : "Descargar PDF"}
            </button>
            <button
              type="button"
              className="boton"
              onClick={() => descargar("excel")}
              disabled={Boolean(descargando)}
            >
              <Icono nombre="capas" tamano={16} />{" "}
              {descargando === "excel" ? "Preparando…" : "Descargar Excel"}
            </button>
          </div>
        </form>

        <div className="reporte-resumen">
          <div><small>Estaciones</small><strong>{resumen.estaciones ?? 0}</strong></div>
          <div><small>Incidentes atendidos</small><strong>{resumen.incidentes ?? 0}</strong></div>
          <div><small>Con brigada</small><strong>{resumen.con_brigada ?? 0}</strong></div>
          {Object.entries(resumen.por_estado || {})
            .slice(0, 4)
            .map(([estado, cantidad]) => (
              <div key={estado}>
                <small>{estado}</small>
                <strong>{cantidad}</strong>
              </div>
            ))}
        </div>

        {cargando && <p className="estado">Consultando atenciones…</p>}
        {!cargando && estaciones.length === 0 && (
          <p className="estado">No hay incidentes atendidos con los filtros seleccionados.</p>
        )}

        {!cargando &&
          estaciones.map((estacion) => {
            const abierta = abiertas[estacion.id_estacion] !== false;
            return (
              <article className="ase-estacion" key={estacion.id_estacion}>
                <header className="ase-cabecera">
                  <div>
                    <h2>{estacion.nombre}</h2>
                    <p className="bajada">
                      {estacion.direccion || "Ubicación sin registrar"}
                      {estacion.estado ? ` · ${estacion.estado}` : ""}
                    </p>
                  </div>
                  <div className="ase-contador">
                    <strong>{estacion.total_incidentes}</strong>
                    <small>incidentes atendidos</small>
                  </div>
                  <button
                    type="button"
                    className="boton"
                    onClick={() =>
                      setAbiertas((actual) => ({
                        ...actual,
                        [estacion.id_estacion]: !abierta,
                      }))
                    }
                  >
                    {abierta ? "Ocultar detalle" : "Ver detalle"}
                  </button>
                </header>

                {abierta && (
                  <div className="tabla-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Incidente</th>
                          <th>Fecha inicio / atención</th>
                          <th>Estado</th>
                          <th>Gravedad</th>
                          <th>Zona / ubicación</th>
                          <th>Brigadas</th>
                          <th>Observaciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {estacion.incidentes.map((incidente) => (
                          <tr key={`${estacion.id_estacion}-${incidente.id_incidente}`}>
                            <td data-etiqueta="Incidente">#{incidente.id_incidente}</td>
                            <td data-etiqueta="Fechas">
                              {fechaLegible(incidente.fecha_inicio)}
                              <small className="ase-fecha-atencion">
                                Atendido: {fechaLegible(incidente.fecha_atencion)}
                              </small>
                            </td>
                            <td data-etiqueta="Estado">{incidente.estado}</td>
                            <td data-etiqueta="Gravedad">{incidente.gravedad}</td>
                            <td data-etiqueta="Zona / ubicación">
                              <strong>{incidente.zona || "Sin zona"}</strong>
                              <small>{incidente.ubicacion}</small>
                            </td>
                            <td data-etiqueta="Brigadas">
                              {(incidente.brigadas || []).join(", ") || "—"}
                            </td>
                            <td data-etiqueta="Observaciones">
                              {incidente.observaciones || "—"}
                              {incidente.rol ? (
                                <small className="ase-fecha-atencion">Rol: {incidente.rol}</small>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            );
          })}
      </section>
    </AppLayout>
  );
}
