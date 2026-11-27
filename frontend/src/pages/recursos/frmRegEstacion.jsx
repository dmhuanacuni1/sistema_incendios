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
import { listarZonas } from "../../services/zonasService";
import { etiquetaZona, zonaPorCoordenadas } from "../../utils/zonasGeo";

const VACIO = {
  nombre: "",
  direccion: "",
  telefono: "",
  telefono2: "",
  telefono3: "",
  responsable: "",
  sector: "",
  latitud: "",
  longitud: "",
  id_operador: "",
  id_bombero: "",
  id_brigada: "",
  foto_url: "",
};

export default function FrmRegEstacion() {
  const { cargarEstaciones } = useVigia();
  const [form, setForm] = useState(VACIO);
  const [usuarios, setUsuarios] = useState([]);
  const [brigadas, setBrigadas] = useState([]);
  const [zonas, setZonas] = useState([]);
  const [zonaDetectada, setZonaDetectada] = useState("");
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
      brigadasService.listar().catch(() => []),
      listarZonas()
        .then((respuesta) => respuesta.data || [])
        .catch(() => []),
    ]).then(([listaUsuarios, listaBrigadas, listaZonas]) => {
      if (!activo) return;
      setUsuarios(Array.isArray(listaUsuarios) ? listaUsuarios : []);
      setBrigadas(Array.isArray(listaBrigadas) ? listaBrigadas : []);
      setZonas(Array.isArray(listaZonas) ? listaZonas : []);
    });
    return () => {
      activo = false;
    };
  }, []);

  function cambiar(event) {
    if (["sector", "latitud", "longitud"].includes(event.target.name)) {
      setZonaDetectada("");
    }
    setForm((actual) => ({ ...actual, [event.target.name]: event.target.value }));
  }

  function seleccionarCoordenadas(latitud, longitud) {
    const resultado = zonaPorCoordenadas(latitud, longitud, zonas);
    const nombreZona = etiquetaZona(resultado);
    setZonaDetectada(nombreZona);
    setForm((actual) => ({
      ...actual,
      latitud: String(latitud),
      longitud: String(longitud),
      sector: nombreZona || actual.sector,
    }));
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

  async function registrar(event) {
    event.preventDefault();
    setError("");
    setMensaje("");
    setGuardando(true);
    try {
      const { id_brigada, ...datosEstacion } = form;
      if (!datosEstacion.latitud || !datosEstacion.longitud) {
        throw new Error("Marca la ubicación exacta de la estación en el mapa.");
      }
      const respuesta = await estacionesService.crear(datosEstacion);
      const idEstacion = respuesta.estacion?.id_estacion;
      if (id_brigada && idEstacion) {
        await brigadasService.editar(Number(id_brigada), { id_estacion: idEstacion });
      }
      setMensaje(
        `${respuesta.mensaje || "Estación registrada correctamente"}. ${
          id_brigada ? "Brigada asignada y " : ""
        }la lista de estaciones ya se actualizó.`
      );
      setForm(VACIO);
      setZonaDetectada("");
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
          El nombre no se puede repetir. Registra hasta tres teléfonos, quién está a cargo,
          la ubicación exacta en el mapa y el personal y la brigada asignados.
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
            <Campo
              id="est-responsable"
              name="responsable"
              etiqueta="Responsable de la estación"
              value={form.responsable}
              onChange={cambiar}
              maxLength={100}
            />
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
              etiqueta="Teléfono 1"
              value={form.telefono}
              onChange={cambiar}
              maxLength={20}
              placeholder="Ej. 4421111"
              required
            />
            <Campo
              id="est-telefono2"
              name="telefono2"
              etiqueta="Teléfono 2"
              value={form.telefono2}
              onChange={cambiar}
              maxLength={20}
            />
            <Campo
              id="est-telefono3"
              name="telefono3"
              etiqueta="Teléfono 3"
              value={form.telefono3}
              onChange={cambiar}
              maxLength={20}
            />
          </div>

          <div className="rejilla">
            <Campo
              id="est-sector"
              name="sector"
              etiqueta="Sector"
              value={form.sector}
              onChange={cambiar}
              maxLength={100}
              placeholder="Ej. Sector Norte"
            />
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
          {zonaDetectada && (
            <p className="ok">
              Zona detectada automáticamente: <strong>{zonaDetectada}</strong>. El sector se
              actualizó.
            </p>
          )}

          <div className="rejilla rejilla-tres">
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
            <label className="campo" htmlFor="est-bombero">
              <span>Bombero a cargo</span>
              <select id="est-bombero" name="id_bombero" value={form.id_bombero} onChange={cambiar}>
                <option value="">Sin asignar</option>
                {perfil("BOMBERO").map((usuario) => (
                  <option key={usuario.persona?.id_persona} value={usuario.persona?.id_persona}>
                    {usuario.persona?.nombres} {usuario.persona?.apellidos}
                  </option>
                ))}
              </select>
            </label>
            <label className="campo" htmlFor="est-brigada">
              <span>Brigada de la estación</span>
              <select id="est-brigada" name="id_brigada" value={form.id_brigada} onChange={cambiar}>
                <option value="">Sin asignar</option>
                {brigadas.map((brigada) => (
                  <option key={brigada.id_brigada} value={brigada.id_brigada}>
                    {brigada.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>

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
