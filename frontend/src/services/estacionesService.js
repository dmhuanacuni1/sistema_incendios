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

export function asignarBrigadas(idEstacion, idsBrigadas) {
  return api(`/estaciones/${idEstacion}/brigadas`, {
    method: "POST",
    body: { ids_brigadas: idsBrigadas.map(Number) },
  });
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

export function stock(idEstacion) {
  return api(`/estaciones/${idEstacion}/stock`);
}

export function ajustarStock(idEstacion, idCatalogo, delta, motivo = "") {
  return api(`/estaciones/${idEstacion}/stock`, {
    method: "POST",
    body: {
      id_catalogo: Number(idCatalogo),
      delta: Number(delta),
      motivo,
      // Evita duplicar un ajuste si el usuario pulsa dos veces rápido.
      clave_operacion: `stock-${idEstacion}-${idCatalogo}-${delta}-${Date.now()}`,
    },
  });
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

export function catalogoRecursos(tipoRecurso = "") {
  const consulta = tipoRecurso ? `?tipo_recurso=${encodeURIComponent(tipoRecurso)}` : "";
  return api(`/recursos/catalogo${consulta}`);
}

export function inventarioRecursos() {
  return api("/recursos/inventario");
}

export function asignar(tipo, id, datos = {}) {
  return api(`/recursos/${tipo}/${id}/asignaciones`, { method: "POST", body: datos });
}

export function historialAsignaciones(tipo, id) {
  return api(`/recursos/${tipo}/${id}/asignaciones`);
}

export function moverParte(idRecurso, datos) {
  return api(`/recursos/recurso/${idRecurso}/mover-parte`, { method: "POST", body: datos });
}

export function movimientosRecurso(idRecurso) {
  return api(`/recursos/recurso/${idRecurso}/movimientos`);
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

export function reporteAtencionEstaciones(filtros = {}) {
  const parametros = new URLSearchParams();
  Object.entries(filtros).forEach(([clave, valor]) => {
    if (valor) parametros.set(clave, valor);
  });
  const consulta = parametros.toString();
  return api(`/reportes/atencion-estaciones${consulta ? `?${consulta}` : ""}`);
}

export function reporteAtencionArchivo(filtros = {}, formato = "pdf") {
  const parametros = new URLSearchParams({ formato });
  Object.entries(filtros).forEach(([clave, valor]) => {
    if (valor) parametros.set(clave, valor);
  });
  return apiBlob(`/reportes/atencion-estaciones?${parametros.toString()}`);
}
