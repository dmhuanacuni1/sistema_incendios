import { useEffect, useState } from "react";
import Campo from "../common/Campo";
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

export default function ModalEditarRegistro({ item, onCancelar, onGuardar, guardando }) {
  const [catalogo, setCatalogo] = useState([]);
  const [form, setForm] = useState({
    ...VACIO,
    ...item,
    capacidad: item.capacidad ?? "",
    cantidad: item.cantidad ?? "",
    descripcion: item.descripcion || "",
    unidad_medida: item.unidad_medida || "",
  });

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

  function cambiar(evento) {
    const { name, value } = event.target;
    setForm((actual) => {
      const siguiente = { ...actual, [name]: value };
      if (name === "id_catalogo") {
        const elegido = catalogo.find((opcion) => String(opcion.id_catalogo) === value);
        if (elegido) {
          siguiente.tipo_recurso = elegido.tipo_recurso;
          siguiente.nombre = elegido.nombre_canonico;
          siguiente.unidad_medida = elegido.unidad_medida || actual.unidad_medida;
        }
      }
      return siguiente;
    });
  }

  function enviar(evento) {
    evento.preventDefault();
    const esUnidad = item.categoria === "UNIDAD";
    const datos = esUnidad
      ? {
          codigo: form.codigo,
          tipo: form.tipo,
          capacidad: form.capacidad,
        }
      : {
          id_catalogo: form.id_catalogo,
          codigo: form.codigo,
          cantidad: Number(form.cantidad),
        };
    onGuardar(item, { ...datos, descripcion: form.descripcion, unidad_medida: form.unidad_medida });
  }

  return (
    <div className="modal-fondo">
      <div className="cuenta-tarjeta modal-caja" role="dialog" aria-modal="true" aria-label="Editar registro">
        <h2>Editar {item.categoria === "UNIDAD" ? "unidad" : "recurso"}</h2>
        <p className="bajada">
          {item.identificador} · {item.estacion || "estación sin nombre"}
        </p>
        <p className="bajada">
          Para cambiar de estación usa <strong>Asignar / cambiar estación</strong>: así se guarda
          el historial de la asignación.
        </p>
        <form className="form-acceso" onSubmit={enviar}>
          {item.categoria === "UNIDAD" ? (
            <>
              <Campo id="editar-codigo" name="codigo" etiqueta="Código (único)" value={form.codigo} onChange={cambiar} maxLength={50} required />
              <Campo id="editar-tipo" name="tipo" etiqueta="Tipo de unidad" value={form.tipo} onChange={cambiar} maxLength={50} required />
              <Campo id="editar-capacidad" name="capacidad" etiqueta="Capacidad" type="number" min="1" step="any" value={form.capacidad} onChange={cambiar} required />
            </>
          ) : (
            <>
              <label className="campo" htmlFor="editar-catalogo">
                <span>Nombre del catálogo</span>
                <select id="editar-catalogo" name="id_catalogo" value={form.id_catalogo ?? ""} onChange={cambiar} required>
                  <option value="">Selecciona un recurso</option>
                  {catalogo.map((opcion) => (
                    <option key={opcion.id_catalogo} value={opcion.id_catalogo}>
                      {opcion.nombre_canonico} · {opcion.tipo_recurso}
                    </option>
                  ))}
                </select>
              </label>
              <Campo id="editar-codigo" name="codigo" etiqueta="Código (único)" value={form.codigo} onChange={cambiar} maxLength={50} required />
              <Campo id="editar-cantidad" name="cantidad" etiqueta="Cantidad" type="number" min="1" step="1" value={form.cantidad} onChange={cambiar} required />
            </>
          )}

          <Campo id="editar-medida" name="unidad_medida" etiqueta="Unidad de medida" value={form.unidad_medida} onChange={cambiar} maxLength={30} placeholder="Ej. litros, kg, unidades" />
          <label className="campo" htmlFor="editar-descripcion">
            <span>Descripción</span>
            <textarea id="editar-descripcion" name="descripcion" rows={3} maxLength={500} value={form.descripcion} onChange={cambiar} />
          </label>

          <div className="acciones-form">
            <button className="boton boton-oscuro" type="submit" disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar cambios"}
            </button>
            <button className="boton" type="button" onClick={onCancelar} disabled={guardando}>
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
