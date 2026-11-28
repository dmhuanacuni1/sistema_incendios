import { useState } from "react";
import Campo from "../common/Campo";

const VACIO = {
  codigo: "",
  tipo: "",
  capacidad: "",
  nombre: "",
  tipo_recurso: "equipo",
  cantidad: "",
  descripcion: "",
  unidad_medida: "",
};

export default function ModalEditarRegistro({ item, estaciones, onCancelar, onGuardar, guardando }) {
  const [form, setForm] = useState({
    ...VACIO,
    ...item,
    capacidad: item.capacidad ?? "",
    cantidad: item.cantidad ?? "",
    descripcion: item.descripcion || "",
    unidad_medida: item.unidad_medida || "",
    id_estacion: item.id_estacion,
  });

  function cambiar(evento) {
    setForm((actual) => ({ ...actual, [evento.target.name]: evento.target.value }));
  }

  function enviar(evento) {
    evento.preventDefault();
    const esUnidad = item.categoria === "UNIDAD";
    const idEstacion =
      form.id_estacion === "" || form.id_estacion === null || form.id_estacion === undefined
        ? null
        : Number(form.id_estacion);
    const datos = esUnidad
      ? {
          codigo: form.codigo,
          tipo: form.tipo,
          capacidad: form.capacidad,
          id_estacion: idEstacion,
        }
      : {
          nombre: form.nombre,
          tipo_recurso: form.tipo_recurso,
          cantidad: Number(form.cantidad),
          id_estacion: idEstacion,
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
        <form className="form-acceso" onSubmit={enviar}>
          <label className="campo" htmlFor="editar-estacion">
            <span>Estación</span>
            <select id="editar-estacion" name="id_estacion" value={form.id_estacion ?? ""} onChange={cambiar}>
              <option value="">Sin asignar</option>
              {estaciones.map((estacion) => (
                <option key={estacion.id_estacion} value={estacion.id_estacion}>
                  {estacion.nombre}
                </option>
              ))}
            </select>
          </label>

          {item.categoria === "UNIDAD" ? (
            <>
              <Campo id="editar-codigo" name="codigo" etiqueta="Código (único)" value={form.codigo} onChange={cambiar} maxLength={50} required />
              <Campo id="editar-tipo" name="tipo" etiqueta="Tipo de unidad" value={form.tipo} onChange={cambiar} maxLength={50} required />
              <Campo id="editar-capacidad" name="capacidad" etiqueta="Capacidad" type="number" min="1" step="any" value={form.capacidad} onChange={cambiar} required />
            </>
          ) : (
            <>
              <Campo id="editar-nombre" name="nombre" etiqueta="Nombre (único)" value={form.nombre} onChange={cambiar} maxLength={100} required />
              <label className="campo" htmlFor="editar-tipo-recurso">
                <span>Tipo de recurso</span>
                <select id="editar-tipo-recurso" name="tipo_recurso" value={form.tipo_recurso} onChange={cambiar}>
                  <option value="equipo">equipo</option>
                  <option value="herramienta">herramienta</option>
                  <option value="insumo">insumo</option>
                </select>
              </label>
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
