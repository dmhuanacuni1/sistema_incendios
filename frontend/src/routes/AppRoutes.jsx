import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import MarcoAcceso from "../components/layout/MarcoAcceso";
import CuentaPage from "../pages/usuarios/CuentaPage";
import LoginPage from "../pages/usuarios/LoginPage";
import RecuperarPage from "../pages/usuarios/RecuperarPage";
import RegistroPage from "../pages/usuarios/RegistroPage";
import RestablecerPage from "../pages/usuarios/RestablecerPage";
import UsuariosPage from "../pages/usuarios/UsuariosPage";
import DashboardPage from "../pages/dashboard/DashboardPage";
import OtraIteracionPage from "../pages/OtraIteracionPage";

function PantallaCarga() {
  return <p className="cuenta estado-pantalla">Comprobando sesión…</p>;
}

const ROLES_OPERATIVOS = ["ADMINISTRADOR", "OPERADOR", "BOMBERO"];

function Inicio() {
  const { usuario, cargando } = useAuth();
  if (cargando) return <PantallaCarga />;
  return <Navigate to={usuario ? "/dashboard" : "/incidentes"} replace />;
}

function RutaPrivada({ children, soloAdmin = false, roles = null }) {
  const { usuario, cargando } = useAuth();
  if (cargando) return <PantallaCarga />;
  if (!usuario) return <Navigate to="/login" replace />;
  if (soloAdmin && usuario.rol !== "ADMINISTRADOR") return <Navigate to="/dashboard" replace />;
  if (roles && !roles.includes(usuario.rol)) return <Navigate to="/dashboard" replace />;
  return children;
}

function RutaPublica({ children }) {
  const { usuario, cargando } = useAuth();
  if (cargando) return <PantallaCarga />;
  if (usuario) return <Navigate to="/dashboard" replace />;
  return children;
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/incidentes" replace />} />
      <Route element={<RutaPublica><MarcoAcceso /></RutaPublica>}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/registro" element={<RegistroPage />} />
        <Route path="/recuperar" element={<RecuperarPage />} />
      </Route>
      <Route element={<MarcoAcceso />}>
        <Route path="/restablecer/:token" element={<RestablecerPage />} />
      </Route>
      <Route path="/cuenta" element={<RutaPrivada><CuentaPage /></RutaPrivada>} />

      {/* Panel principal por rol: primero el incidente y la respuesta en campo. */}
      <Route path="/dashboard" element={<RutaPrivada><DashboardPage /></RutaPrivada>} />

      <Route path="/recursos" element={<RutaPrivada roles={ROLES_OPERATIVOS}><OtraIteracionPage titulo="Recursos y Estaciones" /></RutaPrivada>} />
      <Route path="/recursos/estaciones/nueva" element={<RutaPrivada soloAdmin><OtraIteracionPage titulo="Nueva estación" /></RutaPrivada>} />
      <Route path="/recursos/unidades/nueva" element={<RutaPrivada soloAdmin><OtraIteracionPage titulo="Nueva unidad o recurso" /></RutaPrivada>} />
      <Route path="/recursos/consultar" element={<RutaPrivada roles={ROLES_OPERATIVOS}><OtraIteracionPage titulo="Consulta de recursos" /></RutaPrivada>} />
      <Route path="/recursos/inventario" element={<RutaPrivada roles={ROLES_OPERATIVOS}><OtraIteracionPage titulo="Inventario por recurso" /></RutaPrivada>} />
      <Route path="/reportes/bajas" element={<RutaPrivada roles={["ADMINISTRADOR", "OPERADOR"]}><OtraIteracionPage titulo="Reporte de bajas" /></RutaPrivada>} />
      <Route path="/reportes/atencion-estaciones" element={<RutaPrivada roles={["ADMINISTRADOR", "OPERADOR"]}><OtraIteracionPage titulo="Atención por estación" /></RutaPrivada>} />
      <Route path="/brigadas" element={<RutaPrivada roles={ROLES_OPERATIVOS}><OtraIteracionPage titulo="Brigadas" /></RutaPrivada>} />
      <Route path="/brigadas/nueva" element={<RutaPrivada soloAdmin><OtraIteracionPage titulo="Nueva brigada" /></RutaPrivada>} />
      <Route path="/brigadas/:idBrigada/editar" element={<RutaPrivada soloAdmin><OtraIteracionPage titulo="Editar brigada" /></RutaPrivada>} />
      <Route path="/brigadas/consultar" element={<RutaPrivada roles={ROLES_OPERATIVOS}><OtraIteracionPage titulo="Consulta de brigadas" /></RutaPrivada>} />
      <Route path="/brigadas/incendios" element={<RutaPrivada roles={ROLES_OPERATIVOS}><OtraIteracionPage titulo="Incendios asignados" /></RutaPrivada>} />
      <Route path="/zonas-riesgo" element={<RutaPrivada roles={[...ROLES_OPERATIVOS, "CIUDADANO"]}><OtraIteracionPage titulo="Zonas de riesgo" /></RutaPrivada>} />
      <Route path="/alertas" element={<RutaPrivada roles={["ADMINISTRADOR", "OPERADOR", "BOMBERO"]}><OtraIteracionPage titulo="Alertas y notificaciones" /></RutaPrivada>} />
      <Route path="/mis-alertas" element={<RutaPrivada roles={["CIUDADANO"]}><OtraIteracionPage titulo="Mis notificaciones" /></RutaPrivada>} />
      <Route path="/usuarios" element={<RutaPrivada soloAdmin><UsuariosPage /></RutaPrivada>} />
      <Route path="/incidentes" element={<OtraIteracionPage titulo="Incidentes" />} />
      <Route path="/emergencia" element={<OtraIteracionPage titulo="Emergencia" />} />
      <Route path="/estadisticas" element={<RutaPrivada soloAdmin><OtraIteracionPage titulo="Estadísticas e informes" /></RutaPrivada>} />

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
