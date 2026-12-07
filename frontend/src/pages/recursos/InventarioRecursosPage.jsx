import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "../../components/layout/AppLayout";
import Icono from "../../components/layout/IconosVigia";
import { iconoRecurso } from "../../components/recursos/estadosRecursos";
import * as estacionesService from "../../services/estacionesService";

function resumirCodigos(codigos = []) {
  if (!codigos.length) return "—";
  if (codigos.length <= 4) return codigos.join(", ");
  return `${codigos.slice(0, 4).join(", ")} +${codigos.length - 4}`;
}

export default function InventarioRecursosPage() {
  const [recursos, setRecursos] = useState([]);
  const [totales, setTotales] = useState({
    tipos: 0,
    unidades: 0,
    asignados: 0,
    sin_asignar: 0,
  });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstacion, setFiltroEstacion] = useState("");
  const [soloSinAsignar, setSoloSinAsignar] = useState(false);

  async function cargar() {
    setCargando(true);
    setError("");
    try {
      const respuesta = await estacionesService.inventarioRecursos();
      setRecursos(Array.isArray(respuesta?.recursos) ? respuesta.recursos : []);
      if (respuesta?.totales) setTotales(respuesta.totales);
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargar();
  }, []);

  const estacionesDisponibles = useMemo(() => {
    const mapa = new Map();
    for (const recurso of recursos) {
      for (const estacion of recurso.estaciones || []) {
        mapa.set(estacion.id_estacion, estacion.nombre);
      }
    }
    return Array.from(mapa, ([id_estacion, nombre]) => ({ id_estacion, nombre })).sort(
      (a, b) => a.nombre.localeCompare(b.nombre)
    );
  }, [recursos]);

  const filtrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return recursos.filter((recurso) => {
      const nombresEstaciones = (recurso.estaciones || [])
        .map((estacion) => estacion.nombre)
        .join(" ");
      const coincideTexto =
        !texto ||
        [recurso.nombre, recurso.tipo_recurso, recurso.unidad_medida, nombresEstaciones]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(texto);
      const coincideEstacion =
        !filtroEstacion ||
        (recurso.estaciones || []).some(
          (estacion) => String(estacion.id_estacion) === String(filtroEstacion)
        );
      const coincideSinAsignar = !soloSinAsignar || Number(recurso.sin_asignar || 0) > 0;
      return coincideTexto && coincideEstacion && coincideSinAsignar;
    });
  }, [recursos, busqueda, filtroEstacion, soloSinAsignar]);

  return (
    <AppLayout ancha suelta>
      <div className="re-pagina">
        <div className="re-titulo">
          <div>
            <span className="re-etiqueta">Infraestructura · inventario</span>
            <h1>Recursos por estación</h1>
            <p>
              Consulta en qué estación está cada recurso, cuántas unidades hay y qué
              códigos automáticos tiene asignados.
            </p>
          </div>
          <Link to="/recursos/consultar" className="re-enlace-consulta">
            Consulta por estación <Icono nombre="chevronDerecha" tamano={15} />
          </Link>
        </div>

        <div className="re-kpis">
          <div className="re-kpi re-kpi-oscuro">
            <span className="re-kpi-icono"><Icono nombre="capas" tamano={20} /></span>
            <span><strong>{totales.tipos}</strong><small>Tipos de recurso</small></span>
          </div>
          <div className="re-kpi">
            <span className="re-kpi-icono"><Icono nombre="check" tamano={20} /></span>
            <span><strong>{totales.unidades}</strong><small>Unidades totales</small></span>
          </div>
          <div className="re-kpi re-kpi-dorado">
            <span className="re-kpi-icono"><Icono nombre="estacion" tamano={20} /></span>
            <span><strong>{totales.asignados}</strong><small>Asignadas a estación</small></span>
          </div>
          <div className="re-kpi">
            <span className="re-kpi-icono"><Icono nombre="alerta" tamano={20} /></span>
            <span><strong>{totales.sin_asignar}</strong><small>Sin asignar</small></span>
          </div>
        </div>

        <section className="cuenta-tarjeta cuenta-tarjeta-ancha">
          <div className="filtros">
            <label>
              <span>Buscar recurso</span>
              <input
                type="search"
                value={busqueda}
                onChange={(evento) => setBusqueda(evento.target.value)}
                placeholder="Nombre, tipo o estación"
              />
            </label>
            <label>
              <span>Estación</span>
              <select
                value={filtroEstacion}
                onChange={(evento) => setFiltroEstacion(evento.target.value)}
              >
                <option value="">Todas las estaciones</option>
                {estacionesDisponibles.map((estacion) => (
                  <option key={estacion.id_estacion} value={estacion.id_estacion}>
                    {estacion.nombre}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`boton ${soloSinAsignar ? "boton-oscuro" : ""}`}
              onClick={() => setSoloSinAsignar((valor) => !valor)}
              aria-pressed={soloSinAsignar}
            >
              Solo sin asignar
            </button>
            <button
              type="button"
              className="boton"
              onClick={cargar}
              disabled={cargando}
            >
              Actualizar
            </button>
          </div>

          {error && <p className="aviso">{error}</p>}
          {cargando && <p className="estado">Cargando inventario…</p>}

          {!cargando && !error && (
            <div className="tabla-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Recurso</th>
                    <th>Total</th>
                    <th>Estaciones donde está</th>
                    <th>Sin asignar</th>
                    <th>Códigos</th>
                  </tr>
                </thead>
                <tbody>
                  {filtrados.length === 0 && (
                    <tr>
                      <td className="tabla-vacia" colSpan={5}>
                        {recursos.length === 0
                          ? "Todavía no hay recursos registrados."
                          : "Ningún recurso coincide con los filtros."}
                      </td>
                    </tr>
                  )}
                  {filtrados.map((recurso) => (
                    <tr key={recurso.id_catalogo ?? `${recurso.tipo_recurso}-${recurso.nombre}`}>
                      <td data-etiqueta="Recurso">
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <Icono
                            nombre={iconoRecurso(recurso.tipo_recurso)}
                            tamano={18}
                          />
                          <span>
                            <strong>{recurso.nombre}</strong>
                            <br />
                            <small className="re-grupo-nota">{recurso.tipo_recurso}</small>
                          </span>
                        </div>
                      </td>
                      <td data-etiqueta="Total">
                        {recurso.total}
                        {recurso.unidad_medida ? ` ${recurso.unidad_medida}` : ""}
                      </td>
                      <td data-etiqueta="Estaciones">
                        {(recurso.estaciones || []).length > 0 ? (
                          <div className="re-chips">
                            {recurso.estaciones.map((estacion) => (
                              <span
                                className="re-chip"
                                key={estacion.id_estacion}
                                title={`${estacion.registros} ${
                                  estacion.registros === 1 ? "registro" : "registros"
                                }`}
                              >
                                {estacion.nombre} <strong>{estacion.cantidad}</strong>
                              </span>
                            ))}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td data-etiqueta="Sin asignar">
                        {Number(recurso.sin_asignar || 0) > 0 ? (
                          <span className="re-chip fuera-servicio">
                            {recurso.sin_asignar}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td data-etiqueta="Códigos">
                        <small title={(recurso.codigos || []).join(", ")}>
                          {resumirCodigos(recurso.codigos)}
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
