import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ModalMarco from "./ModalMarco";
import Icono from "../layout/IconosVigia";
import Campo from "../common/Campo";
import MapaUbicacion from "../common/MapaUbicacion";
import { estadoRecurso, estadoUnidad, iconoRecurso } from "../recursos/estadosRecursos";
import ImagenEstacion from "../recursos/ImagenEstacion";
import { FOTO_ESTACION_PREDETERMINADA } from "../recursos/fotoEstacion";
import {
  comprimirImagen,
  MAX_ARCHIVO_IMAGEN,
  TIPOS_ACEPTADOS_IMAGEN,
} from "../recursos/comprimirImagen";
import { useVigia } from "../../context/VigiaContext";
import { useAuth } from "../../hooks/useAuth";
import * as estacionesService from "../../services/estacionesService";
import * as usuariosService from "../../services/usuariosService";
import { incidentesService } from "../../services/incidentesService";
import { listarZonas } from "../../services/zonasService";
import { etiquetaZona, zonaPorCoordenadas } from "../../utils/zonasGeo";

function idDe(registro) {
  return registro.id_unidad ?? registro.id_recurso ?? registro.id;
}

function hoy() {
  const fecha = new Date();
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
}

function fechaLegible(valor) {
  if (!valor) return "—";
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? valor : fecha.toLocaleString();
}

const FORM_VACIO = {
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
  foto_url: "",
};
const BAJA_VACIA = {
  justificativo_baja: "",
  tipo_baja: "TEMPORAL",
  fecha_reactivacion: "",
};
const LLAMADA_VACIA = {
  telefono: "",
  destinatario: "",
  motivo: "",
  resultado: "CONTACTADO",
};
const ATENCION_VACIA = { id_incidente: "", rol: "", observaciones: "" };

export default function ModalEstacion() {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const esAdmin = usuario?.rol === "ADMINISTRADOR";
  const {
    estacionSeleccionada,
    cerrarEstacion,
    editarEstacion,
    cambiarEstadoEstacion,
    cargarEstaciones,
  } = useVigia();
  const idEstacion = estacionSeleccionada?.id_estacion ?? null;

  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [baja, setBaja] = useState(BAJA_VACIA);
  const [sectorNuevo, setSectorNuevo] = useState("");
  const [quitarFoto, setQuitarFoto] = useState(false);
  const [nombreFoto, setNombreFoto] = useState("");
  const [errorFoto, setErrorFoto] = useState("");
  const [llamadas, setLlamadas] = useState([]);
  const [formLlamada, setFormLlamada] = useState(LLAMADA_VACIA);
  const [incidentes, setIncidentes] = useState([]);
  const [atendidos, setAtendidos] = useState([]);
  const [formAtencion, setFormAtencion] = useState(ATENCION_VACIA);
  const [cercanas, setCercanas] = useState([]);
  const [justificativoReasignacion, setJustificativoReasignacion] = useState("");
  const [usuarios, setUsuarios] = useState([]);
  const [zonas, setZonas] = useState([]);
  const [zonaDetectada, setZonaDetectada] = useState("");
  const [aviso, setAviso] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const inputFoto = useRef(null);

  useEffect(() => {
    if (!idEstacion || !estacionSeleccionada) return undefined;
    let activo = true;
    setForm({
      nombre: estacionSeleccionada.nombre || "",
      direccion: estacionSeleccionada.direccion || "",
      telefono: estacionSeleccionada.telefono || "",
      telefono2: estacionSeleccionada.telefono2 || "",
      telefono3: estacionSeleccionada.telefono3 || "",
      responsable: estacionSeleccionada.responsable || "",
      sector: estacionSeleccionada.sector || "",
      latitud: estacionSeleccionada.latitud ?? "",
      longitud: estacionSeleccionada.longitud ?? "",
      id_operador: estacionSeleccionada.id_operador || "",
      id_bombero: estacionSeleccionada.id_bombero || "",
      foto_url: "",
    });
    setBaja({
      justificativo_baja:
        estacionSeleccionada.justificativo_baja || estacionSeleccionada.motivo_baja || "",
      tipo_baja: estacionSeleccionada.tipo_baja || "TEMPORAL",
      fecha_reactivacion: estacionSeleccionada.fecha_reactivacion?.slice(0, 10) || "",
    });
    setEditando(false);
    setAviso(null);
    setZonaDetectada("");

    Promise.all([
      estacionesService.listarLlamadas(idEstacion).catch(() => []),
      estacionesService.incidentesAtendidos(idEstacion).catch(() => []),
      incidentesService.listar({}).then((r) => r.data || []).catch(() => []),
      estacionesService.cercanas(idEstacion).catch(() => []),
      usuariosService.listar().catch(() => []),
      listarZonas().then((respuesta) => respuesta.data || []).catch(() => []),
    ]).then(([listaLlamadas, listaAtendidos, listaIncidentes, listaCercanas, listaUsuarios, listaZonas]) => {
      if (!activo) return;
      setLlamadas(Array.isArray(listaLlamadas) ? listaLlamadas : []);
      setAtendidos(Array.isArray(listaAtendidos) ? listaAtendidos : []);
      setIncidentes(Array.isArray(listaIncidentes) ? listaIncidentes : []);
      setCercanas(Array.isArray(listaCercanas) ? listaCercanas : []);
      setUsuarios(Array.isArray(listaUsuarios) ? listaUsuarios : []);
      setZonas(Array.isArray(listaZonas) ? listaZonas : []);
    });
    return () => {
      activo = false;
    };
    // Se recarga solo al abrir otra estación; las actualizaciones se hacen con `refrescar`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idEstacion]);

  if (!estacionSeleccionada) return null;

  const estacion = estacionSeleccionada;
  const deBaja = estacion.estado === "DE_BAJA";
  const tieneDotacion =
    estacion.unidades.length > 0 ||
    estacion.recursos.some((recurso) => Number(recurso.cantidad) > 0);
  const telefonos = [
    estacion.telefono,
    estacion.telefono2,
    estacion.telefono3,
  ].filter(Boolean);
  const inhabilitadas = [
    ...estacion.unidades
      .filter((item) => item.dada_de_baja || ["FUERA_DE_SERVICIO", "MANTENIMIENTO"].includes(item.estado))
      .map((item) => ({ ...item, categoria: "UNIDAD" })),
    ...estacion.recursos
      .filter((item) => item.dada_de_baja || ["DANADO", "DE_BAJA", "AGOTADO"].includes(item.estado))
      .map((item) => ({ ...item, categoria: "RECURSO" })),
  ];

  function cambiarCampo(evento) {
    if (["sector", "latitud", "longitud"].includes(evento.target.name)) {
      setZonaDetectada("");
    }
    setForm((actual) => ({ ...actual, [evento.target.name]: evento.target.value }));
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

  function avisar(tipo, texto) {
    setAviso({ tipo, texto });
  }

  async function refrescar(mensaje) {
    await cargarEstaciones();
    avisar("ok", mensaje);
  }

  function perfil(rol) {
    return usuarios.filter((usuarioItem) => usuarioItem.rol === rol);
  }

  async function elegirFoto(evento) {
    const archivo = evento.target.files?.[0];
    setErrorFoto("");
    if (!archivo) return;
    function rechazar(mensaje) {
      setErrorFoto(mensaje);
      setForm((actual) => ({ ...actual, foto_url: "" }));
      setNombreFoto("");
      evento.target.value = "";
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
      setQuitarFoto(false);
      setNombreFoto(archivo.name);
    } catch (err) {
      rechazar(err.message);
    }
  }

  function descartarFoto() {
    setQuitarFoto(true);
    setForm((actual) => ({ ...actual, foto_url: "" }));
    setNombreFoto("");
    setErrorFoto("");
    if (inputFoto.current) inputFoto.current.value = "";
  }

  async function guardarEdicion(evento) {
    evento.preventDefault();
    setAviso(null);
    setGuardando(true);
    try {
      const datos = {
        nombre: form.nombre,
        direccion: form.direccion,
        telefono: form.telefono,
        telefono2: form.telefono2,
        telefono3: form.telefono3,
        responsable: form.responsable,
        sector: form.sector,
        latitud: form.latitud,
        longitud: form.longitud,
        id_operador: form.id_operador,
        id_bombero: form.id_bombero,
      };
      if (quitarFoto || form.foto_url) datos.foto_url = quitarFoto ? "" : form.foto_url;
      const resultado = await editarEstacion(estacion.id_estacion, datos);
      if (!resultado.ok) {
        avisar("error", resultado.error);
        return;
      }
      setEditando(false);
      setNombreFoto("");
      setQuitarFoto(false);
      if (inputFoto.current) inputFoto.current.value = "";
      await refrescar(`${resultado.mensaje} La ficha se actualizó automáticamente.`);
    } finally {
      setGuardando(false);
    }
  }

  async function alternarBaja() {
    if (!deBaja) {
      if (!baja.justificativo_baja.trim()) {
        avisar("error", "Escribe el justificativo antes de dar de baja la estación.");
        return;
      }
      if (baja.tipo_baja === "TEMPORAL" && !baja.fecha_reactivacion) {
        avisar("error", "Indica la fecha estimada de reactivación para una baja temporal.");
        return;
      }
      if (
        !window.confirm(
          `¿Dar de baja "${estacion.nombre}"? La estación no se eliminará: seguirá en el sistema y podrás reactivarla.`
        )
      ) {
        return;
      }
    }
    setAviso(null);
    setGuardando(true);
    try {
      const resultado = await cambiarEstadoEstacion(
        estacion.id_estacion,
        deBaja ? "ACTIVA" : "DE_BAJA",
        deBaja ? {} : baja
      );
      if (!resultado.ok) {
        avisar("error", resultado.error);
        return;
      }
      await refrescar(`${resultado.mensaje} La lista se actualizó automáticamente.`);
    } finally {
      setGuardando(false);
    }
  }

  async function moverSector(evento) {
    evento.preventDefault();
    if (!sectorNuevo.trim() || !baja.justificativo_baja.trim()) {
      avisar("error", "Indica el sector de destino y un justificativo para el traslado.");
      return;
    }
    setGuardando(true);
    try {
      await estacionesService.moverSector(estacion.id_estacion, {
        sector_nuevo: sectorNuevo,
        justificativo_baja: baja.justificativo_baja,
      });
      setSectorNuevo("");
      await refrescar("Estación movida de sector y justificada.");
    } catch (err) {
      avisar("error", err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function despachar(unidad) {
    const destino = unidad.estado === "DISPONIBLE" ? "EN_MISION" : "DISPONIBLE";
    setGuardando(true);
    try {
      await estacionesService.cambiarEstado("unidad", idDe(unidad), destino, "");
      await refrescar(destino === "EN_MISION" ? "Unidad despachada." : "Unidad de regreso en base.");
    } catch (err) {
      avisar("error", err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function ajustarRecurso(recurso, delta) {
    setGuardando(true);
    try {
      await estacionesService.editarUnidadRecurso("recurso", idDe(recurso), {
        cantidad: Math.max(1, Number(recurso.cantidad || 0) + delta),
      });
      await refrescar("Inventario actualizado.");
    } catch (err) {
      avisar("error", err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function registrarAtencion(evento) {
    evento.preventDefault();
    if (!formAtencion.id_incidente) {
      avisar("error", "Selecciona un incidente antes de registrar la atención.");
      return;
    }
    setGuardando(true);
    try {
      await estacionesService.registrarAtencion(estacion.id_estacion, formAtencion);
      setAtendidos(await estacionesService.incidentesAtendidos(estacion.id_estacion));
      setFormAtencion(ATENCION_VACIA);
      avisar("ok", "Atención registrada en el historial de la estación.");
    } catch (err) {
      avisar("error", err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function registrarLlamada(evento) {
    evento.preventDefault();
    if (!formLlamada.telefono) {
      avisar("error", "Selecciona uno de los teléfonos registrados.");
      return;
    }
    setGuardando(true);
    try {
      await estacionesService.registrarLlamada(estacion.id_estacion, formLlamada);
      setLlamadas(await estacionesService.listarLlamadas(estacion.id_estacion));
      setFormLlamada(LLAMADA_VACIA);
      avisar("ok", "Llamada registrada con responsable, operador y bombero.");
    } catch (err) {
      avisar("error", err.message);
    } finally {
      setGuardando(false);
    }
  }

  async function reasignarInhabilitado(item) {
    const justificativo =
      justificativoReasignacion ||
      estacion.justificativo_baja ||
      "Reasignación por unidad/recurso inhabilitado";
    setGuardando(true);
    try {
      const respuesta = await estacionesService.reasignar(item.categoria.toLowerCase(), idDe(item), {
        justificativo_baja: justificativo,
      });
      await refrescar(
        `${item.identificador} reasignado a ${respuesta.registro.estacion || "otra estación"}${
          respuesta.registro.distancia_km != null ? ` (${respuesta.registro.distancia_km} km)` : ""
        }.`
      );
    } catch (err) {
      avisar("error", err.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <ModalMarco
      onCerrar={cerrarEstacion}
      className="vg-modal-estacion"
      etiqueta={`Gestión de ${estacion.nombre}`}
    >
      <div className="me-foto">
        <ImagenEstacion estacion={estacion} />
        <span className="me-foto-etiqueta">Vista de la estación</span>
      </div>
      <div className="me-cabecera">
        <span className="me-cabecera-icono"><Icono nombre="estacion" tamano={26} /></span>
        <div>
          <span className="me-etiqueta">Gestión de estación</span>
          <h2>
            {estacion.nombre}{" "}
            <span className={`me-estado-badge${deBaja ? " me-estado-badge-baja" : ""}`}>
              <i className="vg-punto" /> {deBaja ? "De baja" : "Activa"}
            </span>
          </h2>
          <p><Icono nombre="ubicacion" tamano={14} /> {estacion.direccion || "Ubicación sin registrar"}</p>
        </div>
      </div>

      <div className="me-cuerpo">
        {esAdmin && (
          <section className="me-seccion me-admin-estacion">
            <div className="me-seccion-titulo">
              <h3><Icono nombre="estacion" tamano={17} /> Datos de la estación</h3>
              <span>Solo administradores</span>
            </div>

            {!editando ? (
              <>
                <p className="me-resumen-estado">
                  Teléfonos: {telefonos.join(" / ") || "sin registrar"}
                  {estacion.responsable ? ` · Responsable: ${estacion.responsable}` : ""}
                  {estacion.sector ? ` · Sector: ${estacion.sector}` : ""}
                  {estacion.latitud != null && estacion.longitud != null
                    ? ` · Coordenadas: ${estacion.latitud}, ${estacion.longitud}`
                    : ""}
                </p>
                <p className="me-resumen-estado">
                  Operador: {estacion.operador || "sin asignar"} · Bombero:{" "}
                  {estacion.bombero || "sin asignar"}
                  {deBaja && estacion.justificativo_baja
                    ? ` · Baja ${estacion.tipo_baja}: ${estacion.justificativo_baja}`
                    : ""}
                  {deBaja && estacion.fecha_reactivacion
                    ? ` · Reactivación prevista: ${fechaLegible(estacion.fecha_reactivacion)}`
                    : ""}
                </p>

                {deBaja && (
                  <div className="me-form-baja">
                    <label className="vg-campo me-motivo">
                      <span>Justificativo de baja</span>
                      <input
                        type="text"
                        value={baja.justificativo_baja}
                        maxLength={500}
                        placeholder="Ej. Cierre temporal por mantenimiento"
                        onChange={(evento) =>
                          setBaja((actual) => ({ ...actual, justificativo_baja: evento.target.value }))
                        }
                      />
                    </label>
                    <form className="me-edicion-campos" onSubmit={moverSector}>
                      <label className="vg-campo">
                        <span>Mover de sector (estación dada de baja)</span>
                        <input
                          type="text"
                          value={sectorNuevo}
                          maxLength={100}
                          placeholder="Sector de destino"
                          onChange={(evento) => setSectorNuevo(evento.target.value)}
                        />
                      </label>
                      <button type="submit" className="vg-boton-secundario" disabled={guardando}>
                        Registrar traslado
                      </button>
                    </form>
                    {estacion.sector_anterior && (
                      <p className="me-resumen-estado">
                        Sector anterior: {estacion.sector_anterior}
                      </p>
                    )}
                  </div>
                )}

                {!deBaja && (
                  <div className="me-form-baja">
                    <label className="vg-campo me-motivo">
                      <span>Justificativo de baja (obligatorio)</span>
                      <input
                        type="text"
                        value={baja.justificativo_baja}
                        maxLength={500}
                        placeholder="Ej. Cierre temporal por mantenimiento"
                        onChange={(evento) =>
                          setBaja((actual) => ({ ...actual, justificativo_baja: evento.target.value }))
                        }
                      />
                    </label>
                    <div className="me-edicion-campos">
                      <label className="vg-campo">
                        <span>Tipo de baja</span>
                        <select
                          value={baja.tipo_baja}
                          onChange={(evento) =>
                            setBaja((actual) => ({ ...actual, tipo_baja: evento.target.value }))
                          }
                        >
                          <option value="TEMPORAL">Temporal</option>
                          <option value="PERMANENTE">Permanente</option>
                        </select>
                      </label>
                      {baja.tipo_baja === "TEMPORAL" && (
                        <label className="vg-campo">
                          <span>Fecha estimada de reactivación</span>
                          <input
                            type="date"
                            min={hoy()}
                            value={baja.fecha_reactivacion}
                            onChange={(evento) =>
                              setBaja((actual) => ({ ...actual, fecha_reactivacion: evento.target.value }))
                            }
                          />
                        </label>
                      )}
                    </div>
                  </div>
                )}

                <div className="me-acciones-admin">
                  <button
                    type="button"
                    className="vg-boton-secundario"
                    onClick={() => {
                      setForm((actual) => ({
                        ...actual,
                        nombre: estacion.nombre || "",
                        direccion: estacion.direccion || "",
                        telefono: estacion.telefono || "",
                        telefono2: estacion.telefono2 || "",
                        telefono3: estacion.telefono3 || "",
                        responsable: estacion.responsable || "",
                        sector: estacion.sector || "",
                        latitud: estacion.latitud ?? "",
                        longitud: estacion.longitud ?? "",
                        id_operador: estacion.id_operador || "",
                        id_bombero: estacion.id_bombero || "",
                        foto_url: "",
                      }));
                      setQuitarFoto(false);
                      setNombreFoto("");
                      setErrorFoto("");
                      setAviso(null);
                      setEditando(true);
                    }}
                  >
                    <Icono nombre="editar" tamano={16} /> Editar datos y foto
                  </button>
                  <button
                    type="button"
                    className={deBaja ? "vg-boton-secundario" : "me-boton-baja"}
                    onClick={alternarBaja}
                    disabled={guardando}
                  >
                    <Icono nombre={deBaja ? "check" : "alerta"} tamano={16} />
                    {deBaja ? "Reactivar estación" : "Dar de baja"}
                  </button>
                </div>
              </>
            ) : (
              <form className="me-edicion-form" onSubmit={guardarEdicion}>
                <div className="me-edicion-foto">
                  <img
                    src={form.foto_url || FOTO_ESTACION_PREDETERMINADA}
                    alt="Vista previa de la foto de la estación"
                  />
                  <span>
                    {quitarFoto
                      ? "La foto se quitará al guardar"
                      : form.foto_url
                        ? "Foto nueva seleccionada"
                        : "Foto actual conservada"}
                  </span>
                  <label className="vg-campo">
                    <span>Cambiar fotografía</span>
                    <input
                      ref={inputFoto}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={elegirFoto}
                    />
                    <small>PNG, JPG o WEBP · se comprime automáticamente</small>
                    {nombreFoto && <small className="est-foto-nombre">{nombreFoto}</small>}
                    {errorFoto && <small className="aviso">{errorFoto}</small>}
                  </label>
                  {(estacion.tiene_foto || form.foto_url) && (
                    <button type="button" className="vg-boton-secundario" onClick={descartarFoto}>
                      Quitar foto
                    </button>
                  )}
                </div>

                <div className="me-edicion-campos">
                  <Campo id={`me-nombre-${estacion.id_estacion}`} name="nombre" etiqueta="Nombre (único)" value={form.nombre} onChange={cambiarCampo} maxLength={100} required />
                  <Campo id={`me-responsable-${estacion.id_estacion}`} name="responsable" etiqueta="Responsable" value={form.responsable} onChange={cambiarCampo} maxLength={100} />
                  <Campo id={`me-direccion-${estacion.id_estacion}`} name="direccion" etiqueta="Dirección" value={form.direccion} onChange={cambiarCampo} maxLength={255} required />
                  <Campo id={`me-telefono-${estacion.id_estacion}`} name="telefono" etiqueta="Teléfono 1" value={form.telefono} onChange={cambiarCampo} maxLength={20} required />
                  <Campo id={`me-telefono2-${estacion.id_estacion}`} name="telefono2" etiqueta="Teléfono 2" value={form.telefono2} onChange={cambiarCampo} maxLength={20} />
                  <Campo id={`me-telefono3-${estacion.id_estacion}`} name="telefono3" etiqueta="Teléfono 3" value={form.telefono3} onChange={cambiarCampo} maxLength={20} />
                  <Campo id={`me-sector-${estacion.id_estacion}`} name="sector" etiqueta="Sector" value={form.sector} onChange={cambiarCampo} maxLength={100} />
                  <Campo id={`me-latitud-${estacion.id_estacion}`} name="latitud" etiqueta="Latitud" value={form.latitud} onChange={cambiarCampo} placeholder="-17.4200" />
                  <Campo id={`me-longitud-${estacion.id_estacion}`} name="longitud" etiqueta="Longitud" value={form.longitud} onChange={cambiarCampo} placeholder="-66.1500" />
                  <label className="vg-campo">
                    <span>Operador asignado</span>
                    <select name="id_operador" value={form.id_operador} onChange={cambiarCampo}>
                      <option value="">Sin asignar</option>
                      {perfil("OPERADOR").map((item) => (
                        <option key={item.persona?.id_persona} value={item.persona?.id_persona}>
                          {item.persona?.nombres} {item.persona?.apellidos}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="vg-campo">
                    <span>Bombero a cargo</span>
                    <select name="id_bombero" value={form.id_bombero} onChange={cambiarCampo}>
                      <option value="">Sin asignar</option>
                      {perfil("BOMBERO").map((item) => (
                        <option key={item.persona?.id_persona} value={item.persona?.id_persona}>
                          {item.persona?.nombres} {item.persona?.apellidos}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <MapaUbicacion
                  latitud={form.latitud}
                  longitud={form.longitud}
                  onSeleccionar={seleccionarCoordenadas}
                  altura={220}
                />
                {zonaDetectada && (
                  <p className="ok">
                    Zona detectada automáticamente: <strong>{zonaDetectada}</strong>. El sector
                    se actualizó.
                  </p>
                )}

                <div className="me-acciones-admin">
                  <button type="submit" className="vg-boton-principal" disabled={guardando}>
                    <Icono nombre="check" tamano={16} />
                    {guardando ? "Guardando…" : "Guardar cambios"}
                  </button>
                  <button
                    type="button"
                    className="vg-boton-secundario"
                    onClick={() => setEditando(false)}
                    disabled={guardando}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            {aviso && (
              <p className={`me-confirmacion${aviso.tipo === "error" ? " me-confirmacion-error" : ""}`}>
                <Icono nombre={aviso.tipo === "error" ? "alerta" : "check"} tamano={15} />
                {aviso.texto}
              </p>
            )}
          </section>
        )}

        {estacion.latitud != null && estacion.longitud != null && (
          <section className="me-seccion">
            <div className="me-seccion-titulo">
              <h3><Icono nombre="ubicacion" tamano={17} /> Ubicación exacta</h3>
              <span>Coordenadas registradas</span>
            </div>
            <MapaUbicacion
              latitud={estacion.latitud}
              longitud={estacion.longitud}
              seleccionable={false}
              altura={220}
            />
          </section>
        )}

        <div className="me-acciones-admin">
          <button
            type="button"
            className="vg-boton-secundario"
            onClick={() => {
              cerrarEstacion();
              navigate(`/recursos/unidades/nueva?estacion=${estacion.id_estacion}`);
            }}
          >
            <Icono nombre="mas" tamano={16} /> Agregar unidad o recurso a esta estación
          </button>
        </div>

        <section className="me-seccion">
          <div className="me-seccion-titulo">
            <h3><Icono nombre="automovil" tamano={17} /> Unidades</h3>
            <span>{estacion.unidades.length} registradas</span>
          </div>
          {estacion.unidades.length > 0 ? (
            <ul className="me-listado">
              {estacion.unidades.map((unidad) => {
                const estado = estadoUnidad(unidad.estado);
                const enBase = unidad.estado === "DISPONIBLE";
                return (
                  <li className="me-fila" key={idDe(unidad)}>
                    <span className="me-fila-icono"><Icono nombre="automovil" tamano={20} /></span>
                    <span className="me-fila-datos">
                      <strong>Unidad Móvil {unidad.codigo || "—"}</strong>
                      <small>
                        {unidad.tipo || "Vehículo"} · Placa/código {unidad.codigo || "—"}
                        {unidad.descripcion ? ` · ${unidad.descripcion}` : ""}
                        {unidad.unidad_medida ? ` · ${unidad.unidad_medida}` : ""}
                      </small>
                    </span>
                    <span className={`re-estado ${estado.clase}`}>
                      <i className="vg-punto" /> {unidad.dada_de_baja ? "De baja" : estado.etiqueta}
                    </span>
                    <button
                      type="button"
                      className="me-boton-accion"
                      onClick={() => despachar(unidad)}
                    >
                      {enBase ? "Despachar" : "Regresar a base"}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="re-vacio-seccion">Esta estación no tiene unidades registradas.</p>
          )}
        </section>

        <section className="me-seccion">
          <div className="me-seccion-titulo">
            <h3><Icono nombre="capas" tamano={17} /> Recursos disponibles</h3>
            <span>Ajusta el inventario</span>
          </div>
          {estacion.recursos.length > 0 ? (
            <ul className="me-listado">
              {estacion.recursos.map((recurso) => {
                const estado = estadoRecurso(recurso.estado);
                return (
                  <li className="me-fila" key={idDe(recurso)}>
                    <span className="me-fila-icono">
                      <Icono nombre={iconoRecurso(recurso.tipo_recurso)} tamano={20} />
                    </span>
                    <span className="me-fila-datos">
                      <strong>{recurso.nombre}</strong>
                      <small>
                        {recurso.dada_de_baja ? "De baja" : estado.etiqueta}
                        {recurso.tipo_recurso ? ` · ${recurso.tipo_recurso}` : ""}
                        {recurso.descripcion ? ` · ${recurso.descripcion}` : ""}
                      </small>
                    </span>
                    <div className="me-contador">
                      <button type="button" onClick={() => ajustarRecurso(recurso, -1)} aria-label={`Reducir ${recurso.nombre}`}>
                        <Icono nombre="menos" tamano={15} />
                      </button>
                      <strong>{recurso.cantidad}</strong>
                      <button type="button" onClick={() => ajustarRecurso(recurso, 1)} aria-label={`Aumentar ${recurso.nombre}`}>
                        <Icono nombre="mas" tamano={15} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="re-vacio-seccion">Esta estación no tiene recursos registrados.</p>
          )}
        </section>

        <section className="me-seccion">
          <div className="me-seccion-titulo">
            <h3><Icono nombre="alerta" tamano={17} /> Unidades inhabilitadas y reasignación</h3>
            <span>{inhabilitadas.length} registros</span>
          </div>
          {inhabilitadas.length > 0 ? (
            <>
              <ul className="me-listado">
                {inhabilitadas.map((item) => (
                  <li className="me-fila" key={`${item.categoria}-${idDe(item)}`}>
                    <span className="me-fila-icono"><Icono nombre="mantenimiento" tamano={20} /></span>
                    <span className="me-fila-datos">
                      <strong>{item.identificador || item.codigo || item.nombre}</strong>
                      <small>
                        {item.categoria} · {item.justificativo_baja || "sin justificativo"}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
              <label className="vg-campo">
                <span>Justificativo para reasignar a la estación cercana</span>
                <input
                  type="text"
                  value={justificativoReasignacion}
                  maxLength={500}
                  placeholder="Ej. Continuidad del servicio"
                  onChange={(evento) => setJustificativoReasignacion(evento.target.value)}
                />
              </label>
              <div className="me-acciones-admin">
                {inhabilitadas.map((item) => (
                  <button
                    key={`reasignar-${item.categoria}-${idDe(item)}`}
                    type="button"
                    className="vg-boton-secundario"
                    onClick={() => reasignarInhabilitado(item)}
                    disabled={guardando || cercanas.length === 0}
                    title={
                      cercanas.length
                        ? `Destino sugerido: ${cercanas[0].nombre}`
                        : "No hay estaciones cercanas con unidades disponibles"
                    }
                  >
                    Reasignar {item.identificador || item.codigo || item.nombre}
                  </button>
                ))}
              </div>
              {cercanas.length > 0 && (
                <p className="me-resumen-estado">
                  Estación cercana sugerida: {cercanas[0].nombre}
                  {cercanas[0].distancia_km != null ? ` (${cercanas[0].distancia_km} km)` : ""} ·{" "}
                  {cercanas[0].unidades_disponibles} unidades libres.
                </p>
              )}
            </>
          ) : (
            <p className="re-vacio-seccion">No hay unidades ni recursos inhabilitados.</p>
          )}
        </section>

        <section className="me-seccion">
          <div className="me-seccion-titulo">
            <h3><Icono nombre="radio" tamano={17} /> Registro de llamadas</h3>
            <span>{telefonos.length} teléfonos · {llamadas.length} llamadas</span>
          </div>
          <form className="me-edicion-campos" onSubmit={registrarLlamada}>
            <label className="vg-campo">
              <span>Teléfono de la estación</span>
              <select
                value={formLlamada.telefono}
                onChange={(evento) => setFormLlamada((actual) => ({ ...actual, telefono: evento.target.value }))}
              >
                <option value="">Selecciona un teléfono…</option>
                {telefonos.map((telefono) => (
                  <option key={telefono} value={telefono}>{telefono}</option>
                ))}
              </select>
            </label>
            <label className="vg-campo">
              <span>A quién se llama</span>
              <input
                type="text"
                maxLength={100}
                value={formLlamada.destinatario}
                onChange={(evento) => setFormLlamada((actual) => ({ ...actual, destinatario: evento.target.value }))}
                required
              />
            </label>
            <label className="vg-campo">
              <span>Motivo</span>
              <input
                type="text"
                maxLength={255}
                value={formLlamada.motivo}
                onChange={(evento) => setFormLlamada((actual) => ({ ...actual, motivo: evento.target.value }))}
              />
            </label>
            <label className="vg-campo">
              <span>Resultado</span>
              <select
                value={formLlamada.resultado}
                onChange={(evento) => setFormLlamada((actual) => ({ ...actual, resultado: evento.target.value }))}
              >
                <option value="CONTACTADO">Contactado</option>
                <option value="SIN_RESPUESTA">Sin respuesta</option>
                <option value="OCUPADO">Ocupado</option>
                <option value="DERIVADO">Derivado</option>
              </select>
            </label>
            <button type="submit" className="vg-boton-principal" disabled={guardando}>
              <Icono nombre="mas" tamano={16} /> Registrar llamada
            </button>
          </form>
          {llamadas.length > 0 ? (
            <ul className="me-listado">
              {llamadas.map((llamada) => (
                <li className="me-fila" key={llamada.id_llamada}>
                  <span className="me-fila-icono"><Icono nombre="campana" tamano={20} /></span>
                  <span className="me-fila-datos">
                    <strong>{llamada.destinatario} · {llamada.telefono}</strong>
                    <small>
                      {fechaLegible(llamada.fecha_hora)} · {llamada.resultado}
                      {llamada.motivo ? ` · ${llamada.motivo}` : ""}
                      {llamada.responsable ? ` · Responsable: ${llamada.responsable}` : ""}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="re-vacio-seccion">Todavía no hay llamadas registradas.</p>
          )}
        </section>

        <section className="me-seccion">
          <div className="me-seccion-titulo">
            <h3><Icono nombre="incidente" tamano={17} /> Incidentes atendidos</h3>
            <span>{atendidos.length} atenciones registradas</span>
          </div>
          <form className="me-edicion-campos" onSubmit={registrarAtencion}>
            <label className="vg-campo">
              <span>Incidente</span>
              <select
                value={formAtencion.id_incidente}
                onChange={(evento) => setFormAtencion((actual) => ({ ...actual, id_incidente: evento.target.value }))}
              >
                <option value="">Selecciona un incidente…</option>
                {incidentes.map((item) => (
                  <option key={item.id_incidente} value={item.id_incidente}>
                    #{item.id_incidente} · {item.ubicacion || "sin ubicación"}
                  </option>
                ))}
              </select>
            </label>
            <label className="vg-campo">
              <span>Rol de la estación</span>
              <input
                type="text"
                maxLength={50}
                value={formAtencion.rol}
                onChange={(evento) => setFormAtencion((actual) => ({ ...actual, rol: evento.target.value }))}
                placeholder="Ej. Primera respuesta"
              />
            </label>
            <label className="vg-campo">
              <span>Observaciones</span>
              <input
                type="text"
                maxLength={500}
                value={formAtencion.observaciones}
                onChange={(evento) => setFormAtencion((actual) => ({ ...actual, observaciones: evento.target.value }))}
              />
            </label>
            <button
              type="submit"
              className="vg-boton-principal"
              disabled={guardando || !tieneDotacion}
              title={tieneDotacion ? undefined : "Registra una unidad o un recurso antes de asignar"}
            >
              <Icono nombre="check" tamano={16} /> Registrar atención
            </button>
          </form>
          {!tieneDotacion && (
            <p className="me-aviso-asignacion">
              <Icono nombre="alerta" tamano={15} />
              Registra al menos una unidad o un recurso con existencia antes de registrar atención.
            </p>
          )}
          {atendidos.length > 0 ? (
            <ul className="me-listado">
              {atendidos.map((item) => (
                <li className="me-fila" key={item.id_incidente}>
                  <span className="me-fila-icono"><Icono nombre="incidente" tamano={20} /></span>
                  <span className="me-fila-datos">
                    <strong>Incidente #{item.id_incidente}</strong>
                    <small>
                      {item.ubicacion || "sin ubicación"} · {item.estado || "sin estado"}
                      {item.rol ? ` · ${item.rol}` : ""} · {fechaLegible(item.fecha_atencion)}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="re-vacio-seccion">Esta estación todavía no tiene incidentes atendidos registrados.</p>
          )}
        </section>

        <p className="me-aviso-local">
          <Icono nombre="check" tamano={15} />
          Los cambios de estación, unidades, recursos, llamadas y atención de incidentes se guardan
          en la base de datos. La asignación de una estación a un incidente se registra en el
          historial de la ficha.
        </p>
      </div>
    </ModalMarco>
  );
}
