"""Servicio de consulta meteorológica puntual en vivo vía Open-Meteo (sin API Key)."""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from flask import current_app, has_app_context

from app.utils.geo_utils import validate_coordinates

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
CACHE_TTL_SECONDS = 600  # 10 minutos

_CARDINALES = ("N", "NE", "E", "SE", "S", "SO", "O", "NO")
_METEO_CACHE: dict[tuple[float, float], tuple[float, dict[str, Any]]] = {}


def limpiar_cache_meteo() -> None:
    """Limpia la caché en memoria de Open-Meteo (útil para pruebas)."""
    _METEO_CACHE.clear()


def _grados_a_cardinal(grados: float | int | None) -> str | None:
    if grados is None:
        return None
    deg = float(grados) % 360.0
    idx = int(round(deg / 45.0)) % 8
    return _CARDINALES[idx]


class MeteoService:
    """Obtiene variables meteorológicas actuales y evalúa la regla 30-30-30 en un punto."""

    def _descargar_json(self, url: str, timeout_sec: float = 3.5) -> dict[str, Any]:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "SIIF-VigiaTerritorial-Bolivia/1.0",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:  # noqa: S310
            raw = resp.read().decode("utf-8", errors="replace")
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}

    def consultar_punto(
        self,
        lat: Any,
        lng: Any,
        allow_in_testing: bool = False,
    ) -> dict[str, Any]:
        lat_f, lng_f = validate_coordinates(lat, lng)

        if not allow_in_testing and has_app_context() and current_app.config.get("TESTING"):
            return {
                "disponible": False,
                "fuente": "Open-Meteo",
                "motivo": "modo_pruebas",
                "coordenadas": {"lat": round(lat_f, 4), "lng": round(lng_f, 4)},
            }

        cache_key = (round(lat_f, 2), round(lng_f, 2))
        now = time.monotonic()
        cached = _METEO_CACHE.get(cache_key)
        if cached is not None and (now - cached[0]) < CACHE_TTL_SECONDS:
            res_copy = dict(cached[1])
            res_copy["en_cache"] = True
            return res_copy

        params = urllib.parse.urlencode(
            {
                "latitude": f"{lat_f:.4f}",
                "longitude": f"{lng_f:.4f}",
                "current": (
                    "temperature_2m,relative_humidity_2m,precipitation,"
                    "wind_speed_10m,wind_direction_10m,wind_gusts_10m"
                ),
                "wind_speed_unit": "kmh",
                "timezone": "auto",
            }
        )
        url = f"{OPEN_METEO_URL}?{params}"

        try:
            payload = self._descargar_json(url)
            current = payload.get("current") or {}
            if not isinstance(current, dict) or "temperature_2m" not in current:
                return {
                    "disponible": False,
                    "fuente": "Open-Meteo",
                    "motivo": "sin_datos",
                    "coordenadas": {"lat": round(lat_f, 4), "lng": round(lng_f, 4)},
                }

            temp = round(float(current.get("temperature_2m", 0.0)), 1)
            humedad = round(float(current.get("relative_humidity_2m", 0.0)), 1)
            precip = round(float(current.get("precipitation", 0.0) or 0.0), 1)
            viento = round(float(current.get("wind_speed_10m", 0.0) or 0.0), 1)
            rafagas_raw = current.get("wind_gusts_10m")
            rafagas = round(float(rafagas_raw), 1) if rafagas_raw is not None else None
            dir_raw = current.get("wind_direction_10m")
            dir_grados = int(round(float(dir_raw))) % 360 if dir_raw is not None else None

            dir_cardinal = _grados_a_cardinal(dir_grados)
            propaga_cardinal = (
                _grados_a_cardinal((dir_grados + 180) % 360)
                if dir_grados is not None
                else None
            )

            factores: list[str] = []
            if temp > 30.0:
                factores.append("Temperatura > 30 °C")
            if humedad < 30.0:
                factores.append("Humedad < 30%")
            viento_ref = max(viento, rafagas or 0.0)
            if viento_ref > 30.0:
                factores.append("Viento/ráfagas > 30 km/h")

            mapa_riesgo = {0: "BAJO", 1: "MEDIO", 2: "ALTO", 3: "EXTREMO"}
            nivel_riesgo = mapa_riesgo.get(len(factores), "EXTREMO")

            resultado = {
                "disponible": True,
                "en_cache": False,
                "fuente": "Open-Meteo",
                "coordenadas": {"lat": round(lat_f, 4), "lng": round(lng_f, 4)},
                "temperatura_c": temp,
                "humedad_pct": humedad,
                "precipitacion_mm": precip,
                "viento_kmh": viento,
                "rafagas_kmh": rafagas,
                "direccion_viento_grados": dir_grados,
                "direccion_viento_cardinal": dir_cardinal,
                "propaga_hacia": propaga_cardinal,
                "puntos_30_30_30": len(factores),
                "factores_30_30_30": factores,
                "nivel_riesgo_meteo": nivel_riesgo,
                "hora_lectura": current.get("time"),
            }
            _METEO_CACHE[cache_key] = (now, resultado)
            return resultado
        except (urllib.error.URLError, TimeoutError, ValueError, OSError):
            return {
                "disponible": False,
                "fuente": "Open-Meteo",
                "motivo": "error_red",
                "coordenadas": {"lat": round(lat_f, 4), "lng": round(lng_f, 4)},
            }
