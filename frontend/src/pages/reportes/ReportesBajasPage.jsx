import { useEffect, useState } from "react";
import AppLayout from "../../components/layout/AppLayout";
import Icono from "../../components/layout/IconosVigia";
import * as estacionesService from "../../services/estacionesService";

const VACIO = {
  categoria: "",
  tipo_baja: "",
  fecha_inicio: "",
  fecha_fin: "",
};

function fechaLegible(valor) {
  if (!valor) return "—";
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? valor : fecha.toLocaleString();
}

export default function ReportesBajasPage() {
  const [filtros, setFiltros] = useState(VACIO);
  const [datos, setDatos] = useState({ resumen: {}, bajas: [] });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [descargando, setDescargando] = useState(false);

  async function cargar(actuales = filtros) {
    setCargando(true);
    setError("");
    try {
      const respuesta = await estacionesService.reporteBajas(actuales);
      setDatos({
        resumen: respuesta.resumen || {},
        bajas: Array.isArray(respuesta.bajas) ? respuesta.bajas : [],
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargar(VACIO);
  }, []);

  function cambiar(evento) {
    setFiltros((actual) => ({ ...actual, [evento.target.name]: evento.target.value }));
  }

  async function descargarCsv(evento) {
    evento.preventDefault();
    setDescargando(true);
    setError("");
    try {
      const blob = await estacionesService.reporteBajasCsv(filtros);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = "reporte_bajas.csv";
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setDescargando(false);
    }
  }

  const resumen = datos.resumen || {};
  const bajas = datos.bajas || [];

  return (
    <AppLayout ancha suelta>
      <section className="cuenta-tarjeta cuenta-tarjeta-ancha">
        <h1>Reporte de bajas</h1>
        <p className="bajada">
          Historial de estaciones, unidades y recursos dados de baja, con justificativo,
          tipo y fechas. Las reactivaciones se excluyen del listado de bajas.
        </p>

        {error && <p className="aviso">{error}</p>}

        <form
          className="form-acceso reporte-filtros"
          onSubmit={(evento) => {
            evento.preventDefault();
            cargar();
          }}
        >
          <label className="campo" htmlFor="reporte-categoria">
            <span>Categoría</span>
            <select id="reporte-categoria" name="categoria" value={filtros.categoria} onChange={cambiar}>
              <option value="">Todas</option>
              <option value="ESTACION">Estaciones</option>
              <option value="UNIDAD">Unidades</option>
              <option value="RECURSO">Recursos</option>
            </select>
          </label>
          <label className="campo" htmlFor="reporte-tipo">
            <span>Tipo de baja</span>
            <select id="reporte-tipo" name="tipo_baja" value={filtros.tipo_baja} onChange={cambiar}>
              <option value="">Todos</option>
              <option value="TEMPORAL">Temporal</option>
              <option value="PERMANENTE">Permanente</option>
            </select>
          </label>
          <label className="campo" htmlFor="reporte-inicio">
            <span>Desde</span>
            <input id="reporte-inicio" name="fecha_inicio" type="date" value={filtros.fecha_inicio} onChange={cambiar} />
          </label>
          <label className="campo" htmlFor="reporte-fin">
            <span>Hasta</span>
            <input id="reporte-fin" name="fecha_fin" type="date" value={filtros.fecha_fin} onChange={cambiar} />
          </label>
          <div className="acciones-form">
            <button type="submit" className="boton boton-oscuro" disabled={cargando}>
              {cargando ? "Consultando…" : "Aplicar filtros"}
            </button>
            <button type="button" className="boton" onClick={descargarCsv} disabled={descargando}>
              <Icono nombre="capas" tamano={16} /> {descargando ? "Preparando…" : "Descargar CSV"}
            </button>
          </div>
        </form>

        <div className="reporte-resumen">
          <div><small>Total de bajas</small><strong>{resumen.total ?? 0}</strong></div>
          <div><small>Vigentes</small><strong>{resumen.vigentes ?? 0}</strong></div>
          <div><small>Estaciones</small><strong>{resumen.por_categoria?.ESTACION ?? 0}</strong></div>
          <div><small>Unidades</small><strong>{resumen.por_categoria?.UNIDAD ?? 0}</strong></div>
          <div><small>Recursos</small><strong>{resumen.por_categoria?.RECURSO ?? 0}</strong></div>
          <div><small>Temporales</small><strong>{resumen.por_tipo?.TEMPORAL ?? 0}</strong></div>
          <div><small>Permanentes</small><strong>{resumen.por_tipo?.PERMANENTE ?? 0}</strong></div>
        </div>

        {resumen.por_justificativo && Object.keys(resumen.por_justificativo).length > 0 && (
          <p className="bajada">
            Justificativos más frecuentes:{" "}
            {Object.entries(resumen.por_justificativo)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([texto, cantidad]) => `${texto} (${cantidad})`)
              .join(" · ")}
          </p>
        )}

        {cargando && <p className="estado">Consultando bajas…</p>}
        {!cargando && bajas.length === 0 && (
          <p className="estado">No hay bajas registradas con los filtros seleccionados.</p>
        )}
        {!cargando && bajas.length > 0 && (
          <div className="tabla-wrap">
            <table>
              <thead>
                <tr>
                  <th>Categoría</th>
                  <th>Registro</th>
                  <th>Tipo</th>
                  <th>Motivo / justificativo</th>
                  <th>Desde</th>
                  <th>Hasta</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {bajas.map((fila) => (
                  <tr key={fila.id_historial}>
                    <td data-etiqueta="Categoría">{fila.categoria}</td>
                    <td data-etiqueta="Registro">
                      {fila.nombre || `#${fila.id_registro}`}
                      {fila.id_estacion ? ` · estación #${fila.id_estacion}` : ""}
                    </td>
                    <td data-etiqueta="Tipo">{fila.tipo_baja}</td>
                    <td data-etiqueta="Justificativo">
                      {fila.justificativo || fila.motivo || "—"}
                    </td>
                    <td data-etiqueta="Desde">{fechaLegible(fila.fecha_desde)}</td>
                    <td data-etiqueta="Hasta">{fechaLegible(fila.fecha_hasta)}</td>
                    <td data-etiqueta="Estado">
                      {fila.activa ? "Vigente" : "Reactivada"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppLayout>
  );
}
