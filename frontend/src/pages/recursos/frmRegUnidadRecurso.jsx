import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Campo from "../../components/common/Campo";
import AppLayout from "../../components/layout/AppLayout";
import { useVigia } from "../../context/VigiaContext";
import * as estacionesService from "../../services/estacionesService";

const VACIO = {
  codigo: "",
  tipo: "",
  capacidad: "",
  id_catalogo: "",
  nombre: "",
  tipo_recurso: "equipo",
  cantidad: "1",
  descripcion: "",
  unidad_medida: "",
  id_estacion: "",
};
const TIPOS_RECURSO = ["equipo", "herramienta", "insumo"];

export default function FrmRegUnidadRecurso() {
  const [searchParams] = useSearchParams();
  // Al venir desde la ficha de una estación, la estación queda preseleccionada.
  const idEstacionParam = Number(searchParams.get("estacion")) || null;
  const { estaciones, cargarEstaciones } = useVigia();
  const [categoria, setCategoria] = useState("UNIDAD");
  const [form, setForm] = useState({
    ...VACIO,
    id_estacion: idEstacionParam ? String(idEstacionParam) : "",
  });
  const [catalogo, setCatalogo] = useState([]);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let activo = true;
    estacionesService
      .catalogoRecursos()
      .then((respuesta) => {
        if (activo) setCatalogo(respuesta.catalogo || []);
      })
      .catch(() => {
        if (activo) setCatalogo([]);
      });
    return () => {
      activo = false;
    };
  }, []);

  const estacionesActivas = (estaciones || []).filter(
    (estacion) => (estacion.estado || "ACTIVA") === "ACTIVA"
  );

  function cambiar(event) {
    const { name, value } = event.target;
    setForm((actual) => {
      const siguiente = { ...actual, [name]: value };
      if (name === "id_catalogo" && value !== "__nuevo__") {
        const elegido = catalogo.find((item) => String(item.id_catalogo) === value);
        if (elegido) {
          siguiente.tipo_recurso = elegido.tipo_recurso;
          siguiente.unidad_medida = elegido.unidad_medida || "";
          siguiente.descripcion = elegido.descripcion || actual.descripcion;
          siguiente.cantidad = elegido.tipo_recurso === "insumo" ? actual.cantidad || "1" : "1";
        }
      }
      return siguiente;
    });
  }

  function elegirCategoria(event) {
    const siguienteCategoria = event.target.value;
    setCategoria(siguienteCategoria);
    setError("");
    setMensaje("");
    if (siguienteCategoria === "RECURSO") {
      setForm((actual) => ({ ...actual, unidad_medida: "" }));
    }
  }

  const catalogoElegido = catalogo.find(
    (item) => String(item.id_catalogo) === String(form.id_catalogo)
  );
  const esInsumo = form.id_catalogo === "__nuevo__"
    ? form.tipo_recurso === "insumo"
    : Boolean(catalogoElegido && catalogoElegido.tipo_recurso === "insumo");

  async function registrar(event) {
    event.preventDefault();
    setError("");
    setMensaje("");
    const cantidad = Math.max(1, Number.parseInt(form.cantidad, 10) || 1);
    const identidad = form.id_catalogo === "__nuevo__"
      ? { nombre: form.nombre, tipo_recurso: form.tipo_recurso }
      : { id_catalogo: form.id_catalogo };
    const datos = {
      categoria,
      id_estacion: form.id_estacion ? Number(form.id_estacion) : null,
      descripcion: form.descripcion,
      unidad_medida: form.unidad_medida,
      ...(categoria === "UNIDAD"
        ? {
            codigo: form.codigo,
            tipo: form.tipo,
            capacidad: form.capacidad,
          }
        : {
            ...identidad,
            cantidad,
          }),
    };
    setGuardando(true);
    try {
      const respuesta = await estacionesService.registrarUnidadRecurso(datos);
      const registros = Array.isArray(respuesta.registros)
        ? respuesta.registros
        : [respuesta.registro].filter(Boolean);
      const codigos = registros.map((registro) => registro.codigo).filter(Boolean);
      const detalleCodigos = codigos.length
        ? ` · ${codigos.slice(0, 8).join(", ")}${codigos.length > 8 ? ` y ${codigos.length - 8} más` : ""}`
        : "";
      setMensaje(`${respuesta.mensaje || "Registrado correctamente."}${detalleCodigos}`);
      await cargarEstaciones();
      setForm((actual) => ({
        ...actual,
        codigo: "",
        tipo: "",
        capacidad: "",
        id_catalogo: "",
        nombre: "",
        cantidad: "1",
        descripcion: "",
        unidad_medida: "",
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <AppLayout ancha>
      <section className="cuenta-tarjeta cuenta-tarjeta-ancha">
        <h1>Registrar unidad o recurso</h1>
        <p className="bajada">
          El nombre del recurso viene del catálogo y puede repetirse en otras estaciones;
          la identidad es el <strong>código</strong>, que se genera automáticamente. Los
          equipos y herramientas se registran por cantidad: cada objeto recibe su propio
          código. Los insumos se guardan como un lote.
        </p>
        {idEstacionParam && (
          <p className="ok">
            La estación queda preseleccionada porque vienes de su ficha; puedes cambiarla
            antes de registrar.
          </p>
        )}

        {error && <p className="aviso">{error}</p>}
        {mensaje && <p className="ok">{mensaje}</p>}

        <form className="form-acceso" onSubmit={registrar} noValidate>
          <label className="campo" htmlFor="reg-categoria">
            <span>Categoría</span>
            <select
              id="reg-categoria"
              value={categoria}
              onChange={elegirCategoria}
            >
              <option value="UNIDAD">Unidad (vehículo)</option>
              <option value="RECURSO">Recurso (equipo, herramienta o insumo)</option>
            </select>
          </label>

          {categoria === "UNIDAD" ? (
            <>
              <div className="rejilla">
                <Campo
                  id="reg-codigo"
                  name="codigo"
                  etiqueta="Código (único)"
                  value={form.codigo}
                  onChange={cambiar}
                  maxLength={50}
                  placeholder="Ej. B-102"
                  required
                />
                <Campo
                  id="reg-tipo"
                  name="tipo"
                  etiqueta="Tipo de unidad"
                  value={form.tipo}
                  onChange={cambiar}
                  maxLength={50}
                  placeholder="Ej. Autobomba Pesada"
                  required
                />
              </div>
              <Campo
                id="reg-capacidad"
                name="capacidad"
                etiqueta="Capacidad (número > 0)"
                type="number"
                min="1"
                step="any"
                value={form.capacidad}
                onChange={cambiar}
                required
              />
            </>
          ) : (
            <>
              <div className="rejilla">
                <label className="campo" htmlFor="reg-catalogo">
                  <span>Nombre del recurso (catálogo)</span>
                  <select
                    id="reg-catalogo"
                    name="id_catalogo"
                    value={form.id_catalogo}
                    onChange={cambiar}
                    required
                  >
                    <option value="">Selecciona un recurso</option>
                    {catalogo.map((item) => (
                      <option key={item.id_catalogo} value={item.id_catalogo}>
                        {item.nombre_canonico} · {item.tipo_recurso}
                      </option>
                    ))}
                    <option value="__nuevo__">Otro (crear en el catálogo)</option>
                  </select>
                </label>
                <Campo
                  id="reg-cantidad"
                  name="cantidad"
                  etiqueta={
                    esInsumo
                      ? "Cantidad del lote (entero > 0)"
                      : "Cantidad de objetos (cada uno con código automático)"
                  }
                  type="number"
                  min="1"
                  step="1"
                  value={form.cantidad}
                  onChange={cambiar}
                  placeholder="1"
                  required
                />
              </div>

              <p className="me-ayuda-stock">
                Los códigos se asignan automáticamente con el prefijo del tipo:
                EQU-0001, HER-0001 o INS-0001. No hace falta escribirlos.
              </p>

              {form.id_catalogo === "__nuevo__" && (
                <div className="rejilla">
                  <Campo
                    id="reg-nombre"
                    name="nombre"
                    etiqueta="Nombre canónico nuevo"
                    value={form.nombre}
                    onChange={cambiar}
                    maxLength={100}
                    required
                  />
                  <label className="campo" htmlFor="reg-tipo-recurso">
                    <span>Tipo de recurso</span>
                    <select
                      id="reg-tipo-recurso"
                      name="tipo_recurso"
                      value={form.tipo_recurso}
                      onChange={cambiar}
                    >
                      {TIPOS_RECURSO.map((tipo) => (
                        <option key={tipo} value={tipo}>
                          {tipo}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </>
          )}

          <label className="campo" htmlFor="reg-estacion">
            <span>Estación destino (opcional)</span>
            <select
              id="reg-estacion"
              name="id_estacion"
              value={form.id_estacion}
              onChange={cambiar}
            >
              <option value="">Sin asignar (se puede asignar después)</option>
              {estacionesActivas.map((estacion) => (
                <option key={estacion.id_estacion} value={estacion.id_estacion}>
                  {estacion.nombre}
                </option>
              ))}
            </select>
          </label>

          <div className="rejilla">
            {categoria === "UNIDAD" && (
              <Campo
                id="reg-unidad-medida"
                name="unidad_medida"
                etiqueta="Unidad de medida"
                value={form.unidad_medida}
                onChange={cambiar}
                maxLength={30}
                placeholder="Ej. litros, personas, m³"
              />
            )}
            <label className="campo" htmlFor="reg-descripcion">
              <span>Descripción</span>
              <textarea
                id="reg-descripcion"
                name="descripcion"
                rows={3}
                maxLength={500}
                value={form.descripcion}
                onChange={cambiar}
                placeholder="Detalles del estado, uso o características"
              />
            </label>
          </div>

          <div className="acciones-form">
            <button className="boton boton-oscuro" type="submit" disabled={guardando}>
              {guardando ? "Guardando…" : "Registrar"}
            </button>
            <Link to="/recursos">Volver a estaciones</Link>
            <Link to="/recursos/inventario">Ver inventario por recurso →</Link>
          </div>
        </form>
      </section>
    </AppLayout>
  );
}
