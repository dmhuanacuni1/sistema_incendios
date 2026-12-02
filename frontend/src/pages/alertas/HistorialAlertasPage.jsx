import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "../../components/layout/AppLayout";
import Icono from "../../components/layout/IconosVigia";
import ModalFlujoAlerta from "../../components/alertas/ModalFlujoAlerta";
import { obtenerHistorial } from "../../services/alertasService";
import { useAuth } from "../../hooks/useAuth";
import { useOperacion } from "../../context/OperacionContext";
import { ValidarClasificarModal } from "../incidentes/ValidarClasificarModal";
import { incidentesService, avisosService } from "../../services/incidentesService";

export default function HistorialAlertasPage() {
  const [historial, setHistorial] = useState([]);
  const [cargando, setCargando] = useState(true);
  const navigate = useNavigate();
  
  const { usuario } = useAuth();
  const { setVistaIncidente } = useOperacion();
  const esBombero = usuario?.rol === "BOMBERO";
  
  // Filtros para Admin/Operador
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroPrioridad, setFiltroPrioridad] = useState("");
  
  // Estados para el Modal (solo Admin/Operador)
  const [alertaSeleccionada, setAlertaSeleccionada] = useState(null);
  const [flujo, setFlujo] = useState(null);
  const [zonas, setZonas] = useState([]);
  const [incidentesActivos, setIncidentesActivos] = useState([]);
  const [procesando, setProcesando] = useState(false);

  const cargarDatos = async () => {
    try {
      const resHistorial = await obtenerHistorial();
      setHistorial(resHistorial);
      
      if (!esBombero) {
        const resRef = await incidentesService.referencias();
        setZonas(resRef.data?.zonas || []);
        
        const resIncidentes = await incidentesService.listar();
        setIncidentesActivos((resIncidentes.data || []).filter(i => i.estado !== 'CERRADO'));
      }
    } catch (error) {
      console.error("Error cargando datos", error);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarDatos();
  }, [esBombero]);

  // KPIs separados para Admin y Bombero
  const kpis = useMemo(() => {
    if (esBombero) {
      return {
        activas: historial.filter(h => h.mensaje.includes("DESPACHO")).length,
        historial: historial.length,
      };
    }
    return {
      criticas: historial.filter(h => h.prioridad === "Crítica" && h.estado !== "Atendida").length,
      pendientes: historial.filter(h => h.estado === "Pendiente").length,
      seguimiento: historial.filter(h => h.prioridad === "Alta").length,
      atendidas: historial.filter(h => h.estado === "Atendida").length,
    };
  }, [historial, esBombero]);

  const datosFiltrados = useMemo(() => {
    return historial.filter((item) => {
      if (filtroTipo && !item.tipo.includes(filtroTipo)) return false;
      if (filtroPrioridad && item.prioridad !== filtroPrioridad) return false;
      return true;
    });
  }, [historial, filtroTipo, filtroPrioridad]);

  const getPrioridadColor = (prioridad) => {
    switch (prioridad) {
      case "Crítica": return { bg: "#FEE2E2", text: "#991B1B", dot: "#EF4444" };
      case "Alta": return { bg: "#FEF3C7", text: "#92400E", dot: "#F59E0B" };
      case "Baja": return { bg: "#D1FAE5", text: "#065F46", dot: "#10B981" };
      default: return { bg: "#F3F4F6", text: "#374151", dot: "#9CA3AF" };
    }
  };

  // 1. FUNCIÓN PARA ABRIR EL MODAL O REDIRIGIR
  const handleGestionar = (item) => {
    // Si ya es un incidente formal, vamos a su detalle
    if (item.id_incidente) {
      setVistaIncidente('detalle');
      navigate("/incidentes", { state: { incidenteSeleccionadoId: item.id_incidente } });
      return;
    }

    // Si es un aviso, extraemos su ID del mensaje
    const matchAviso = item.mensaje.match(/Aviso #(\d+)/);
    if (matchAviso && matchAviso[1]) {
      const avisoSimulado = {
        id_aviso: parseInt(matchAviso[1]),
        ubicacion: item.ubicacion,
        estado_aviso: 'PENDIENTE',
        nivel_urgencia: item.prioridad === "Crítica" ? "CRITICO" : "ALTO",
        descripcion: item.mensaje,
      };
      setAlertaSeleccionada(avisoSimulado); // Abre el modal
      return;
    }

    // Si no encuentra nada, va a la vista principal
    navigate("/incidentes");
  };

  // 2. FUNCIONES PARA EL MODAL
  const handleConfirmarAbrir = async (clasificacion) => {
    setProcesando(true);
    try {
      const payload = {
        id_aviso: alertaSeleccionada.id_aviso,
        ubicacion: clasificacion.ubicacion,
        gravedad: clasificacion.gravedad,
        id_zona: clasificacion.id_zona,
      };
      const res = await incidentesService.crear(payload);
      
      await cargarDatos();
      setAlertaSeleccionada(null);
      
      setVistaIncidente('detalle');
      navigate("/incidentes", { state: { incidenteSeleccionadoId: res.data.id_incidente } });
    } catch (error) {
      console.error("Error al crear incidente", error);
      alert("No se pudo crear el incidente.");
    } finally {
      setProcesando(false);
    }
  };

  const handleConfirmarSoloVerificar = async (idAviso) => {
    setProcesando(true);
    try {
      await avisosService.cambiarEstado(idAviso, 'VERIFICADO');
      await cargarDatos();
      setAlertaSeleccionada(null);
    } catch (error) {
      console.error("Error al verificar", error);
    } finally {
      setProcesando(false);
    }
  };

  const handleVincularExistente = async (aviso, inc) => {
    setProcesando(true);
    try {
      await avisosService.enviarDescripcion(aviso.id_aviso, {
        descripcion: `Vinculado al Incidente activo #${inc.id_incidente} (${inc.ubicacion})`,
        append: true,
      });
      await avisosService.cambiarEstado(aviso.id_aviso, 'ATENDIDO');
      await cargarDatos();
      setAlertaSeleccionada(null);
    } catch (error) {
      console.error("Error al vincular", error);
    } finally {
      setProcesando(false);
    }
  };

  return (
    <AppLayout ancha>
      <div className="inc-shell" style={{ padding: "20px", backgroundColor: "#F9FAFB", minHeight: "100vh" }}>
        
        {/* Cabecera */}
        <div style={{ marginBottom: "24px" }}>
          <span style={{ fontSize: "12px", fontWeight: "bold", color: "#E85D04", textTransform: "uppercase" }}>
            {esBombero ? "Centro de Operaciones en Campo" : "Gestión de Alertas"}
          </span>
          <h1 style={{ fontSize: "26px", fontWeight: "bold", color: "#111827", margin: "4px 0" }}>
            {esBombero ? "Mis Asignaciones" : "Panel de Alertas"}
          </h1>
          <p style={{ color: "#6B7280", fontSize: "14px" }}>
            {esBombero 
              ? "Listado de incidentes a los que has sido despachado por la central." 
              : "Monitoreo operativo, clasificación de prioridad y despacho de alertas."}
          </p>
        </div>

        {/* --- VISTA DE KPIS --- */}
        {esBombero ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "16px", marginBottom: "24px", maxWidth: "600px" }}>
            <div style={{ backgroundColor: "white", padding: "20px", borderRadius: "8px", borderLeft: "4px solid #F59E0B", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }}>
              <span style={{ fontSize: "12px", fontWeight: "bold", color: "#F59E0B" }}>DESPACHOS RECIBIDOS</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", marginTop: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: "bold", color: "#111827" }}>{kpis.activas}</span>
                <span style={{ color: "#92400E", fontSize: "14px", fontWeight: "500" }}>Incidentes</span>
              </div>
            </div>
            <div style={{ backgroundColor: "white", padding: "20px", borderRadius: "8px", borderLeft: "4px solid #10B981", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }}>
              <span style={{ fontSize: "12px", fontWeight: "bold", color: "#10B981" }}>HISTORIAL TOTAL</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", marginTop: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: "bold", color: "#111827" }}>{kpis.historial}</span>
                <span style={{ color: "#065F46", fontSize: "14px", fontWeight: "500" }}>Notificaciones</span>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "16px", marginBottom: "24px" }}>
            <div style={{ backgroundColor: "white", padding: "20px", borderRadius: "8px", borderLeft: "4px solid #EF4444", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }}>
              <span style={{ fontSize: "12px", fontWeight: "bold", color: "#EF4444" }}>ALERTAS CRÍTICAS</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", marginTop: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: "bold", color: "#111827" }}>{kpis.criticas}</span>
                <span style={{ color: "#991B1B", fontSize: "14px", fontWeight: "500" }}>Atención inmediata</span>
              </div>
            </div>
            <div style={{ backgroundColor: "white", padding: "20px", borderRadius: "8px", borderLeft: "4px solid #F59E0B", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }}>
              <span style={{ fontSize: "12px", fontWeight: "bold", color: "#F59E0B" }}>ALERTAS PENDIENTES</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", marginTop: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: "bold", color: "#111827" }}>{kpis.pendientes}</span>
                <span style={{ color: "#92400E", fontSize: "14px", fontWeight: "500" }}>Por asignar</span>
              </div>
            </div>
            <div style={{ backgroundColor: "white", padding: "20px", borderRadius: "8px", borderLeft: "4px solid #3B82F6", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }}>
              <span style={{ fontSize: "12px", fontWeight: "bold", color: "#3B82F6" }}>EN SEGUIMIENTO</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", marginTop: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: "bold", color: "#111827" }}>{kpis.seguimiento}</span>
                <span style={{ color: "#1E40AF", fontSize: "14px", fontWeight: "500" }}>Unidades en sitio</span>
              </div>
            </div>
            <div style={{ backgroundColor: "white", padding: "20px", borderRadius: "8px", borderLeft: "4px solid #10B981", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }}>
              <span style={{ fontSize: "12px", fontWeight: "bold", color: "#10B981" }}>ATENDIDAS</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", marginTop: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: "bold", color: "#111827" }}>{kpis.atendidas}</span>
                <span style={{ color: "#065F46", fontSize: "14px", fontWeight: "500" }}>Últimos 7 días</span>
              </div>
            </div>
          </div>
        )}

        {/* Tabla */}
        <div style={{ backgroundColor: "white", borderRadius: "8px", boxShadow: "0 1px 3px rgba(0,0,0,0.1)", overflow: "hidden" }}>
          
          {!esBombero && (
            <div style={{ padding: "16px 20px", borderBottom: "1px solid #E5E7EB", display: "flex", gap: "12px", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#4B5563", fontWeight: "500" }}>
                <Icono nombre="buscar" tamano={18} /> Filtros
              </div>
              <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} style={{ padding: "8px", borderRadius: "6px", border: "1px solid #D1D5DB" }}>
                <option value="">Todos los tipos</option>
                <option value="ROJA">Alerta Roja</option>
                <option value="AMARILLA">Alerta Amarilla</option>
                <option value="VERDE">Alerta Verde</option>
              </select>
              <select value={filtroPrioridad} onChange={(e) => setFiltroPrioridad(e.target.value)} style={{ padding: "8px", borderRadius: "6px", border: "1px solid #D1D5DB" }}>
                <option value="">Todas las prioridades</option>
                <option value="Crítica">Crítica</option>
                <option value="Alta">Alta</option>
                <option value="Baja">Baja</option>
              </select>
            </div>
          )}

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead style={{ backgroundColor: "#F9FAFB", borderBottom: "1px solid #E5E7EB" }}>
                <tr>
                  <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600" }}>CÓDIGO</th>
                  <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600" }}>INCIDENTE</th>
                  {!esBombero && <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600" }}>TIPO</th>}
                  <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600" }}>DESCRIPCIÓN / ORDEN</th>
                  <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600" }}>UBICACIÓN</th>
                  <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600" }}>PRIORIDAD</th>
                  <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600" }}>FECHA</th>
                  {!esBombero && <th style={{ padding: "12px 20px", fontSize: "12px", color: "#6B7280", fontWeight: "600", textAlign: "right" }}>ACCIONES</th>}
                </tr>
              </thead>
              <tbody>
                {cargando ? (
                  <tr><td colSpan={esBombero ? 6 : 8} style={{ padding: "30px", textAlign: "center", color: "#6B7280" }}>Cargando datos...</td></tr>
                ) : datosFiltrados.length === 0 ? (
                  <tr><td colSpan={esBombero ? 6 : 8} style={{ padding: "30px", textAlign: "center", color: "#6B7280" }}>No hay registros disponibles.</td></tr>
                ) : (
                  datosFiltrados.map((item) => {
                    const colores = getPrioridadColor(item.prioridad);
                    return (
                      <tr key={item.id_alerta} style={{ borderBottom: "1px solid #E5E7EB" }}>
                        <td style={{ padding: "16px 20px", fontSize: "14px", fontWeight: "500", color: "#111827" }}>{item.codigo}</td>
                        <td style={{ padding: "16px 20px", fontSize: "14px", color: "#374151" }}>
                          {item.id_incidente ? `#${item.id_incidente}` : "-"}
                        </td>

                        {!esBombero && <td style={{ padding: "16px 20px", fontSize: "14px", color: "#374151" }}>{item.tipo}</td>}
                        
                        <td style={{ padding: "16px 20px", fontSize: "14px", color: "#4B5563", maxWidth: "300px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {item.mensaje}
                        </td>
                        <td style={{ padding: "16px 20px", fontSize: "14px", color: "#4B5563" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <Icono nombre="ubicacion" tamano={16} />
                            {item.ubicacion}
                          </div>
                        </td>
                        <td style={{ padding: "16px 20px" }}>
                          <span style={{ 
                            display: "inline-flex", alignItems: "center", gap: "6px",
                            backgroundColor: colores.bg, color: colores.text,
                            padding: "4px 10px", borderRadius: "16px", fontSize: "12px", fontWeight: "600"
                          }}>
                            <span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: colores.dot }}></span>
                            {item.prioridad}
                          </span>
                        </td>
                        <td style={{ padding: "16px 20px", fontSize: "13px", color: "#6B7280" }}>
                          {new Date(item.fecha_hora).toLocaleString()}
                        </td>
                        
                        {!esBombero && (
                          <td style={{ padding: "16px 20px", textAlign: "right", whiteSpace: "nowrap" }}>
                            <button
                              onClick={() => setFlujo(item)}
                              style={{
                                padding: "6px 12px", borderRadius: "6px", backgroundColor: "#E5E7EB",
                                color: "#111827", border: "none", fontSize: "12px",
                                fontWeight: "600", cursor: "pointer", marginRight: "6px"
                              }}
                            >
                              Vincular
                            </button>
                            <button 
                              onClick={() => handleGestionar(item)}
                              style={{ 
                                padding: "6px 12px", borderRadius: "6px", backgroundColor: "#111827", 
                                color: "white", border: "none", fontSize: "12px", 
                                fontWeight: "600", cursor: "pointer"
                              }}
                            >
                              Gestionar flujo
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal de gestión (solo Admin/Operador) */}
      {alertaSeleccionada && !esBombero && (
        <ValidarClasificarModal
          objetivo={{ tipo: 'aviso', aviso: alertaSeleccionada }}
          zonas={zonas}
          incidentesActivos={incidentesActivos}
          focosSatelitales={[]}
          loading={procesando}
          onClose={() => setAlertaSeleccionada(null)}
          onConfirmarAbrir={handleConfirmarAbrir}
          onConfirmarSoloVerificar={handleConfirmarSoloVerificar}
          onVincularExistente={handleVincularExistente}
        />
      )}

      {flujo && (
        <ModalFlujoAlerta
          alerta={flujo}
          onCerrar={() => setFlujo(null)}
          onGuardado={cargarDatos}
        />
      )}
    </AppLayout>
  );
}