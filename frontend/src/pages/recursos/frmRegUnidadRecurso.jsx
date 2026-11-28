import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Campo from "../../components/common/Campo";
import AppLayout from "../../components/layout/AppLayout";
import { useVigia } from "../../context/VigiaContext";
import * as estacionesService from "../../services/estacionesService";

const VACIO = {
  id_estacion: "",
  codigo: "",
  tipo: "",
  capacidad: "",
  nombre: "",
  tipo_recurso: "equipo",
  cantidad: "",
  descripcion: "",
  unidad_medida: "",
};
const TIPOS_RECURSO = ["equipo", "herramienta", "insumo"];

export default function FrmRegUnidadRecurso() {
  const [searchParams] = useSearchParams();
  const idEstacionParam = searchParams.get("estacion");
  const { cargarEstaciones } = useVigia();
  const [estaciones, setEstaciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [categoria, setCategoria] = useState("UNIDAD");
  const [form, setForm] = useState(VACIO);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let activo = true;
    estacionesService
      .listar()
      .then((lista) => {
        if (!activo) return;
        const activas = lista.filter(
          (estacion) => (estacion.estado || "ACTIVA") === "ACTIVA"
        );
        setEstaciones(activas);
        // El alta es independiente: la estación solo se pre-selecciona cuando
        // se llega desde la ficha de una estación concreta.
        const preferida = activas.find(
          (estacion) => String(estacion.id_estacion) === idEstacionParam
        );
        if (idEstacionParam && !preferida) {
          setError(
            "La estación indicada está dada de baja. Puedes registrar el recurso sin estación y asignarlo después."
          );
        }
        if (preferida) {
          setForm((actual) => ({ ...actual, id_estacion: String(preferida.id_estacion) }));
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
  }, [idEstacionParam]);

  function cambiar(event) {
    setForm((actual) => ({ ...actual, [event.target.name]: event.target.value }));
  }

  function elegirCategoria(event) {
    setCategoria(event.target.value);
    setError("");
    setMensaje("");
  }

  async function registrar(event) {
    event.preventDefault();
    setError("");
    setMensaje("");
    const sinEstacion = !form.id_estacion;
    const datos = {
      categoria,
      id_estacion: sinEstacion ? null : Number(form.id_estacion),
      descripcion: form.descripcion,
      unidad_medida: form.unidad_medida,
      ...(categoria === "UNIDAD"
        ? {
            codigo: form.codigo,
            tipo: form.tipo,
            capacidad: form.capacidad,
          }
        : {
            nombre: form.nombre,
            tipo_recurso: form.tipo_recurso,
            cantidad: form.cantidad,
          }),
    };
    setGuardando(true);
    try {
      const respuesta = await estacionesService.registrarUnidadRecurso(datos);
      const estacion = estaciones.find(
        (item) => String(item.id_estacion) === String(form.id_estacion)
      );
      setMensaje(
        sinEstacion
          ? `${respuesta.mensaje || "Registrado correctamente"} sin estación. Asígnela desde "Consultar recursos y estaciones".`
          : `${respuesta.mensaje || "Registrado correctamente"} en ${estacion?.nombre || "la estación seleccionada"}.`
      );
      await cargarEstaciones();
      // Se limpia solo el registro nuevo; se conserva la estación y la categoría.
      setForm((actual) => ({
        ...actual,
        codigo: "",
        tipo: "",
        capacidad: "",
        nombre: "",
        cantidad: "",
        descripcion: "",
        unidad_medida: "",
      }));
    } catch (err) {
      // Ante un error de validación se conservan todos los datos escritos.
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
          Registra la unidad o el recurso primero y asígnalo a una estación después, o
          elige una estación ahora. El administrador y el estado inicial (
          <strong>Disponible</strong>) se asignan automáticamente.
        </p>

        {cargando && <p className="estado">Cargando estaciones…</p>}
        {!cargando && estaciones.length === 0 && (
          <p className="aviso" role="status">
            Todavía no hay estaciones activas. Puedes crear el registro sin estación y
            asignarlo más tarde.
          </p>
        )}

        {!cargando && (
          <>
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

              <label className="campo" htmlFor="reg-estacion">
                <span>Estación (opcional)</span>
                <select
                  id="reg-estacion"
                  name="id_estacion"
                  value={form.id_estacion}
                  onChange={cambiar}
                >
                  <option value="">Sin asignar (crear primero)</option>
                  {estaciones.map((estacion) => (
                    <option key={estacion.id_estacion} value={estacion.id_estacion}>
                      {estacion.nombre}
                    </option>
                  ))}
                </select>
                <small>Podrás asignarla desde Consulta recursos y estaciones.</small>
              </label>

              {categoria === "UNIDAD" ? (
                <>
                  <div className="rejilla">
                    <Campo
                      id="reg-codigo"
                      name="codigo"
                      etiqueta="Código"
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
                    <Campo
                      id="reg-nombre"
                      name="nombre"
                      etiqueta="Nombre del recurso"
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
                  <Campo
                    id="reg-cantidad"
                    name="cantidad"
                    etiqueta="Cantidad (entero > 0)"
                    type="number"
                    min="1"
                    step="1"
                    value={form.cantidad}
                    onChange={cambiar}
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
          </>
        )}
      </section>
    </AppLayout>
  );
}
