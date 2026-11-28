import { api, apiBlob } from "../api/client";

export function listar() {
  return api("/estaciones");
}

export function foto(idEstacion) {
  return apiBlob(`/estaciones/${idEstacion}/foto`);
}

export function crear(datos) {
  return api("/estaciones", { method: "POST", body: datos });
}

export function actualizar(idEstacion, datos) {
  return api(`/estaciones/${idEstacion}`, { method: "PATCH", body: datos });
}

export function cambiarEstadoEstacion(idEstacion, estado, datos = {}) {
  const body = typeof datos === "string" ? { justificativo_baja: datos } : datos;
  return api(`/estaciones/${idEstacion}`, {
    method: "PATCH",
    body: { estado, ...body },
  });
}

export function moverSector(idEstacion, datos) {
  return api(`/estaciones/${idEstacion}/mover-sector`, { method: "POST", body: datos });
}

export function cercanas(idEstacion) {
  return api(`/estaciones/${idEstacion}/cercanas`);
}

export function incidentesAtendidos(idEstacion) {
  return api(`/estaciones/${idEstacion}/incidentes`);
}

export function registrarAtencion(idEstacion, datos) {
  return api(`/estaciones/${idEstacion}/incidentes`, { method: "POST", body: datos });
}

export function listarLlamadas(idEstacion) {
  return api(`/estaciones/${idEstacion}/llamadas`);
}

export function registrarLlamada(idEstacion, datos) {
  return api(`/estaciones/${idEstacion}/llamadas`, { method: "POST", body: datos });
}

export function registrarUnidadRecurso(datos) {
  return api("/recursos", { method: "POST", body: datos });
}

export function editarUnidadRecurso(tipo, id, datos) {
  return api(`/recursos/${tipo}/${id}`, { method: "PATCH", body: datos });
}

export function consultar(estado = "", incluirBajas = false) {
  const parametros = new URLSearchParams();
  if (estado) parametros.set("estado", estado);
  if (incluirBajas) parametros.set("incluir_bajas", "1");
  const consulta = parametros.toString();
  return api(`/recursos/consultar${consulta ? `?${consulta}` : ""}`);
}

export function cambiarEstado(tipo, id, estado, motivo, opcionesBaja = {}) {
  return api(`/recursos/${tipo}/${id}/estado`, {
    method: "PATCH",
    body: { estado, motivo, ...opcionesBaja },
  });
}

export function reactivar(tipo, id) {
  return api(`/recursos/${tipo}/${id}/reactivar`, { method: "POST" });
}

export function reasignar(tipo, id, datos = {}) {
  return api(`/recursos/${tipo}/${id}/reasignar`, { method: "POST", body: datos });
}

export function reporteBajas(filtros = {}) {
  const parametros = new URLSearchParams();
  Object.entries(filtros).forEach(([clave, valor]) => {
    if (valor) parametros.set(clave, valor);
  });
  const consulta = parametros.toString();
  return api(`/reportes/bajas${consulta ? `?${consulta}` : ""}`);
}

export function reporteBajasCsv(filtros = {}) {
  const parametros = new URLSearchParams({ formato: "csv" });
  Object.entries(filtros).forEach(([clave, valor]) => {
    if (valor) parametros.set(clave, valor);
  });
  return apiBlob(`/reportes/bajas?${parametros.toString()}`);
}
