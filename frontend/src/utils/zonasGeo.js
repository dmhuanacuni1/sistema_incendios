/**
 * Utilidades geoespaciales para vincular una coordenada con una zona de riesgo.
 * Acepta polígonos (3 o más puntos) y zonas registradas como un solo punto.
 */

const RADIANES = Math.PI / 180;

function numero(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const resultado = Number(valor);
  return Number.isFinite(resultado) ? resultado : null;
}

function puntosDe(zona) {
  const origen = Array.isArray(zona?.coordenadas) ? zona.coordenadas : [];
  const puntos = [];
  origen.forEach((entrada) => {
    let latitud = null;
    let longitud = null;
    if (Array.isArray(entrada)) {
      // GeoJSON guarda [longitud, latitud].
      longitud = numero(entrada[0]);
      latitud = numero(entrada[1]);
    } else if (entrada && typeof entrada === "object") {
      latitud = numero(entrada.lat ?? entrada.latitud ?? entrada.latitude);
      longitud = numero(entrada.lng ?? entrada.longitud ?? entrada.longitude);
    }
    if (
      latitud !== null &&
      longitud !== null &&
      latitud >= -90 &&
      latitud <= 90 &&
      longitud >= -180 &&
      longitud <= 180
    ) {
      puntos.push({ lat: latitud, lng: longitud });
    }
  });
  return puntos;
}

export function distanciaKm(origen, destino) {
  if (!origen || !destino) return null;
  const dLat = (destino.lat - origen.lat) * RADIANES;
  const dLng = (destino.lng - origen.lng) * RADIANES;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(origen.lat * RADIANES) *
      Math.cos(destino.lat * RADIANES) *
      Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function puntoEnPoligono(lat, lng, puntos) {
  let dentro = false;
  for (let i = 0, j = puntos.length - 1; i < puntos.length; j = i++) {
    const latI = puntos[i].lat;
    const lngI = puntos[i].lng;
    const latJ = puntos[j].lat;
    const lngJ = puntos[j].lng;
    // Ray casting: se compara la latitud del punto con la arista y se proyecta
    // la longitud para saber si el rayo la cruza.
    const cruza = latI > lat !== latJ > lat;
    if (cruza && lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI) {
      dentro = !dentro;
    }
  }
  return dentro;
}

/**
 * Devuelve { zona, precision, distanciaKm } para la zona que contiene el punto,
 * o la zona de riesgo más cercana cuando solo hay coordenadas de referencia.
 */
export function zonaPorCoordenadas(latitud, longitud, zonas = []) {
  const lat = numero(latitud);
  const lng = numero(longitud);
  if (lat === null || lng === null) return null;

  const validas = (Array.isArray(zonas) ? zonas : [])
    .map((zona) => ({ zona, puntos: puntosDe(zona) }))
    .filter((entrada) => entrada.puntos.length > 0);
  if (!validas.length) return null;

  const activas = validas.filter(
    (entrada) =>
      String(entrada.zona.estado || "Activa").trim().toLowerCase() === "activa"
  );
  const candidatas = activas.length ? activas : validas;

  for (const entrada of candidatas) {
    if (
      entrada.puntos.length >= 3 &&
      puntoEnPoligono(lat, lng, entrada.puntos)
    ) {
      return { zona: entrada.zona, precision: "poligono", distanciaKm: 0 };
    }
  }

  let mejor = null;
  candidatas.forEach((entrada) => {
    entrada.puntos.forEach((punto) => {
      const distancia = distanciaKm({ lat, lng }, punto);
      if (mejor === null || distancia < mejor.distanciaKm) {
        mejor = { zona: entrada.zona, precision: "mas_cercana", distanciaKm: distancia };
      }
    });
  });
  return mejor;
}

export function etiquetaZona(resultado) {
  if (!resultado) return "";
  return (
    resultado.zona?.nombre ||
    resultado.zona?.ubicacion ||
    ""
  ).trim();
}
