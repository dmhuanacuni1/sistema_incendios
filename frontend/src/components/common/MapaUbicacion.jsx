import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

/**
 * Mapa ligero para elegir coordenadas exactas o mostrar marcadores.
 * Props: latitud, longitud, onSeleccionar(lat, lng), marcadores, ubicacion,
 * centro, zoom, altura, seleccionable.
 */
export default function MapaUbicacion({
  latitud,
  longitud,
  onSeleccionar,
  marcadores = [],
  ubicacion = null,
  centro = [-17.36, -66.16],
  zoom = 12,
  altura = 280,
  seleccionable = true,
}) {
  const contenedor = useRef(null);
  const mapa = useRef(null);
  const capaMarcadores = useRef(null);
  const seleccionRef = useRef(onSeleccionar);

  useEffect(() => {
    seleccionRef.current = onSeleccionar;
  }, [onSeleccionar]);

  useEffect(() => {
    if (!contenedor.current || mapa.current) return undefined;
    const map = L.map(contenedor.current, {
      center: centro,
      zoom,
      zoomControl: true,
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    capaMarcadores.current = L.layerGroup().addTo(map);
    mapa.current = map;
    const temporizador = setTimeout(() => map.invalidateSize(), 80);
    return () => {
      clearTimeout(temporizador);
      map.remove();
      mapa.current = null;
      capaMarcadores.current = null;
    };
    // El centro inicial se calcula una sola vez; los cambios se ajustan abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapa.current;
    const capa = capaMarcadores.current;
    if (!map || !capa) return;
    capa.clearLayers();

    const puntos = [];
    if (Number.isFinite(Number(latitud)) && Number.isFinite(Number(longitud)) && latitud !== "" && longitud !== "") {
      puntos.push({
        lat: Number(latitud),
        lng: Number(longitud),
        etiqueta: "Ubicación exacta de la estación",
        tipo: "seleccion",
      });
    }
    marcadores.forEach((marcador) => {
      if (!Number.isFinite(Number(marcador.lat)) || !Number.isFinite(Number(marcador.lng))) return;
      puntos.push({
        lat: Number(marcador.lat),
        lng: Number(marcador.lng),
        etiqueta: marcador.etiqueta || "Estación",
        tipo: marcador.tipo || "estacion",
        datos: marcador,
      });
    });
    if (ubicacion && Number.isFinite(Number(ubicacion.lat)) && Number.isFinite(Number(ubicacion.lng))) {
      puntos.push({
        lat: Number(ubicacion.lat),
        lng: Number(ubicacion.lng),
        etiqueta: "Tu ubicación actual",
        tipo: "usuario",
      });
    }

    puntos.forEach((punto) => {
      const color = punto.tipo === "usuario" ? "#2563eb" : punto.tipo === "seleccion" ? "#dc2626" : "#f97316";
      const icono = L.divIcon({
        className: "vg-marcador",
        html: `<span style="display:block;width:16px;height:16px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.45)"></span>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      const detalle = punto.datos
        ? [
            punto.datos.nombre,
            punto.datos.direccion,
            punto.datos.distancia_km != null
              ? `${punto.datos.distancia_km} km · ${punto.datos.unidades_disponibles ?? 0} unidades libres`
              : null,
          ].filter(Boolean).join("<br/>")
        : punto.etiqueta;
      L.marker([punto.lat, punto.lng], { icon: icono })
        .bindPopup(detalle)
        .addTo(capa);
    });

    if (puntos.length) {
      const grupo = puntos.filter((p) => p.tipo !== "usuario");
      const visibles = grupo.length ? grupo : puntos;
      if (visibles.length === 1) {
        map.setView([visibles[0].lat, visibles[0].lng], Math.max(zoom, 13));
      } else {
        map.fitBounds(
          L.latLngBounds(visibles.map((p) => [p.lat, p.lng])).pad(0.25),
          { maxZoom: 14 }
        );
      }
    }
  }, [latitud, longitud, marcadores, ubicacion, zoom]);

  useEffect(() => {
    const map = mapa.current;
    if (!map || !seleccionable) return undefined;
    function alHacerClic(evento) {
      seleccionRef.current?.(
        Number(evento.latlng.lat.toFixed(6)),
        Number(evento.latlng.lng.toFixed(6))
      );
    }
    map.on("click", alHacerClic);
    return () => map.off("click", alHacerClic);
  }, [seleccionable]);

  return (
    <div className="mapa-ubicacion" style={{ height: `${altura}px` }}>
      <div ref={contenedor} className="mapa-ubicacion-lienzo" />
      {seleccionable && (
        <p className="mapa-ubicacion-ayuda">Haz clic en el mapa para fijar la ubicación exacta.</p>
      )}
    </div>
  );
}
