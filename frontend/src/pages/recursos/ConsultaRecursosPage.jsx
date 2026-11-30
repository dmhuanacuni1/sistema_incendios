import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import AppLayout from "../../components/layout/AppLayout";
import ModalCambioEstado, {
  etiquetaEstado,
} from "../../components/recursos/ModalCambioEstado";
import ModalEditarRegistro from "../../components/recursos/ModalEditarRegistro";
import ModalAsignarEstacion from "../../components/recursos/ModalAsignarEstacion";
import ModalReasignar from "../../components/recursos/ModalReasignar";
import ModalMoverParte from "../../components/recursos/ModalMoverParte";
import ModalHistorialAsignaciones from "../../components/recursos/ModalHistorialAsignaciones";
import ImagenEstacion from "../../components/recursos/ImagenEstacion";
import { useAuth } from "../../hooks/useAuth";
import * as estacionesService from "../../services/estacionesService";

const FILTROS = [
  ["TODOS", "Todos"],
  ["DISPONIBLES", "Solo disponibles"],
  ["INACTIVOS", "Activo / inactivo"],
];

function fechaLegible(valor) {
  if (!valor) return "—";
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? valor : fecha.toLocaleDateString();
}

// Un equipo/herramienta es un objeto por código, pero en el listado se muestra
// una sola fila por tipo. Los códigos siguen disponibles al desplegar el grupo.
function agruparRegistros(registros) {
  const grupos = new Map();
  const filas = [];
  for (const item of registros) {
    if (item.categoria !== "RECURSO") {
      filas.push({ tipoFila: "item", item });
      continue;
    }
    const clave = [
      item.id_catalogo ?? `libre-${(item.nombre || "").trim().toLowerCase()}`,
      (item.nombre || "").trim().toLowerCase(),
      item.estado || "",
      item.dada_de_baja ? "baja" : "activa",
    ].join("|");
    if (!grupos.has(clave)) {
      const grupo = {
        tipoFila: "grupo",
        clave,
        items: [],
        categoria: item.categoria,
        nombre: item.nombre || item.identificador,
        tipo: item.tipo,
        tipos: new Set([item.tipo].filter(Boolean)),
        estado: item.estado,
        descripcion: item.descripcion,
        unidad_medida: item.unidad_medida,
        dada_de_baja: item.dada_de_baja,
        tipo_baja: item.tipo_baja,
        justificativo_baja: item.justificativo_baja,
        motivo_estado: item.motivo_estado,
        fecha_reactivacion: item.fecha_reactivacion,
        cantidad: 0,
      };
      grupos.set(clave, grupo);
      filas.push(grupo);
    }
    const grupo = grupos.get(clave);
    grupo.items.push(item);
    grupo.cantidad += Number(item.cantidad || 0);
    if (item.tipo && !grupo.tipos.has(item.tipo)) {
      grupo.tipos.add(item.tipo);
      grupo.tipo = Array.from(grupo.tipos).join(" / ");
    }
  }
  // Si al final quedó un solo código, se muestra como fila normal con sus acciones.
  for (let indice = filas.length - 1; indice >= 0; indice -= 1) {
    const fila = filas[indice];
    if (fila.tipoFila === "grupo" && fila.items.length === 1) {
      filas[indice] = { tipoFila: "item", item: fila.items[0] };
    }
  }
  return filas;
}

export default function ConsultaRecursosPage() {
  const { state } = useLocation();
  const { usuario } = useAuth();
  const esAdmin = usuario?.rol === "ADMINISTRADOR";
  const puedeReasignar = ["ADMINISTRADOR", "OPERADOR"].includes(usuario?.rol);
  const [filtro, setFiltro] = useState(
    state?.filtro === "DISPONIBLE" ? "DISPONIBLES" : "TODOS"
  );
  const [estaciones, setEstaciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [editor, setEditor] = useState(null);
  const [editando, setEditando] = useState(null);
  const [asignando, setAsignando] = useState(null);
  const [reasignando, setReasignando] = useState(null);
  const [moviendo, setMoviendo] = useState(null);
  const [historial, setHistorial] = useState(null);
  const [gruposAbiertos, setGruposAbiertos] = useState({});
  const [guardando, setGuardando] = useState(false);

  async function cargar(incluirBajas = filtro === "INACTIVOS") {
    setCargando(true);
    try {
      const lista = await estacionesService.consultar("", incluirBajas);
      setEstaciones(Array.isArray(lista) ? lista : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargar(filtro === "INACTIVOS");
  }, [filtro]);

  const visibles = useMemo(() => {
    if (filtro === "TODOS") {
      return estaciones
        .filter((estacion) => estacion.estado !== "DE_BAJA")
        .map((estacion) => ({
          ...estacion,
          unidades: estacion.unidades.filter((item) => !item.dada_de_baja),
          recursos: estacion.recursos.filter((item) => !item.dada_de_baja),
        }));
    }
    return estaciones
      .map((estacion) => {
        const registros = [...estacion.unidades, ...estacion.recursos].filter((item) => {
          if (filtro === "INACTIVOS") {
            return item.dada_de_baja || estacion.estado === "DE_BAJA";
          }
          return item.estado === "DISPONIBLE" && !item.dada_de_baja;
        });
        return { ...estacion, registros };
      })
      .filter(
        (estacion) =>
          estacion.registros.length > 0 ||
          (filtro === "INACTIVOS" && estacion.estado === "DE_BAJA")
      );
  }, [estaciones, filtro]);

  function tipo(item) {
    return item.categoria.toLowerCase();
  }

  async function recargar(mensajeExito) {
    setMensaje(mensajeExito);
    setError("");
    await cargar();
  }

  async function guardarEstado(item, estado, motivo, opcionesBaja = {}) {
    setError("");
    setMensaje("");
    setGuardando(true);
    try {
      const respuesta = await estacionesService.cambiarEstado(
        tipo(item),
        item.id,
        estado,
        motivo,
        opcionesBaja
      );
      setEditor(null);
      await recargar(`${respuesta.mensaje} · ${item.identificador}`);
    } catch (err) {
      // El modal sigue abierto y conserva lo escrito para permitir reintentar.
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function guardarEdicion(item, datos) {
    setGuardando(true);
    setError("");
    try {
      const respuesta = await estacionesService.editarUnidadRecurso(tipo(item), item.id, datos);
      setEditando(null);
      await recargar(`${respuesta.mensaje} · ${item.identificador}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function guardarAsignacion(item, datos) {
    setGuardando(true);
    setError("");
    try {
      const respuesta = await estacionesService.asignar(tipo(item), item.id, datos);
      setAsignando(null);
      await recargar(
        `${respuesta.mensaje || "Asignación registrada"} · ${item.identificador} → ${
          respuesta.asignacion?.estacion || respuesta.registro?.estacion || "Sin asignar"
        }`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function guardarMoverParte(item, datos) {
    setGuardando(true);
    setError("");
    try {
      const respuesta = await estacionesService.moverParte(item.id, datos);
      setMoviendo(null);
      await recargar(
        `${respuesta.mensaje || "Traslado registrado"} · ${datos.cantidad} ${
          item.unidad_medida || "unidades"
        } → ${respuesta.destino?.estacion || "estación destino"}`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function guardarReasignacion(item, datos) {
    setGuardando(true);
    setError("");
    try {
      const respuesta = await estacionesService.reasignar(tipo(item), item.id, datos);
      setReasignando(null);
      await recargar(
        `${respuesta.mensaje} → ${respuesta.registro.estacion || "estación destino"}${
          respuesta.registro.distancia_km != null
            ? ` (${respuesta.registro.distancia_km} km)`
            : ""
        }`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function reactivar(item) {
    if (!window.confirm(`¿Reactivar ${item.identificador}? Volverá a estado Disponible.`)) return;
    setGuardando(true);
    setError("");
    try {
      const respuesta = await estacionesService.reactivar(tipo(item), item.id);
      await recargar(`${respuesta.mensaje} · ${item.identificador}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  const estacionesActivas = estaciones.filter(
    (estacion) =>
      estacion.id_estacion != null && (estacion.estado || "ACTIVA") === "ACTIVA"
  );

  function renderFila(item, claveFila, esDetalle = false) {
    return (
      <tr key={claveFila} className={esDetalle ? "re-fila-detalle" : undefined}>
        <td data-etiqueta="Categoría">{item.categoria}</td>
        <td data-etiqueta="Identificador">{item.identificador}</td>
        <td data-etiqueta="Tipo">{item.tipo}</td>
        <td data-etiqueta="Capacidad / Cantidad">
          {item.capacidad ?? item.cantidad}
          {item.unidad_medida ? ` ${item.unidad_medida}` : ""}
        </td>
        <td data-etiqueta="Descripción">{item.descripcion || "—"}</td>
        <td data-etiqueta="Estado">{etiquetaEstado(item.estado, item)}</td>
        <td data-etiqueta="Baja">
          {item.dada_de_baja ? (
            <>
              {item.tipo_baja || "TEMPORAL"} · {item.justificativo_baja || item.motivo_estado || "—"}
              {item.fecha_reactivacion
                ? ` · hasta ${fechaLegible(item.fecha_reactivacion)}`
                : ""}
            </>
          ) : (
            item.motivo_estado || "—"
          )}
        </td>
        <td>
          <div className="tabla-acciones">
            <button
              type="button"
              className="boton boton-oscuro"
              onClick={() => setEditor(item)}
            >
              Cambiar estado
            </button>
            {esAdmin && (
              <button type="button" className="boton" onClick={() => setEditando(item)}>
                Editar
              </button>
            )}
            {puedeReasignar && (
              <button
                type="button"
                className="boton boton-oscuro"
                onClick={() => setAsignando(item)}
              >
                {item.id_estacion == null ? "Asignar estación" : "Cambiar estación"}
              </button>
            )}
            {puedeReasignar && item.categoria === "RECURSO" && item.es_lote && (
              <button type="button" className="boton" onClick={() => setMoviendo(item)}>
                Mover parte
              </button>
            )}
            <button type="button" className="boton" onClick={() => setHistorial(item)}>
              Historial
            </button>
            {item.dada_de_baja && (
              <>
                <button
                  type="button"
                  className="boton"
                  onClick={() => reactivar(item)}
                  disabled={guardando}
                >
                  Reactivar
                </button>
                {puedeReasignar && (
                  <button
                    type="button"
                    className="boton"
                    onClick={() => setReasignando(item)}
                  >
                    Reasignar
                  </button>
                )}
              </>
            )}
          </div>
        </td>
      </tr>
    );
  }

  return (
    <AppLayout ancha suelta>
      <section className="cuenta-tarjeta cuenta-tarjeta-ancha">
        <h1>Consultar recursos y estaciones</h1>
        <p className="bajada">
          Unidades y recursos agrupados por estación; los recursos del mismo tipo se muestran
          en una sola fila con su total. Pulsa <strong>Ver códigos</strong> para gestionar cada
          objeto. Los creados sin estación aparecen en <strong>Sin asignar</strong>.
        </p>

        {state?.enfocar === "estado" && (
          <p className="ok">
            En el listado, pulsa <strong>Cambiar estado</strong> en la fila que quieras actualizar.
          </p>
        )}

        <div className="filtros">
          {FILTROS.map(([valor, etiqueta]) => (
            <button
              type="button"
              key={valor}
              className={`boton ${filtro === valor ? "boton-oscuro" : ""}`}
              onClick={() => setFiltro(valor)}
            >
              {etiqueta}
            </button>
          ))}
          <button
            type="button"
            className="boton"
            onClick={() => cargar(filtro === "INACTIVOS")}
            disabled={cargando}
          >
            Actualizar
          </button>
        </div>

        {error && <p className="aviso">{error}</p>}
        {mensaje && <p className="ok">{mensaje}</p>}
        {cargando && <p className="estado">Cargando infraestructura…</p>}
        {!cargando && estaciones.length === 0 && (
          <p className="estado">
            Todavía no hay estaciones registradas.{" "}
            <Link to="/recursos/estaciones/nueva">Registrar la primera estación</Link>.
          </p>
        )}

        {!cargando &&
          visibles.map((estacion) => {
            const registros = estacion.registros || [
              ...estacion.unidades,
              ...estacion.recursos,
            ];
            const filas = agruparRegistros(registros);
            const deBaja = estacion.estado === "DE_BAJA";
            return (
              <article className="recurso-estacion" key={estacion.id_estacion}>
                <div className="recurso-estacion-cabecera">
                  <ImagenEstacion
                    estacion={estacion}
                    className="recurso-estacion-foto"
                    loading="lazy"
                  />
                  <div>
                    <h2>
                      {estacion.nombre}{" "}
                      {deBaja && <span className="re-badge-baja">De baja</span>}
                    </h2>
                    <p className="bajada">
                      {estacion.direccion} · Teléfonos: {(estacion.telefonos || []).join(" / ") || "—"}
                      {estacion.responsable ? ` · Responsable: ${estacion.responsable}` : ""}
                    </p>
                    {deBaja && (
                      <p className="aviso">
                        Baja {estacion.tipo_baja || "sin tipo"}: {estacion.justificativo_baja || estacion.motivo_baja || "sin justificativo"}
                        {estacion.fecha_baja ? ` · desde ${fechaLegible(estacion.fecha_baja)}` : ""}
                        {estacion.fecha_reactivacion
                          ? ` · reactivación prevista ${fechaLegible(estacion.fecha_reactivacion)}`
                          : ""}
                      </p>
                    )}
                  </div>
                </div>
                <div className="tabla-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Categoría</th>
                        <th>Código / Nombre</th>
                        <th>Tipo</th>
                        <th>Capacidad / Cantidad</th>
                        <th>Descripción / Medida</th>
                        <th>Estado</th>
                        <th>Baja / Justificativo</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filas.length === 0 && (
                        <tr>
                          <td className="tabla-vacia" colSpan={8}>
                            {filtro === "DISPONIBLES"
                              ? "No hay registros disponibles en esta estación."
                              : filtro === "INACTIVOS"
                                ? "No hay registros de baja en esta estación."
                                : "Esta estación todavía no tiene unidades ni recursos."}
                          </td>
                        </tr>
                      )}
                      {filas.map((fila) => {
                        if (fila.tipoFila === "item") {
                          return renderFila(
                            fila.item,
                            `${fila.item.categoria}-${fila.item.id}`
                          );
                        }
                        const claveGrupo = `${estacion.id_estacion ?? "sin"}-${fila.clave}`;
                        const abierto = Boolean(gruposAbiertos[claveGrupo]);
                        return (
                          <Fragment key={`grupo-${claveGrupo}`}>
                            <tr className="re-fila-grupo">
                              <td data-etiqueta="Categoría">{fila.categoria}</td>
                              <td data-etiqueta="Identificador">
                                <strong>{fila.nombre}</strong>
                                <small className="re-grupo-nota">
                                  {fila.items.length}{" "}
                                  {fila.items.length === 1 ? "código" : "códigos"}
                                </small>
                              </td>
                              <td data-etiqueta="Tipo">{fila.tipo}</td>
                              <td data-etiqueta="Capacidad / Cantidad">
                                {fila.cantidad}
                                {fila.unidad_medida ? ` ${fila.unidad_medida}` : ""}
                              </td>
                              <td data-etiqueta="Descripción">{fila.descripcion || "—"}</td>
                              <td data-etiqueta="Estado">{etiquetaEstado(fila.estado, fila)}</td>
                              <td data-etiqueta="Baja">
                                {fila.dada_de_baja
                                  ? `${fila.tipo_baja || "TEMPORAL"} · ${fila.justificativo_baja || fila.motivo_estado || "—"}`
                                  : fila.motivo_estado || "—"}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="boton"
                                  onClick={() =>
                                    setGruposAbiertos((actual) => ({
                                      ...actual,
                                      [claveGrupo]: !abierto,
                                    }))
                                  }
                                >
                                  {abierto ? "Ocultar códigos" : "Ver códigos"}
                                </button>
                              </td>
                            </tr>
                            {abierto &&
                              fila.items.map((item) =>
                                renderFila(
                                  item,
                                  `detalle-${item.categoria}-${item.id}`,
                                  true
                                )
                              )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </article>
            );
          })}
      </section>

      {editor && (
        <ModalCambioEstado
          item={editor}
          guardando={guardando}
          onCancelar={() => setEditor(null)}
          onGuardar={guardarEstado}
        />
      )}
      {editando && (
        <ModalEditarRegistro
          item={editando}
          estaciones={estacionesActivas}
          guardando={guardando}
          onCancelar={() => setEditando(null)}
          onGuardar={guardarEdicion}
        />
      )}
      {asignando && (
        <ModalAsignarEstacion
          item={asignando}
          estaciones={estacionesActivas}
          guardando={guardando}
          onCancelar={() => setAsignando(null)}
          onGuardar={guardarAsignacion}
        />
      )}
      {reasignando && (
        <ModalReasignar
          item={reasignando}
          guardando={guardando}
          onCancelar={() => setReasignando(null)}
          onGuardar={guardarReasignacion}
        />
      )}
      {moviendo && (
        <ModalMoverParte
          item={moviendo}
          estaciones={estacionesActivas}
          guardando={guardando}
          onCancelar={() => setMoviendo(null)}
          onGuardar={guardarMoverParte}
        />
      )}
      {historial && (
        <ModalHistorialAsignaciones
          item={historial}
          onCerrar={() => setHistorial(null)}
        />
      )}
    </AppLayout>
  );
}
