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
  cantidad: "",
  descripcion: "",
  unidad_medida: "",
};
const TIPOS_RECURSO = ["equipo", "herramienta", "insumo"];

export default function FrmRegUnidadRecurso() {
  const [searchParams] = useSearchParams();
  // Al venir desde la ficha de una estación, la estación queda implícita;
  // en el alta general el registro se crea sin estación y se asigna después.
  const idEstacionParam = Number(searchParams.get("estacion")) || null;
  const { cargarEstaciones } = useVigia();
  const [categoria, setCategoria] = useState("UNIDAD");
  const [form, setForm] = useState(VACIO);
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
          siguiente.cantidad = elegido.tipo_recurso === "insumo" ? actual.cantidad : "1";
        }
      }
      return siguiente;
    });
  }

  function elegirCategoria(event) {
    setCategoria(event.target.value);
    setError("");
    setMensaje("");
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
    const cantidad = esInsumo ? form.cantidad : "1";
    const identidad = form.id_catalogo === "__nuevo__"
      ? { nombre: form.nombre, tipo_recurso: form.tipo_recurso }
      : { id_catalogo: form.id_catalogo };
    const datos = {
      categoria,
      id_estacion: idEstacionParam,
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
            codigo: form.codigo,
            cantidad,
          }),
    };
    setGuardando(true);
    try {
      const respuesta = await estacionesService.registrarUnidadRecurso(datos);
      setMensaje(
        `${respuesta.mensaje || "Registrado correctamente."} · ${
          respuesta.registro?.codigo || respuesta.registro?.identificador || ""
        }`.trim()
      );
      await cargarEstaciones();
      setForm((actual) => ({
        ...actual,
        codigo: "",
        tipo: "",
        capacidad: "",
        id_catalogo: "",
        nombre: "",
        cantidad: "",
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
          la identidad es el <strong>código</strong>. El administrador y el estado inicial (
          <strong>Disponible</strong>) se asignan automáticamente.
        </p>
        {idEstacionParam && (
          <p className="ok">
            La estación queda asignada automáticamente porque vienes de su ficha.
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
                  id="reg-codigo-recurso"
                  name="codigo"
                  etiqueta="Código del objeto (se genera si se deja vacío)"
                  value={form.codigo}
                  onChange={cambiar}
                  maxLength={50}
                  placeholder={esInsumo ? "Ej. INS-0027" : "Ej. HER-0027"}
                />
              </div>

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

              <Campo
                id="reg-cantidad"
                name="cantidad"
                etiqueta={esInsumo ? "Cantidad del lote (entero > 0)" : "Cantidad (1 por objeto)"}
                type="number"
                min="1"
                step="1"
                value={esInsumo ? form.cantidad : "1"}
                onChange={cambiar}
                disabled={!esInsumo}
                required
              />
            </>
          )}

          <div className="rejilla">
            <Campo
              id="reg-unidad-medida"
              name="unidad_medida"
              etiqueta="Unidad de medida"
              value={form.unidad_medida}
              onChange={cambiar}
              maxLength={30}
              placeholder="Ej. litros, kg, unidades, personas"
            />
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
            <Link to="/recursos/consultar">Consultar infraestructura →</Link>
          </div>
        </form>
      </section>
    </AppLayout>
  );
}
