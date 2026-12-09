import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Campo from "../../components/common/Campo";
import AppLayout from "../../components/layout/AppLayout";
import MapaUbicacion from "../../components/common/MapaUbicacion";
import { useVigia } from "../../context/VigiaContext";
import {
  comprimirImagen,
  MAX_ARCHIVO_IMAGEN,
  TIPOS_ACEPTADOS_IMAGEN,
} from "../../components/recursos/comprimirImagen";
import { FOTO_ESTACION_PREDETERMINADA } from "../../components/recursos/fotoEstacion";
import * as estacionesService from "../../services/estacionesService";
import * as usuariosService from "../../services/usuariosService";
import * as brigadasService from "../../services/brigadasService";
import { ubicacionDePunto } from "../../services/climaService";

const VACIO = {
  nombre: "",
  direccion: "",
  telefono: "",
  telefono2: "",
  telefono3: "",
  responsable: "",
  latitud: "",
  longitud: "",
  id_operador: "",
  foto_url: "",
};

export default function FrmRegEstacion() {
  const { cargarEstaciones } = useVigia();
  const [form, setForm] = useState(VACIO);
  const [idsBrigadas, setIdsBrigadas] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [brigadas, setBrigadas] = useState([]);
  const [direccionDetectada, setDireccionDetectada] = useState(null);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [nombreFoto, setNombreFoto] = useState("");
  const [errorFoto, setErrorFoto] = useState("");
  const inputFoto = useRef(null);

  useEffect(() => {
    let activo = true;
    Promise.all([
      usuariosService.listar().catch(() => []),
      brigadasService.disponibles().catch(() => []),
    ]).then(([listaUsuarios, listaBrigadas]) => {
      if (!activo) return;
      setUsuarios(Array.isArray(listaUsuarios) ? listaUsuarios : []);
      setBrigadas(Array.isArray(listaBrigadas) ? listaBrigadas : []);
    });
    return () => {
      activo = false;
    };
  }, []);

  function cambiar(event) {
    const { name, value } = event.target;
    if (["latitud", "longitud", "direccion"].includes(name)) {
      setDireccionDetectada(null);
    }
    const valor = typeof value === "string" ? value.toUpperCase() : value;
    setForm((actual) => ({ ...actual, [name]: valor }));
  }

  function alternarBrigada(idBrigada) {
    setIdsBrigadas((actual) =>
      actual.includes(idBrigada)
        ? actual.filter((id) => id !== idBrigada)
        : [...actual, idBrigada]
    );
  }

  async function seleccionarCoordenadas(latitud, longitud) {
    setForm((actual) => ({
      ...actual,
      latitud: String(latitud),
      longitud: String(longitud),
    }));
    setDireccionDetectada(null);
    try {
      const info = await ubicacionDePunto(latitud, longitud);
      setDireccionDetectada(info);
      setForm((actual) => ({ ...actual, direccion: info.ubicacion }));
    } catch (err) {
      setError(
        "No se pudo obtener la dirección del punto. Puedes escribir calle/avenida, zona, ciudad y departamento manualmente."
      );
    }
  }

  async function elegirFoto(event) {
    const archivo = event.target.files?.[0];
    setErrorFoto("");
    if (!archivo) {
      setForm((actual) => ({ ...actual, foto_url: "" }));
      setNombreFoto("");
      return;
    }
    function rechazar(mensaje) {
      setErrorFoto(mensaje);
      setForm((actual) => ({ ...actual, foto_url: "" }));
      setNombreFoto("");
      event.target.value = "";
    }

    if (!TIPOS_ACEPTADOS_IMAGEN.test(archivo.type)) {
      rechazar("Formato no soportado. Usa PNG, JPG o WEBP.");
      return;
    }
    if (archivo.size > MAX_ARCHIVO_IMAGEN) {
      rechazar("La imagen seleccionada es demasiado grande.");
      return;
    }

    try {
      const resultado = await comprimirImagen(archivo);
      setForm((actual) => ({ ...actual, foto_url: resultado }));
      setNombreFoto(archivo.name);
    } catch (err) {
      rechazar(err.message);
    }
  }

  function quitarFoto() {
    setForm((actual) => ({ ...actual, foto_url: "" }));
    setNombreFoto("");
    setErrorFoto("");
    if (inputFoto.current) inputFoto.current.value = "";
  }

  function perfil(rol) {
    return usuarios.filter((usuario) => usuario.rol === rol);
  }

  const operadorSeleccionado = perfil("OPERADOR").find(
    (item) => String(item.persona?.id_persona) === String(form.id_operador)
  );
  const nombreResponsable = operadorSeleccionado
    ? `${operadorSeleccionado.persona?.nombres || ""} ${operadorSeleccionado.persona?.apellidos || ""}`.trim()
    : "";

  async function registrar(event) {
    event.preventDefault();
    setError("");
    setMensaje("");
    setGuardando(true);
    try {
      if (!form.latitud || !form.longitud) {
        throw new Error("Marca la ubicación exacta de la estación en el mapa.");
      }
      const respuesta = await estacionesService.crear({
        ...form,
        responsable: nombreResponsable || "",
      });
      const idEstacion = respuesta.estacion?.id_estacion;
      if (idsBrigadas.length > 0 && idEstacion) {
        await estacionesService.asignarBrigadas(idEstacion, idsBrigadas);
      }
      setMensaje(
        `${respuesta.mensaje || "Estación registrada correctamente"}. ${
          idsBrigadas.length > 0 ? `${idsBrigadas.length} brigada(s) asignada(s) y ` : ""
        }la lista de estaciones ya se actualizó.`
      );
      setForm(VACIO);
      setIdsBrigadas([]);
      setDireccionDetectada(null);
      await cargarEstaciones();
      setNombreFoto("");
      if (inputFoto.current) inputFoto.current.value = "";
    } catch (err) {
      // No tocamos `form`: el usuario conserva lo que ya escribió.
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <AppLayout ancha>
      <section className="cuenta-tarjeta cuenta-tarjeta-ancha">
        <h1>Registrar estación</h1>
        <p className="bajada">
          El nombre no se puede repetir. Registra al menos 2 teléfonos (7 a 8 dígitos cada uno),
          la ubicación exacta en el mapa (calle/avenida, zona, ciudad y departamento) y las brigadas
          disponibles de la estación. El responsable de la estación es el operador asignado (se completa
          automáticamente al elegirlo). Los datos de texto se guardan en mayúsculas.
        </p>
        {error && <p className="aviso">{error}</p>}
        {mensaje && <p className="ok">{mensaje}</p>}

        <form className="form-acceso" onSubmit={registrar} noValidate>
          <div className="est-foto-form">
            <div className="est-foto-form-vista">
              <img
                src={form.foto_url || FOTO_ESTACION_PREDETERMINADA}
                alt="Vista previa de la estación"
              />
              <span className="est-foto-form-etiqueta">
                {form.foto_url ? "Foto seleccionada" : "Foto de ejemplo"}
              </span>
            </div>
            <label className="campo est-foto-form-campo" htmlFor="est-foto">
              <span>Foto de la estación</span>
              <input
                id="est-foto"
                ref={inputFoto}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={elegirFoto}
              />
              <small>PNG, JPG o WEBP · se comprime automáticamente</small>
              {nombreFoto && <small className="est-foto-nombre">{nombreFoto}</small>}
              {errorFoto && <small className="aviso">{errorFoto}</small>}
              {form.foto_url && (
                <button type="button" className="vg-boton-secundario" onClick={quitarFoto}>
                  Quitar foto
                </button>
              )}
            </label>
          </div>

          <div className="rejilla">
            <Campo
              id="est-nombre"
              name="nombre"
              etiqueta="Nombre (único)"
              value={form.nombre}
              onChange={cambiar}
              maxLength={100}
              required
            />
            <label className="campo" htmlFor="est-responsable">
              <span>Responsable (operador asignado)</span>
              <input
                id="est-responsable"
                type="text"
                value={nombreResponsable || "Selecciona un operador para asignar responsable"}
                readOnly
                disabled
              />
              <small>El responsable es el operador de la estación (no el administrador).</small>
            </label>
          </div>
          <Campo
            id="est-direccion"
            name="direccion"
            etiqueta="Dirección"
            value={form.direccion}
            onChange={cambiar}
            maxLength={255}
            required
          />
          <div className="rejilla rejilla-tres">
            <Campo
              id="est-telefono"
              name="telefono"
              etiqueta="Teléfono 1 *"
              value={form.telefono}
              onChange={cambiar}
              maxLength={20}
              placeholder="Ej. 4421111"
              required
            />
            <Campo
              id="est-telefono2"
              name="telefono2"
              etiqueta="Teléfono 2 *"
              value={form.telefono2}
              onChange={cambiar}
              maxLength={20}
              placeholder="Ej. 71234567"
              required
            />
            <Campo
              id="est-telefono3"
              name="telefono3"
              etiqueta="Teléfono 3 (opcional)"
              value={form.telefono3}
              onChange={cambiar}
              maxLength={20}
              placeholder="Opcional"
            />
          </div>
          <small className="muted">Cada teléfono debe tener entre 7 y 8 dígitos numéricos.</small>

          <div className="rejilla">
            <Campo
              id="est-latitud"
              name="latitud"
              etiqueta="Latitud"
              value={form.latitud}
              onChange={cambiar}
              placeholder="-17.4200"
            />
            <Campo
              id="est-longitud"
              name="longitud"
              etiqueta="Longitud"
              value={form.longitud}
              onChange={cambiar}
              placeholder="-66.1500"
            />
          </div>
          <MapaUbicacion
            latitud={form.latitud}
            longitud={form.longitud}
            onSeleccionar={seleccionarCoordenadas}
          />
          {direccionDetectada && (
            <p className="ok">
              Dirección detectada en el mapa: <strong>{direccionDetectada.ubicacion}</strong>
              {direccionDetectada.calle ? ` · Calle/Avenida: ${direccionDetectada.calle}` : ""}
              {direccionDetectada.zona ? ` · Zona: ${direccionDetectada.zona}` : ""}
              {direccionDetectada.ciudad ? ` · Ciudad: ${direccionDetectada.ciudad}` : ""}
              {direccionDetectada.departamento ? ` · Departamento: ${direccionDetectada.departamento}` : ""}
            </p>
          )}

          <label className="campo" htmlFor="est-operador">
            <span>Operador asignado</span>
            <select id="est-operador" name="id_operador" value={form.id_operador} onChange={cambiar}>
              <option value="">Sin asignar</option>
              {perfil("OPERADOR").map((usuario) => (
                <option key={usuario.persona?.id_persona} value={usuario.persona?.id_persona}>
                  {usuario.persona?.nombres} {usuario.persona?.apellidos}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="me-brigadas-opciones">
            <legend>Brigadas activas y disponibles para la estación</legend>
            {brigadas.length > 0 ? (
              brigadas.map((brigada) => (
                <label key={brigada.id_brigada} className="me-brigada-opcion">
                  <input
                    type="checkbox"
                    checked={idsBrigadas.includes(brigada.id_brigada)}
                    onChange={() => alternarBrigada(brigada.id_brigada)}
                  />
                  <span>
                    {brigada.nombre}
                    {brigada.estacion ? ` (actualmente en ${brigada.estacion})` : ""}
                    {brigada.total_miembros != null
                      ? ` · ${brigada.total_miembros} miembro(s)`
                      : ""}
                  </span>
                </label>
              ))
            ) : (
              <p className="re-vacio-seccion">No hay brigadas activas y disponibles.</p>
            )}
          </fieldset>

          <div className="acciones-form">
            <button className="boton boton-oscuro" type="submit" disabled={guardando}>
              {guardando ? "Guardando…" : "Registrar estación"}
            </button>
            <Link to="/recursos/unidades/nueva">Registrar unidad o recurso →</Link>
            <Link to="/recursos/consultar">Consultar infraestructura →</Link>
          </div>
        </form>
      </section>
    </AppLayout>
  );
}
