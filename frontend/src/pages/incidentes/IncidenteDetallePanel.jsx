import { useEffect, useMemo, useRef, useState } from 'react';
import {
  claseEstadoBrigada,
  estadoAsignacion,
  etiquetaEstadoBrigada,
} from '../../components/brigadas/estadosBrigada';
import { StatusBadge } from '../../components/common/StatusBadge';
import Icono from '../../components/layout/IconosVigia';
import {
  estadoRecurso,
  estadoUnidad,
  iconoRecurso,
} from '../../components/recursos/estadosRecursos';
import { haversineKm } from '../../utils/tacticalMapHelpers';
import { CerrarIncidenteModal } from './CerrarIncidenteModal';

const TRANSICIONES_INCIDENTE = {
  ACTIVO: ['CONTROLADO', 'EXTINGUIDO', 'CERRADO'],
  CONTROLADO: ['EXTINGUIDO', 'CERRADO', 'ACTIVO'],
  EXTINGUIDO: ['CERRADO'],
  CERRADO: [],
};

const ETAPAS_CICLO = ['ACTIVO', 'CONTROLADO', 'EXTINGUIDO', 'CERRADO'];

const ETIQUETA_TRANSICION = {
  CONTROLADO: 'Marcar Controlado',
  EXTINGUIDO: 'Marcar Extinguido',
  CERRADO: 'Cerrar Incidente',
  ACTIVO: 'Reactivar por rebrote',
};

const TRANSICIONES_BRIGADA = {
  ASIGNADA: ['EN_CAMINO', 'EN_SITIO', 'LIBERADA'],
  EN_CAMINO: ['EN_SITIO', 'LIBERADA'],
  EN_SITIO: ['LIBERADA'],
  LIBERADA: [],
};

const ETIQUETAS_TRANSICION_BRIGADA = {
  EN_CAMINO: 'Salir en camino',
  EN_SITIO: 'Llegó al sitio',
  LIBERADA: 'Liberar brigada',
};

const PASOS_BRIGADA = ['ASIGNADA', 'EN_CAMINO', 'EN_SITIO'];

const GRAVEDADES = ['BAJA', 'MEDIA', 'ALTA', 'CATASTROFICA'];
const NIVELES_DANO = ['LEVE', 'MODERADO', 'SEVERO', 'TOTAL'];

const ACCIONES_CAMPO_RAPIDAS = [
  'Ataque directo con agua',
  'Línea de defensa / cortafuego',
  'Enfriamiento de perímetro',
  'Liquidación de puntos calientes',
  'Protección de viviendas cercanas',
];

function idPersonaDe(usuario) {
  return usuario?.persona?.id_persona ?? usuario?.id_persona ?? null;
}

function comprimirImagenArchivo(file, maxDim = 900, quality = 0.74) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('No se pudo procesar la fotografía'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado'));
    reader.readAsDataURL(file);
  });
}

export function IncidenteDetallePanel({
  incidente,
  incidentes = [],
  referencias,
  estaciones = [],
  rolActivo = 'OPERADOR',
  usuarioAutenticado = null,
  brigadas,
  informes,
  evaluacion,
  loading,
  onSeleccionarIncidente,
  onVerEnMapa,
  onVolverAIncidentes,
  onConfirmarRecepcionBrigada,
  onIrABrigadas,
  onIrAZonas,
  onAbrirExpediente,
  onAbrirEstacion,
  onAsignarEstacion,
  onActualizarIncidente,
  onCambiarEstadoIncidente,
  onCerrarIncidente,
  onAsignarBrigada,
  onCambiarEstadoBrigada,
  onAsignarEstacion,
  onRechazarIncidente,
  onDespacharLote,
  onRetornarUnidad,
  onLiberarRecurso,
  onCrearInforme,
  onActualizarInforme,
  onGuardarEvaluacion,
}) {
  const [tabActiva, setTabActiva] = useState(
    rolActivo === 'BOMBERO'
      ? 'informes'
      : rolActivo === 'CIUDADANO'
      ? 'resumen'
      : 'despacho'
  );
  const [gravedadEdit, setGravedadEdit] = useState('MEDIA');
  const [zonaEdit, setZonaEdit] = useState('');

  const [estacionFiltroDespacho, setEstacionFiltroDespacho] = useState('');
    const [idEstacionAsignar, setIdEstacionAsignar] = useState('');
  const [brigadasSelIds, setBrigadasSelIds] = useState([]);
  const [unidadesSelIds, setUnidadesSelIds] = useState([]);
  const [recursosSelIds, setRecursosSelIds] = useState([]);
  const [idBombero, setIdBombero] = useState('');
  const [acciones, setAcciones] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [evidencia, setEvidencia] = useState('');
  const [evidenciaError, setEvidenciaError] = useState('');
  const [incluirDanosEnInforme, setIncluirDanosEnInforme] = useState(false);
  const [editandoInformeFinal, setEditandoInformeFinal] = useState(false);

  const [tipoDano, setTipoDano] = useState('');
  const [nivelDano, setNivelDano] = useState('MODERADO');
  const [costoEstimado, setCostoEstimado] = useState('0');
  const [descDano, setDescDano] = useState('');

  const [tipoDanoInf, setTipoDanoInf] = useState('');
  const [nivelDanoInf, setNivelDanoInf] = useState('MODERADO');
  const [costoEstimadoInf, setCostoEstimadoInf] = useState('0');
  const [descDanoInf, setDescDanoInf] = useState('');

  const [modalCierreAbierto, setModalCierreAbierto] = useState(false);
  const [evidenciaAmpliada, setEvidenciaAmpliada] = useState(null);

  const informesPanelRef = useRef(null);
  const accionesInputRef = useRef(null);
  const fotoFileRef = useRef(null);

  useEffect(() => {
    if (incidente) {
      setGravedadEdit(incidente.gravedad || 'MEDIA');
      setZonaEdit(incidente.id_zona ? String(incidente.id_zona) : '');
    }
  }, [incidente]);

  useEffect(() => {
    setEstacionFiltroDespacho('');
    setBrigadasSelIds([]);
    setUnidadesSelIds([]);
    setRecursosSelIds([]);
    setTipoDanoInf('');
    setNivelDanoInf('MODERADO');
    setCostoEstimadoInf('0');
    setDescDanoInf('');
    setEditandoInformeFinal(false);
    if (!incidente) return;
    if (incidente.estado === 'CERRADO' || rolActivo === 'CIUDADANO') {
      setTabActiva('resumen');
    } else if (rolActivo === 'BOMBERO') {
      setTabActiva('informes');
    } else {
      setTabActiva('despacho');
    }
  }, [incidente?.id_incidente]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setBrigadasSelIds([]);
    setUnidadesSelIds([]);
    setRecursosSelIds([]);
  }, [estacionFiltroDespacho]);

  useEffect(() => {
    if (brigadasSelIds.length === 0) {
      setUnidadesSelIds([]);
      setRecursosSelIds([]);
    }
  }, [brigadasSelIds.length]);

  useEffect(() => {
    const authId = idPersonaDe(usuarioAutenticado);
    if (!authId) return;
    if (rolActivo === 'BOMBERO' || usuarioAutenticado?.rol === 'BOMBERO') {
      setIdBombero(String(authId));
    } else {
      setIdBombero((prev) => prev || String(authId));
    }
  }, [usuarioAutenticado, rolActivo, incidente?.id_incidente]);

  useEffect(() => {
    if (evaluacion) {
      setTipoDano(evaluacion.tipo_dano || '');
      setNivelDano(evaluacion.nivel_dano || 'MODERADO');
      setCostoEstimado(String(evaluacion.costo_estimado ?? 0));
      setDescDano(evaluacion.descripcion || '');
    } else {
      setTipoDano('');
      setNivelDano('MODERADO');
      setCostoEstimado('0');
      setDescDano('');
    }
  }, [evaluacion, incidente?.id_incidente]);

  useEffect(() => {
    if (!incidente) return;
    const listaEst = Array.isArray(estaciones) ? estaciones : [];
    const rolR = usuarioAutenticado?.rol || rolActivo;
    const esAdm = rolR === 'ADMINISTRADOR' || rolActivo === 'ADMIN';
    const esOp = rolR === 'OPERADOR' || rolActivo === 'OPERADOR';
    const authId = idPersonaDe(usuarioAutenticado);
    const idsAsignadas = listaEst
      .filter((est) =>
        (est.incidentes_asignados || []).some(
          (id) => Number(id) === Number(incidente.id_incidente)
        )
      )
      .map((est) => Number(est.id_estacion))
      .filter((id) => Number.isFinite(id));

    if (esOp && !esAdm && authId) {
      const propia = listaEst.find(
        (est) => est.id_operador != null && Number(est.id_operador) === Number(authId)
      );
      if (propia && idsAsignadas.includes(Number(propia.id_estacion))) {
        setEstacionFiltroDespacho((prev) => prev || String(propia.id_estacion));
      }
    } else if (esAdm && idsAsignadas.length === 1) {
      setEstacionFiltroDespacho((prev) => prev || String(idsAsignadas[0]));
    }
  }, [incidente?.id_incidente, estaciones, usuarioAutenticado, rolActivo]);

  if (!incidente) {
    const sugeridos = [...incidentes]
      .sort((a, b) => {
        const actA = a.estado !== 'CERRADO' ? 1 : 0;
        const actB = b.estado !== 'CERRADO' ? 1 : 0;
        if (actA !== actB) return actB - actA;
        return b.id_incidente - a.id_incidente;
      })
      .slice(0, 6);

    return (
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Inspección de Incidente y Despacho</h2>
            <p className="subtitle">
              Selecciona un caso activo o reciente para gestionar su ciclo de vida, despacho e informes.
            </p>
          </div>
          {onVolverAIncidentes && (
            <button
              type="button"
              className="btn-secondary"
              onClick={onVolverAIncidentes}
            >
              Ir a Gestión de Incidentes
            </button>
          )}
        </div>

        {sugeridos.length === 0 ? (
          <p className="empty-text">
            Aún no hay incidentes registrados. Crea uno directo o convierte un aviso en la consola de Triage.
          </p>
        ) : (
          <div className="inc-quick-pick-grid">
            {sugeridos.map((inc) => (
              <article key={inc.id_incidente} className="inc-quick-pick-card">
                <div className="inc-quick-pick-head">
                  <strong>
                    #{inc.id_incidente} — {inc.ubicacion_legible || inc.ubicacion}
                  </strong>
                </div>
                <div className="item-meta">
                  <StatusBadge value={inc.gravedad} />
                  <StatusBadge value={inc.estado} />
                </div>
                {onSeleccionarIncidente && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onSeleccionarIncidente(inc.id_incidente)}
                  >
                    Abrir →
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    );
  }

  const esCiudadano = rolActivo === 'CIUDADANO';
  const esOperadorOAdmin = rolActivo === 'OPERADOR' || rolActivo === 'ADMIN';
  const esBombero = rolActivo === 'BOMBERO';
  const puedeEditarOperacion = esOperadorOAdmin || esBombero;

  const rolReal = usuarioAutenticado?.rol || rolActivo;
  const esAdminReal = rolReal === 'ADMINISTRADOR' || rolActivo === 'ADMIN';
  const esOperadorReal = rolReal === 'OPERADOR' || rolActivo === 'OPERADOR';
  const idPersonaAuth = idPersonaDe(usuarioAutenticado);
  const listaEstaciones = Array.isArray(estaciones) ? estaciones : [];

  const miEstacion = esOperadorReal && !esAdminReal && idPersonaAuth
    ? listaEstaciones.find(
        (est) => est.id_operador != null && Number(est.id_operador) === Number(idPersonaAuth)
      ) || null
    : null;

  const idsEstacionesAsignadas = listaEstaciones
    .filter((est) =>
      (est.incidentes_asignados || []).some(
        (id) => Number(id) === Number(incidente.id_incidente)
      )
    )
    .map((est) => Number(est.id_estacion))
    .filter((id) => Number.isFinite(id));
  const estacionAsignadaAIncidente = Boolean(miEstacion)
    ? idsEstacionesAsignadas.includes(Number(miEstacion.id_estacion))
    : false;

  // El operador despacha solo desde su estación; el administrador puede usar
  // cualquier estación asignada, pero nunca sin una estación asignada.
  const idsEstacionesPermitidas = esOperadorReal && !esAdminReal
    ? estacionAsignadaAIncidente ? [Number(miEstacion.id_estacion)] : []
    : idsEstacionesAsignadas;
  const puedeDespacharBrigadas =
    (esAdminReal || esOperadorReal) && idsEstacionesPermitidas.length > 0;
  const puedeDespacharRecursos = puedeDespacharBrigadas;
  const puedeGestionarDespliegue = esAdminReal || !esOperadorReal || puedeDespacharRecursos;

  const personas = referencias?.personas || [];
  const zonas = referencias?.zonas || [];
  const estacionesGeo = referencias?.estaciones_geo || [];
  const filtrarBrigadasPorEstacion = esAdminReal || esOperadorReal;
  const catalogoBrigadas = (referencias?.brigadas || []).filter((b) =>
    !filtrarBrigadasPorEstacion ||
    idsEstacionesPermitidas.some((id) => Number(id) === Number(b.id_estacion))
  );

  const coordsZonaIncidente = incidente.id_zona
    ? zonas.find((z) => z.id_zona === incidente.id_zona)?.coordenadas || null
    : null;
  const coordsIncidente = incidente.coordenadas || coordsZonaIncidente;

  const nombrePersona = (id) => {
    const found = personas.find((p) => p.id_persona === id);
    return found ? `${found.nombre_completo} (#${id})` : id ? `#${id}` : 'N/A';
  };
  const nombreZona = (id) => {
    const found = zonas.find((z) => z.id_zona === id);
    return found ? `${found.nombre} (${found.nivel_riesgo})` : id ? `#${id}` : 'N/A';
  };
  const infoBrigada = (id) => catalogoBrigadas.find((b) => b.id_brigada === id) || null;
  const nombreBrigada = (id) => {
    const found = infoBrigada(id);
    return found ? `${found.nombre} (#${id})` : `Brigada #${id}`;
  };

  const bomberos = personas.filter(
    (p) => p.tipo_persona === 'BOMBERO' || !p.tipo_persona
  );
  const listaBomberos = bomberos.length > 0 ? bomberos : personas;

  // El informe de un administrador/operador debe registrar al jefe de la
  // brigada despachada, no permitir elegir entre todos los bomberos.
    const jefesBrigadasIncidente = (() => {
    const vistos = new Set();
    const lista = [];
    (brigadas || [])
      .filter((b) => b.estado_asignacion !== 'LIBERADA')
      .forEach((b) => {
        const meta = infoBrigada(b.id_brigada);
        const id = meta?.jefe_cuadrilla_id;
        if (!id || vistos.has(Number(id))) return;
        vistos.add(Number(id));
        lista.push({
          id,
          nombre: meta?.jefe_cuadrilla || `Bombero #${id}`,
          brigada: meta?.nombre || `Brigada #${b.id_brigada}`,
        });
      });
    return lista;
  })()


  const listaReportantes =
    jefesBrigadasIncidente.length > 0
      ? jefesBrigadasIncidente.map((j) => ({
          id_persona: j.id,
          nombre_completo: j.nombre,
        }))
      : listaBomberos;
  const idBomberoEfectivo =
    idBombero ||
    (jefesBrigadasIncidente[0]?.id
      ? String(jefesBrigadasIncidente[0].id)
      : '');


  const idsBrigadasActivasEnIncidente = new Set(
    brigadas
      .filter((b) => b.estado_asignacion !== 'LIBERADA')
      .map((b) => b.id_brigada)
  );

  const calcDistYEta = (coordsOrigen) => {
    if (!coordsIncidente || !coordsOrigen) {
      return { distanciaKm: null, etaMin: null };
    }
    const dist = Number(haversineKm(coordsIncidente, coordsOrigen).toFixed(1));
    const eta = Math.max(3, Math.round((dist / 35) * 60 + 3));
    return { distanciaKm: dist, etaMin: eta };
  };

  const brigadasEnriquecidas = catalogoBrigadas
    .map((b) => {
      const estaDisponible =
        (b.disponible ?? b.estado === 'ACTIVA') &&
        !idsBrigadasActivasEnIncidente.has(b.id_brigada);
      const { distanciaKm, etaMin } = calcDistYEta(b.estacion_coordenadas);
      return {
        ...b,
        estaDisponible,
        distanciaKm,
        etaMin,
      };
    })
    .sort((a, b) => {
      if (a.estaDisponible !== b.estaDisponible) return a.estaDisponible ? -1 : 1;
      const distA = a.distanciaKm ?? Number.POSITIVE_INFINITY;
      const distB = b.distanciaKm ?? Number.POSITIVE_INFINITY;
      if (distA !== distB) return distA - distB;
      return a.id_brigada - b.id_brigada;
    });

  const brigadasDisponibles = brigadasEnriquecidas.filter((b) => b.estaDisponible);
  const metaBrigadasPorGravedad = {
    BAJA: 1,
    MEDIA: 1,
    ALTA: 2,
    CATASTROFICA: 3,
  };
  const requeridas = metaBrigadasPorGravedad[incidente.gravedad] || 1;
  const coberturaPct = Math.min(
    100,
    Math.round((idsBrigadasActivasEnIncidente.size / requeridas) * 100)
  );
  const faltanBrigadas = Math.max(
    0,
    requeridas - idsBrigadasActivasEnIncidente.size
  );
  const brigadaRecomendada = brigadasDisponibles[0] || null;

  const marcaIncidente = `Incidente #${incidente.id_incidente}`;
  const geoPorEstacionId = new Map(
    estacionesGeo.map((e) => [e.id_estacion, e.coordenadas])
  );

  const estacionesOrdenadas = listaEstaciones
    .map((est) => {
      const coords = geoPorEstacionId.get(est.id_estacion) || null;
      const { distanciaKm, etaMin } = calcDistYEta(coords);
      return { ...est, coordenadas: coords, distanciaKm, etaMin };
    })
    .sort((a, b) => {
      const distA = a.distanciaKm ?? Number.POSITIVE_INFINITY;
      const distB = b.distanciaKm ?? Number.POSITIVE_INFINITY;
      if (distA !== distB) return distA - distB;
      return a.id_estacion - b.id_estacion;
    });
  const nombreEstacion = (id) =>
    listaEstaciones.find((e) => Number(e.id_estacion) === Number(id))?.nombre ||
    `Estación #${id}`;

  const estacionesAsignables = estacionesOrdenadas.filter((est) => {
    if (est.estado && est.estado !== 'ACTIVA') return false;
    if (est.sin_asignar) return false;
    if (idsEstacionesAsignadas.includes(Number(est.id_estacion))) return false;
    if (esOperadorReal && !esAdminReal) {
      return (
        Boolean(miEstacion) &&
        Number(est.id_estacion) === Number(miEstacion.id_estacion)
      );
    }
    return true;
  });

  const unidadesDisponibles = estacionesOrdenadas.flatMap((est) =>
    (est.unidades || [])
      .filter((u) => u.estado === 'DISPONIBLE')
      .map((u) => ({
        ...u,
        id_registro: u.id_unidad ?? u.id,
        id_estacion: est.id_estacion,
        estacion_nombre: est.nombre,
        distanciaKm: est.distanciaKm,
        etaMin: est.etaMin,
      }))
  );

  const brigadasFiltradasDespacho = estacionFiltroDespacho
    ? brigadasDisponibles.filter(
        (b) => String(b.id_estacion ?? '') === String(estacionFiltroDespacho)
      )
    : brigadasDisponibles;

  const unidadDeEstacionRecomendada = brigadaRecomendada?.id_estacion
    ? unidadesDisponibles.find(
        (u) => u.id_estacion === brigadaRecomendada.id_estacion
      ) || null
    : null;

  const recursosDisponibles = listaEstaciones.flatMap((est) =>
    (est.recursos || [])
      .filter((r) => r.estado === 'DISPONIBLE' && Number(r.cantidad ?? 1) > 0)
      .map((r) => ({
        ...r,
        id_registro: r.id_recurso ?? r.id,
        id_estacion: est.id_estacion,
        estacion_nombre: est.nombre,
      }))
  );

  const esFiltradoPorEstacionesAsignadas = esAdminReal || esOperadorReal;
  const unidadesDisponiblesParaDespacho = esFiltradoPorEstacionesAsignadas
    ? unidadesDisponibles.filter((u) =>
        idsEstacionesPermitidas.some((id) => Number(id) === Number(u.id_estacion))
      )
    : unidadesDisponibles;
  const recursosDisponiblesParaDespacho = esFiltradoPorEstacionesAsignadas
    ? recursosDisponibles.filter((r) =>
        idsEstacionesPermitidas.some((id) => Number(id) === Number(r.id_estacion))
      )
    : recursosDisponibles;
  const estacionesVisibles = esFiltradoPorEstacionesAsignadas
    ? estacionesOrdenadas.filter((est) =>
        idsEstacionesPermitidas.some((id) => Number(id) === Number(est.id_estacion))
      )
    : estacionesOrdenadas;

  const unidadesFiltradasDespacho = estacionFiltroDespacho
    ? unidadesDisponiblesParaDespacho.filter(
        (u) => String(u.id_estacion ?? '') === String(estacionFiltroDespacho)
      )
    : unidadesDisponiblesParaDespacho;

  const recursosFiltradosDespacho = estacionFiltroDespacho
    ? recursosDisponiblesParaDespacho.filter(
        (r) => String(r.id_estacion ?? '') === String(estacionFiltroDespacho)
      )
    : recursosDisponiblesParaDespacho;

  const unidadesAsignadas = listaEstaciones.flatMap((est) =>
    (est.unidades || [])
      .filter(
        (u) =>
          u.estado === 'EN_MISION' &&
          String(u.motivo_estado || '').includes(marcaIncidente)
      )
      .map((u) => ({
        ...u,
        id_registro: u.id_unidad ?? u.id,
        id_estacion: est.id_estacion,
        estacion_nombre: est.nombre,
      }))
  );

  const recursosAsignados = listaEstaciones.flatMap((est) =>
    (est.recursos || [])
      .filter(
        (r) =>
          r.estado === 'EN_USO' &&
          String(r.motivo_estado || '').includes(marcaIncidente)
      )
      .map((r) => ({
        ...r,
        id_registro: r.id_recurso ?? r.id,
        id_estacion: est.id_estacion,
        estacion_nombre: est.nombre,
      }))
  );

  const siguientesEstados = esOperadorOAdmin
    ? TRANSICIONES_INCIDENTE[incidente.estado] || []
    : [];

  async function handleClasificar(e) {
    e.preventDefault();
    await onActualizarIncidente(incidente.id_incidente, {
      gravedad: gravedadEdit,
      id_zona: zonaEdit ? Number(zonaEdit) : null,
    });
  }

  async function handleAsignarEstacionSubmit(e) {
    e.preventDefault();
    if (!idEstacionAsignar || !onAsignarEstacion) return;
    await onAsignarEstacion(incidente.id_incidente, Number(idEstacionAsignar));
    setIdEstacionAsignar('');
  }

  async function handleRechazarIncidenteClick() {
    if (!onRechazarIncidente) return;
    const motivo = window.prompt(
      'Motivo del rechazo (por ejemplo: sin brigadas o móviles suficientes):',
      'Sin brigadas/móviles suficientes en la estación'
    );
    if (motivo === null) return;
    await onRechazarIncidente(
      incidente.id_incidente,
      motivo.trim() || 'Sin recursos suficientes en la estación'
    );
  }


  function toggleIdEnLista(setter, idVal) {
    setter((prev) =>
      prev.includes(idVal) ? prev.filter((x) => x !== idVal) : [...prev, idVal]
    );
  }

  async function handleEnviarDespachoUnificado() {
    if (!onDespacharLote) return;
    const unidadesObj = unidadesDisponibles.filter((u) =>
      unidadesSelIds.includes(u.id_registro)
    );
    const recursosObj = recursosDisponibles.filter((r) =>
      recursosSelIds.includes(r.id_registro)
    );
    await onDespacharLote(incidente.id_incidente, {
      brigadasIds: brigadasSelIds,
      unidades: unidadesObj,
      recursos: recursosObj,
      ubicacionInc: incidente.ubicacion,
    });
    setBrigadasSelIds([]);
    setUnidadesSelIds([]);
    setRecursosSelIds([]);
  }

  const bomberoBloqueado =
    (esBombero || rolReal === 'BOMBERO') && Boolean(idPersonaAuth);

  const bomberoAutenticadoNombre = usuarioAutenticado?.persona
    ? `${usuarioAutenticado.persona.nombres || ''} ${
        usuarioAutenticado.persona.apellidos || ''
      }`.trim()
    : idPersonaAuth
    ? nombrePersona(idPersonaAuth)
    : usuarioAutenticado?.nombre_usuario || 'Tu cuenta';

  const etapaActualIdx = ETAPAS_CICLO.indexOf(incidente.estado);
  const estaCerrado = incidente.estado === 'CERRADO';

  function agregarAccionRapida(textoAccion) {
    setAcciones((prev) => {
      const actual = prev.trim();
      if (!actual) return textoAccion;
      if (actual.toLowerCase().includes(textoAccion.toLowerCase())) return prev;
      return `${actual}. ${textoAccion}`;
    });
    accionesInputRef.current?.focus();
  }

  async function handleArchivoEvidencia(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setEvidenciaError('');
    try {
      const dataUrl = await comprimirImagenArchivo(file);
      setEvidencia(dataUrl);
    } catch (err) {
      setEvidenciaError(err.message);
    } finally {
      e.target.value = '';
    }
  }

  const informeFinal =
    (informes || []).find((inf) => Boolean(inf.es_final)) || null;
  const informesCampo = (informes || []).filter((inf) => !inf.es_final);
  const informesCampoConDanos = informesCampo.filter(
    (inf) => inf.danos_campo && inf.danos_campo.tipo_dano
  );

  const idsBrigadasEnIncidente = new Set(
    (brigadas || []).map((b) => Number(b.id_brigada))
  );
  const bomberoParticipoEnIncidente =
    Boolean(idPersonaAuth) &&
    (referencias?.brigadas || []).some(
      (b) =>
        idsBrigadasEnIncidente.has(Number(b.id_brigada)) &&
        (Number(b.jefe_cuadrilla_id) === Number(idPersonaAuth) ||
          (b.miembros || []).some(
            (m) => Number(m.id_persona) === Number(idPersonaAuth)
          ))
    );

  function consolidarDanosDesdeBomberos() {
    if (informesCampoConDanos.length === 0) return;
    const tiposUnicos = Array.from(
      new Set(
        informesCampoConDanos
          .map((inf) => String(inf.danos_campo.tipo_dano || '').trim())
          .filter(Boolean)
      )
    );
    let maxNivelIdx = 0;
    let sumaCosto = 0;
    const detalles = [];
    informesCampoConDanos.forEach((inf) => {
      const dc = inf.danos_campo;
      const idx = NIVELES_DANO.indexOf(dc.nivel_dano || 'MODERADO');
      if (idx > maxNivelIdx) maxNivelIdx = idx;
      sumaCosto += Number(dc.costo_estimado || 0);
      if (dc.descripcion) {
        detalles.push(`${nombrePersona(inf.id_bombero)}: ${dc.descripcion}`);
      }
    });
    setTipoDanoInf(tiposUnicos.join(', '));
    setNivelDanoInf(NIVELES_DANO[maxNivelIdx] || 'MODERADO');
    setCostoEstimadoInf(String(Number(sumaCosto.toFixed(2))));
    setDescDanoInf(detalles.join(' | '));
  }
  function iniciarEdicionInformeFinal() {
    if (!informeFinal) return;
    setAcciones(informeFinal.acciones || '');
    setObservaciones(informeFinal.observaciones || '');
    setEvidencia(informeFinal.evidencia || '');
    setEvidenciaError('');
    setTipoDanoInf(evaluacion?.tipo_dano || '');
    setNivelDanoInf(evaluacion?.nivel_dano || 'MODERADO');
    setCostoEstimadoInf(String(evaluacion?.costo_estimado ?? 0));
    setDescDanoInf(evaluacion?.descripcion || '');
    setEditandoInformeFinal(true);
  }

  function cancelarEdicionInformeFinal() {
    setEditandoInformeFinal(false);
    setAcciones('');
    setObservaciones('');
    setEvidencia('');
    setEvidenciaError('');
    setTipoDanoInf('');
    setNivelDanoInf('MODERADO');
    setCostoEstimadoInf('0');
    setDescDanoInf('');
  }

  async function handleCrearInforme(e) {
    e.preventDefault();
    if (!acciones.trim()) return;
    if (esOperadorOAdmin && !tipoDanoInf.trim()) return;
    const idFinal = idPersonaAuth ? Number(idPersonaAuth) : Number(idBombero) || null;
    const payload = {
      ...(idFinal ? { id_bombero: idFinal } : {}),
      acciones: acciones.trim(),
      observaciones: observaciones.trim() || null,
      evidencia: evidencia.trim() || null,
    };
    if (esOperadorOAdmin) {
      payload.evaluacion_danos = {
        tipo_dano: tipoDanoInf.trim(),
        nivel_dano: nivelDanoInf,
        costo_estimado: Number(costoEstimadoInf || 0),
        descripcion: descDanoInf.trim() || null,
      };
    } else if (tipoDanoInf.trim()) {
      payload.danos_campo = {
        tipo_dano: tipoDanoInf.trim(),
        nivel_dano: nivelDanoInf,
        costo_estimado: Number(costoEstimadoInf || 0),
        descripcion: descDanoInf.trim() || null,
      };
    }
    if (esOperadorOAdmin && editandoInformeFinal && informeFinal && onActualizarInforme) {
      await onActualizarInforme(incidente.id_incidente, informeFinal.id_informe, payload);
      setEditandoInformeFinal(false);
    } else {
      await onCrearInforme(incidente.id_incidente, payload);
    }
    setAcciones('');
    setObservaciones('');
    setEvidencia('');
    setEvidenciaError('');
    setTipoDanoInf('');
    setNivelDanoInf('MODERADO');
    setCostoEstimadoInf('0');
    setDescDanoInf('');
  }

  async function handleEvaluacion(e) {
    e.preventDefault();
    if (!tipoDano.trim()) return;
    await onGuardarEvaluacion(
      incidente.id_incidente,
      {
        tipo_dano: tipoDano.trim(),
        nivel_dano: nivelDano,
        costo_estimado: Number(costoEstimado || 0),
        descripcion: descDano.trim() || null,
      },
      Boolean(evaluacion)
    );
  }

  const tabEffective = esCiudadano && tabActiva === 'informes' ? 'resumen' : tabActiva;
  const recursosDesplegadosCount =
    idsBrigadasActivasEnIncidente.size +
    unidadesAsignadas.length +
    recursosAsignados.length;

  const pasoDespachoCompleto =
    idsBrigadasActivasEnIncidente.size >= requeridas || estaCerrado;
  const pasoInformesCompleto = informes.length > 0;
  const pasoCierreCompleto = estaCerrado;

  const tabs = [
    {
      id: 'despacho',
      label: esCiudadano ? 'Despacho y Recursos' : '1. Despacho y Recursos',
      count: recursosDesplegadosCount,
      done: !esCiudadano && pasoDespachoCompleto,
    },
    ...(!esCiudadano
      ? [
          {
            id: 'informes',
            label: '2. Informes y Daños',
            count: informes.length,
            done: pasoInformesCompleto,
            alertDot: !pasoInformesCompleto && !estaCerrado,
          },
        ]
      : []),
    {
      id: 'resumen',
      label: esCiudadano ? 'Resumen y Estado' : '3. Resumen y Cierre',
      done: !esCiudadano && pasoCierreCompleto,
    },
  ];

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Incidente #{incidente.id_incidente}</h2>
          <p className="subtitle">{incidente.ubicacion_legible || incidente.ubicacion}</p>
        </div>
        <div className="item-actions">
          <StatusBadge value={incidente.gravedad} />
          <StatusBadge value={incidente.estado} />
          {coordsIncidente && onVerEnMapa && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onVerEnMapa(coordsIncidente)}
            >
              📍 Ver en Mapa
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onAbrirExpediente(incidente.id_incidente)}
            disabled={loading}
          >
            Ver Expediente / Acta
          </button>
          {esOperadorReal &&
            !esAdminReal &&
            estacionAsignadaAIncidente &&
            incidente.estado === 'ACTIVO' &&
            onRechazarIncidente && (
              <button
                type="button"
                className="btn-secondary"
                onClick={handleRechazarIncidenteClick}
                disabled={loading}
                title="Rechazar la atención por falta de brigadas o móviles"
              >
                ❌ Rechazar por recursos insuficientes
              </button>
            )}
        </div>
      </div>

      <div className="detail-meta">
        <span>Aviso: {incidente.id_aviso ? `#${incidente.id_aviso}` : 'Directo'}</span>
        <span>Zona: {nombreZona(incidente.id_zona)}</span>
        <span>Operador: {nombrePersona(incidente.id_operador)}</span>
        {incidente.duracion_min != null && (
          <span>Duración: {incidente.duracion_min} min</span>
        )}
        {incidente.fecha_cierre && (
          <span>Cierre: {new Date(incidente.fecha_cierre).toLocaleString()}</span>
        )}
      </div>

      <div className="inc-detail-tabs" role="tablist" aria-label="Secciones del incidente">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tabEffective === tab.id}
            className={`inc-detail-tab ${tabEffective === tab.id ? 'active' : ''} ${
              tab.done ? 'is-done' : ''
            }`}
            onClick={() => setTabActiva(tab.id)}
          >
            {tab.done && (
              <span className="inc-tab-done-check" aria-label="Completado">
                ✓
              </span>
            )}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="inc-tab-count">{tab.count}</span>
            )}
            {tab.alertDot && (
              <span
                className="inc-tab-alert-dot"
                title="Falta al menos 1 informe para cierre"
                aria-hidden="true"
              />
            )}
          </button>
        ))}
      </div>

      {tabEffective === 'resumen' && (
        <>
          <div className="inc-lifecycle-box" aria-label="Ciclo de vida del incidente">
            <div className="inc-lifecycle-steps">
              {ETAPAS_CICLO.map((etapa, idx) => {
                const completada = etapaActualIdx > idx || (estaCerrado && idx === 3);
                const actual = incidente.estado === etapa;
                return (
                  <div
                    key={etapa}
                    className={`inc-step ${actual ? 'is-current' : ''} ${
                      completada ? 'is-done' : ''
                    }`}
                  >
                    <span className="inc-step-dot" aria-hidden="true">
                      {completada && !actual ? '✓' : idx + 1}
                    </span>
                    <span className="inc-step-label">{etapa}</span>
                  </div>
                );
              })}
            </div>

            {siguientesEstados.length > 0 && (
              <div className="state-actions inc-state-actions">
                <span>Siguiente paso:</span>
                {siguientesEstados.map((est) => (
                  <button
                    key={est}
                    type="button"
                    className={est === 'CERRADO' ? 'btn-danger' : 'btn-secondary'}
                    onClick={() =>
                      est === 'CERRADO'
                        ? setModalCierreAbierto(true)
                        : onCambiarEstadoIncidente(incidente.id_incidente, est)
                    }
                    disabled={loading}
                    title={
                      est === 'CERRADO'
                        ? 'Abrir checklist de cierre oficial'
                        : undefined
                    }
                  >
                    {ETIQUETA_TRANSICION[est] || est}
                    {est === 'CERRADO' && informes.length === 0 ? ' (Falta informe)' : ''}
                  </button>
                ))}
              </div>
            )}
          </div>

          {esOperadorOAdmin && !estaCerrado && (() => {
            const idZonaActual = incidente.id_zona ?? null;
            const idZonaNueva = zonaEdit ? Number(zonaEdit) : null;
            const clasificacionCambiada =
              gravedadEdit !== incidente.gravedad || idZonaNueva !== idZonaActual;

            const zonasConDist = zonas
              .filter((z) => z.estado !== 'Inactiva' || z.id_zona === idZonaActual)
              .map((z) => {
                const dist =
                  coordsIncidente && z.coordenadas
                    ? Number(haversineKm(coordsIncidente, z.coordenadas).toFixed(1))
                    : null;
                return { ...z, distanciaKm: dist };
              });

            return (
              <form className="inc-classify-box" onSubmit={handleClasificar}>
                <div className="inc-classify-head">
                  <strong>Validación y Reclasificación Operativa</strong>
                  <span
                    className={`badge ${
                      clasificacionCambiada ? 'badge-warn' : 'badge-muted'
                    }`}
                  >
                    {clasificacionCambiada ? 'Cambios pendientes' : 'Sin cambios'}
                  </span>
                </div>

                <div className="inc-classify-controls">
                  <div
                    className="inc-gravity-pills"
                    role="group"
                    aria-label="Clasificar gravedad"
                  >
                    {GRAVEDADES.map((g) => (
                      <button
                        key={g}
                        type="button"
                        className={`inc-gravity-pill sev-${g.toLowerCase()} ${
                          gravedadEdit === g ? 'active' : ''
                        }`}
                        onClick={() => setGravedadEdit(g)}
                        disabled={loading}
                      >
                        {g}
                      </button>
                    ))}
                  </div>

                  <div className="inc-classify-zone-row">
                    <select
                      value={zonaEdit}
                      onChange={(e) => setZonaEdit(e.target.value)}
                      aria-label="Asignar zona de riesgo"
                    >
                      <option value="">Sin zona asignada</option>
                      {zonasConDist.map((z) => (
                        <option key={z.id_zona} value={z.id_zona}>
                          {z.nombre} ({z.nivel_riesgo}
                          {z.estado === 'Alerta Emitida' ? ' · 🚨 Alerta COE' : ''})
                          {z.distanciaKm === 0
                            ? ' · Dentro del polígono'
                            : z.distanciaKm != null
                            ? ` · ~${z.distanciaKm} km`
                            : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className={clasificacionCambiada ? '' : 'btn-secondary'}
                      disabled={loading || !clasificacionCambiada}
                    >
                      Guardar Clasificación
                    </button>
                  </div>
                </div>
              </form>
            );
          })()}

          <div className="inc-summary-grid">
            <button
              type="button"
              className={`inc-summary-card ${faltanBrigadas > 0 && !estaCerrado ? 'is-warn' : 'is-ok'}`}
              onClick={() => setTabActiva('despacho')}
            >
              <span className="inc-summary-label">Dotación de Brigadas</span>
              <span className="inc-summary-value">
                {idsBrigadasActivasEnIncidente.size} / {requeridas} activas
              </span>
              <span className="inc-summary-hint">
                {faltanBrigadas > 0
                  ? `Faltan ${faltanBrigadas} · Ir a Despacho →`
                  : 'Dotación sugerida cubierta →'}
              </span>
            </button>

            <button
              type="button"
              className="inc-summary-card"
              onClick={() => setTabActiva('despacho')}
            >
              <span className="inc-summary-label">Unidades y Recursos</span>
              <span className="inc-summary-value">
                {unidadesAsignadas.length} unid. · {recursosAsignados.length} rec.
              </span>
              <span className="inc-summary-hint">Desplegados en sitio →</span>
            </button>

            {!esCiudadano && (
              <>
                <button
                  type="button"
                  className={`inc-summary-card ${
                    informes.length === 0 && !estaCerrado ? 'is-warn' : 'is-ok'
                  }`}
                  onClick={() => setTabActiva('informes')}
                >
                  <span className="inc-summary-label">Informes de Campo</span>
                  <span className="inc-summary-value">
                    {informes.length} registrado(s)
                  </span>
                  <span className="inc-summary-hint">
                    {informes.length === 0 && !estaCerrado
                      ? 'Necesario 1 para cierre →'
                      : 'Consultar o redactar →'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`inc-summary-card ${evaluacion ? 'is-ok' : ''}`}
                  onClick={() => setTabActiva('informes')}
                >
                  <span className="inc-summary-label">Evaluación de Daños</span>
                  <span className="inc-summary-value">
                    {evaluacion
                      ? `${evaluacion.nivel_dano} · Bs. ${Number(
                          evaluacion.costo_estimado || 0
                        ).toLocaleString()}`
                      : 'Sin registrar'}
                  </span>
                  <span className="inc-summary-hint">
                    {evaluacion ? 'Editar o ver detalle →' : 'Registrar evaluación →'}
                  </span>
                </button>
              </>
            )}
          </div>

          {(() => {
            const zonaObj = incidente.id_zona
              ? zonas.find((z) => z.id_zona === incidente.id_zona)
              : null;
            if (!zonaObj) return null;
            return (
              <div className="inc-zona-telemetry-box">
                <div className="inc-zona-telemetry-head">
                  <strong>
                    🌲 Condiciones de Zona de Riesgo: {zonaObj.nombre} ({zonaObj.nivel_riesgo})
                  </strong>
                  <div className="item-actions">
                    {zonaObj.estado === 'Alerta Emitida' && (
                      <span className="inc-zona-alerta-badge">🚨 Alerta COE</span>
                    )}
                    {onIrAZonas && (
                      <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={onIrAZonas}
                      >
                        🗺️ Ver en Zonas de Riesgo ↗
                      </button>
                    )}
                  </div>
                </div>
                <div className="inc-zona-telemetry-chips">
                  <span>Vegetación: <b>{zonaObj.tipo_vegetacion}</b></span>
                  {zonaObj.area_hectareas > 0 && (
                    <span>Área: <b>{zonaObj.area_hectareas} ha</b></span>
                  )}
                  <span>🌡️ Temp.: <b>{zonaObj.temperatura} °C</b></span>
                  <span>💧 Humedad: <b>{zonaObj.humedad}%</b></span>
                  <span>💨 Viento: <b>{zonaObj.velocidad_viento} km/h</b></span>
                </div>
                {zonaObj.alerta_preventiva && (
                  <p className="inc-zona-note">
                    <strong>Alerta preventiva ({zonaObj.alerta_preventiva.nivel_alerta}):</strong>{' '}
                    {zonaObj.alerta_preventiva.mensaje}
                  </p>
                )}
                {zonaObj.ultima_inspeccion && (
                  <p className="inc-zona-note">
                    <strong>Última inspección ({zonaObj.ultima_inspeccion.nivel_riesgo_observado}):</strong>{' '}
                    {zonaObj.ultima_inspeccion.observaciones}
                    {zonaObj.ultima_inspeccion.recomendaciones
                      ? ` · Rec.: ${zonaObj.ultima_inspeccion.recomendaciones}`
                      : ''}
                  </p>
                )}
              </div>
            );
          })()}
        </>
      )}

      {tabEffective === 'despacho' && (
      <>
      <div className="inc-dispatch-stack">
        {esOperadorOAdmin && (
        <div className="subpanel">
          <div className="inc-dispatch-head">
            <div>
              <h3>Despacho Unificado</h3>
              <p className="inc-subpanel-hint">
                1. Estación → 2. Brigadas → 3. Unidades y Recursos → Un solo envío.
              </p>
            </div>
            <div className="item-actions">
              <span className="inc-dispatch-coverage-badge">
                Dotación activa: <strong>{idsBrigadasActivasEnIncidente.size}</strong> / {requeridas} brigada(s)
              </span>
              {onIrABrigadas && (
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  onClick={() =>
                    onIrABrigadas(esBombero ? '/brigadas/incendios' : '/brigadas')
                  }
                >
                  {esBombero ? 'Incendios Asignados ↗' : 'Gestionar Brigadas ↗'}
                </button>
              )}
            </div>
          </div>

          <div className="inc-dispatch-coverage" aria-label="Cobertura operativa CAD">
            <div className="inc-coverage-track">
              <div
                className={`inc-coverage-fill ${faltanBrigadas === 0 ? 'is-full' : ''}`}
                style={{ width: `${coberturaPct}%` }}
              />
            </div>
            <small>
              {faltanBrigadas > 0
                ? `Falta(n) ${faltanBrigadas} brigada(s) sugerida(s) para gravedad ${incidente.gravedad}.`
                : `Dotación mínima sugerida cubierta para gravedad ${incidente.gravedad}.`}
            </small>
          </div>

          {(esOperadorReal || esAdminReal) && !puedeDespacharBrigadas && incidente.estado !== 'CERRADO' ? (
            <div className="inc-estacion-requerida-wrap">
              <div className="inc-estacion-requerida" role="status">
                <Icono nombre="alerta" tamano={16} />
                <span>
                  {esAdminReal
                    ? 'Este incidente todavía no tiene estaciones asignadas. Selecciona una estación activa abajo para asignarla y habilitar el despacho.'
                    : miEstacion
                      ? `Tu estación (${miEstacion.nombre}) todavía no está asignada a este incidente. Pide al administrador que la asigne antes de despachar brigadas.`
                      : 'Tu usuario no está asignado como operador de una estación activa. No puedes despachar brigadas.'}
                </span>
              </div>

              {esAdminReal && estacionesOrdenadas.length > 0 && (
                <div className="inc-assign-station-inline">
                  {estacionesOrdenadas
                    .filter((est) => !est.dada_de_baja && est.estado !== 'INACTIVA')
                    .map((est) => {
                      const todasBrigadas = referencias?.brigadas || [];
                      const brigDisp = todasBrigadas.filter(
                        (b) =>
                          Number(b.id_estacion) === Number(est.id_estacion) &&
                          (b.disponible ?? b.estado === 'ACTIVA')
                      ).length;
                      const uniDisp = Number(
                        est.unidades_disponibles ??
                          (est.unidades || []).filter(
                            (u) => u.estado === 'DISPONIBLE' && !u.dada_de_baja
                          ).length
                      );
                      const recDisp = Number(
                        est.recursos_disponibles ??
                          (est.recursos || []).filter(
                            (r) =>
                              r.estado === 'DISPONIBLE' &&
                              !r.dada_de_baja &&
                              Number(r.cantidad ?? 1) > 0
                          ).length
                      );
                      const faltan = [];
                      if (!est.id_operador) faltan.push('operador');
                      if (brigDisp < 1) faltan.push('brigada activa');
                      if (uniDisp < 1) faltan.push('unidad');
                      if (recDisp < 1) faltan.push('recurso');
                      const listaParaAsignar = faltan.length === 0;

                      return (
                        <div key={est.id_estacion} className="inc-assign-station-row">
                          <div className="inc-assign-station-info">
                            <strong>
                              <Icono nombre="estacion" tamano={14} /> {est.nombre}
                            </strong>
                            <small>
                              {est.distanciaKm != null ? `~${est.distanciaKm} km · ` : ''}
                              {brigDisp} brig. · {uniDisp} unid. · {recDisp} rec.
                            </small>
                            {!listaParaAsignar && (
                              <span className="inc-assign-station-missing">
                                Falta configurar: {faltan.join(', ')}
                              </span>
                            )}
                          </div>
                          <div className="item-actions">
                            {listaParaAsignar && onAsignarEstacion ? (
                              <button
                                type="button"
                                className="inc-btn-nearest-orange"
                                onClick={() =>
                                  onAsignarEstacion(
                                    incidente.id_incidente,
                                    est.id_estacion,
                                    est.nombre
                                  )
                                }
                                disabled={loading}
                              >
                                + Asignar al incidente
                              </button>
                            ) : (
                              onAbrirEstacion && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() =>
                                    onAbrirEstacion(est.id_estacion, incidente.id_incidente)
                                  }
                                  disabled={loading}
                                >
                                  Configurar estación ↗
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          ) : puedeDespacharBrigadas && incidente.estado !== 'CERRADO' ? (() => {
            const estacionesConBrigadas = estacionesVisibles.filter((est) =>
              brigadasDisponibles.some((b) => b.id_estacion === est.id_estacion)
            );

            // 3. VALIDACIÓN: Verificar si hay brigadas disponibles
            if (estacionesConBrigadas.length === 0 || brigadasDisponibles.length === 0) {
              return (
                <div className="inc-empty-filter">
                  <span>Sin brigadas disponibles en estaciones asignadas para despachar.</span>
                  {onIrABrigadas && (
                    <button
                      type="button"
                      className="btn-secondary btn-xs"
                      onClick={() => onIrABrigadas('/brigadas')}
                    >
                      Ir a gestión de brigadas ↗
                    </button>
                  )}
                </div>
              );
            }

            // 4. CONTINUAR CON LA LÓGICA DE DESPACHO
            const estacionPrincipal = estacionesConBrigadas[0] || null;
            const otrasEstaciones = estacionesConBrigadas.slice(1);
            const otraEstSel = otrasEstaciones.some(
              (e) => String(e.id_estacion) === String(estacionFiltroDespacho)
            )
              ? String(estacionFiltroDespacho)
              : '';

            return (
              <div className="inc-unified-flow">
                <div className="inc-dispatch-station-box">
                  <div className="inc-dispatch-step-head">
                    <span className="inc-step-title">
                      <span className="inc-step-badge">1</span>
                      <strong>Estación cercana al incendio</strong>
                    </span>
                  </div>
                  <div
                    className="inc-estaciones-chips"
                    role="group"
                    aria-label="Seleccionar estación cercana para despacho"
                  >
                    {estacionPrincipal && (() => {
                      const brigDeEst = brigadasEnriquecidas.filter(
                        (b) => b.id_estacion === estacionPrincipal.id_estacion
                      );
                      const dispCount = brigDeEst.filter((b) => b.estaDisponible).length;
                      const activa =
                        String(estacionFiltroDespacho) ===
                        String(estacionPrincipal.id_estacion);
                      return (
                        <button
                          key={estacionPrincipal.id_estacion}
                          type="button"
                          className={`inc-estacion-chip is-nearest-orange ${
                            activa ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            setEstacionFiltroDespacho(
                              String(estacionPrincipal.id_estacion)
                            )
                          }
                        >
                          <Icono nombre="estacion" tamano={14} />
                          <span>{estacionPrincipal.nombre}</span>
                          <small>
                            {estacionPrincipal.distanciaKm != null
                              ? `~${estacionPrincipal.distanciaKm} km · `
                              : ''}
                            {dispCount}/{brigDeEst.length} brig.
                          </small>
                        </button>
                      );
                    })()}

                    {otrasEstaciones.length > 0 && (
                      <select
                        className="inc-estacion-combo"
                        value={otraEstSel}
                        aria-label="Seleccionar otra estación"
                        onChange={(e) =>
                          setEstacionFiltroDespacho(e.target.value)
                        }
                      >
                        <option value="">
                          Otras estaciones ({otrasEstaciones.length})...
                        </option>
                        {otrasEstaciones.map((est) => (
                          <option key={est.id_estacion} value={est.id_estacion}>
                            {est.nombre}
                            {est.distanciaKm != null ? ` (${est.distanciaKm} km)` : ''}
                          </option>
                        ))}
                      </select>
                    )}

                    {estacionFiltroDespacho && (
                      <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={() => setEstacionFiltroDespacho('')}
                      >
                        Limpiar
                      </button>
                    )}
                  </div>
                </div>

              {!estacionFiltroDespacho ? (
                <div className="inc-dispatch-station-box inc-step-locked">
                  <div className="inc-dispatch-step-head">
                    <span className="inc-step-title">
                      <span className="inc-step-badge is-locked">2</span>
                      <strong>Elegir brigadas</strong>
                    </span>
                    <small>Selecciona primero una estación en el Paso 1</small>
                  </div>
                </div>
              ) : (
                <div className="inc-dispatch-station-box">
                  <div className="inc-dispatch-step-head">
                    <span className="inc-step-title">
                      <span className="inc-step-badge">2</span>
                      <strong>
                        Elegir brigadas ({brigadasSelIds.length} marcada(s) · meta {requeridas})
                      </strong>
                    </span>
                    <small>
                      Estación seleccionada ({brigadasFiltradasDespacho.length})
                    </small>
                  </div>

                  {brigadasFiltradasDespacho.length === 0 ? (
                    <div className="inc-empty-filter">
                      <span>No hay brigadas disponibles en esta estación.</span>
                      <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={() => setEstacionFiltroDespacho('')}
                      >
                        Cambiar estación
                      </button>
                    </div>
                  ) : (
                    <div
                      className="inc-brigada-catalog"
                      aria-label="Catálogo de brigadas para despacho"
                    >
                      {brigadasFiltradasDespacho.map((b, idx) => {
                        const isNearest = idx === 0;
                        const yaEnEste = idsBrigadasActivasEnIncidente.has(b.id_brigada);
                        const ocupadaOtro =
                          !yaEnEste && b.ocupada_en_incidente != null;
                        const marcada = brigadasSelIds.includes(b.id_brigada);
                        const estadoClase = b.estaDisponible
                          ? 'is-available'
                          : ocupadaOtro || yaEnEste
                          ? 'is-busy'
                          : 'is-inactive';

                        return (
                          <div
                            key={b.id_brigada}
                            className={`inc-brigada-card ${
                              isNearest ? 'inc-brigada-nearest-orange' : estadoClase
                            } ${marcada ? 'is-selected-item' : ''}`}
                          >
                            <div className="inc-brigada-card-main">
                              <div className="inc-brigada-title">
                                <span
                                  className={`inc-status-dot ${
                                    isNearest ? 'is-nearest-orange' : estadoClase
                                  }`}
                                  aria-hidden="true"
                                />
                                <strong>{b.nombre}</strong>
                                {isNearest && (
                                  <span className="inc-nearest-badge">Más cercana</span>
                                )}
                                <span
                                  className={`re-estado bg-estado-${claseEstadoBrigada(
                                    b.estado
                                  )}`}
                                >
                                  <i className="vg-punto" /> {etiquetaEstadoBrigada(b.estado)}
                                </span>
                                {b.distanciaKm != null && (
                                  <span className="inc-dist-pill">
                                    ~{b.distanciaKm} km · ETA ~{b.etaMin}m
                                  </span>
                                )}
                              </div>
                              {!b.estaDisponible && (
                                <div className="inc-brigada-meta">
                                  <span className="inc-brigada-reason">
                                    {yaEnEste
                                      ? 'Ya asignada a este incidente'
                                      : ocupadaOtro
                                      ? `Ocupada en Incidente #${b.ocupada_en_incidente}`
                                      : `${etiquetaEstadoBrigada(b.estado)}${
                                          b.motivo_estado ? ` (${b.motivo_estado})` : ''
                                        }`}
                                  </span>
                                </div>
                              )}
                            </div>
                            <div className="item-actions">
                              {b.estaDisponible ? (
                                <button
                                  type="button"
                                  className={
                                    marcada
                                      ? 'inc-btn-selected'
                                      : isNearest
                                      ? 'inc-btn-nearest-orange'
                                      : 'btn-secondary'
                                  }
                                  onClick={() =>
                                    toggleIdEnLista(setBrigadasSelIds, b.id_brigada)
                                  }
                                  disabled={loading}
                                >
                                  {marcada ? '✓ Seleccionada' : 'Seleccionar'}
                                </button>
                              ) : (
                                <span className="badge badge-muted">
                                  {yaEnEste
                                    ? 'Activa aquí'
                                    : ocupadaOtro
                                    ? `#${b.ocupada_en_incidente}`
                                    : etiquetaEstadoBrigada(b.estado)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {!estacionFiltroDespacho || brigadasSelIds.length === 0 ? (
                <div className="inc-dispatch-station-box inc-step-locked">
                  <div className="inc-dispatch-step-head">
                    <span className="inc-step-title">
                      <span className="inc-step-badge is-locked">3</span>
                      <strong>Unidades móviles y recursos que lleva</strong>
                    </span>
                    <small>
                      {!estacionFiltroDespacho
                        ? 'Selecciona primero una estación y una brigada'
                        : 'Selecciona al menos una brigada en el Paso 2'}
                    </small>
                  </div>
                </div>
              ) : (
                <div className="inc-dispatch-station-box">
                  <div className="inc-dispatch-step-head">
                    <span className="inc-step-title">
                      <span className="inc-step-badge">3</span>
                      <strong>Unidades móviles y recursos que lleva</strong>
                    </span>
                    <small>De la estación seleccionada (opcionales)</small>
                  </div>

                  <div className="inc-recurso-pick-group">
                    <span className="inc-field-label">
                      Unidades móviles ({unidadesFiltradasDespacho.length} disp.)
                    </span>
                    {unidadesFiltradasDespacho.length === 0 ? (
                      <p className="inc-subpanel-hint">Sin unidades disponibles en esta selección.</p>
                    ) : (
                      <div className="inc-pick-chips">
                        {unidadesFiltradasDespacho.map((u) => {
                          const sel = unidadesSelIds.includes(u.id_registro);
                          return (
                            <button
                              key={u.id_registro}
                              type="button"
                              className={`inc-pick-chip ${sel ? 'is-selected' : ''}`}
                              onClick={() =>
                                toggleIdEnLista(setUnidadesSelIds, u.id_registro)
                              }
                              disabled={loading}
                            >
                              <span>{sel ? '✓ ' : '+ '}</span>
                              <strong>{u.codigo}</strong>
                              <small>{u.tipo}</small>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="inc-recurso-pick-group">
                    <span className="inc-field-label">
                      Recursos e insumos ({recursosFiltradosDespacho.length} disp.)
                    </span>
                    {recursosFiltradosDespacho.length === 0 ? (
                      <p className="inc-subpanel-hint">Sin recursos disponibles en esta selección.</p>
                    ) : (
                      <div className="inc-pick-chips">
                        {recursosFiltradosDespacho.map((r) => {
                          const sel = recursosSelIds.includes(r.id_registro);
                          return (
                            <button
                              key={r.id_registro}
                              type="button"
                              className={`inc-pick-chip ${sel ? 'is-selected' : ''}`}
                              onClick={() =>
                                toggleIdEnLista(setRecursosSelIds, r.id_registro)
                              }
                              disabled={loading}
                            >
                              <span>{sel ? '✓ ' : '+ '}</span>
                              <strong>{r.nombre}</strong>
                              <small>({r.cantidad})</small>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {estacionFiltroDespacho && brigadasSelIds.length > 0 && (
                <div className="inc-unified-dispatch-bar">
                  <div className="inc-unified-summary">
                    <strong>Resumen de envío:</strong>{' '}
                    <span>
                      {brigadasSelIds.length} brigada(s) · {unidadesSelIds.length} unidad(es) ·{' '}
                      {recursosSelIds.length} recurso(s)
                    </span>
                  </div>
                  <button
                    type="button"
                    className="inc-btn-nearest-orange inc-unified-submit-btn"
                    onClick={handleEnviarDespachoUnificado}
                    disabled={loading}
                  >
                    {loading ? 'Enviando despacho...' : '🚀 Despachar Selección'}
                  </button>
                </div>
              )}
            </div>
            );
          })() : (
            incidente.estado === 'CERRADO' && (
              <p className="empty-text">
                Incidente cerrado — no se permiten nuevos despachos.
              </p>
            )
          )}
        </div>
        )}

        {!esCiudadano && (
          <div className="subpanel">
            <div className="inc-dispatch-head">
              <div>
                <h3>Brigadas Despachadas y Recursos que Llevaron</h3>
                <p className="inc-subpanel-hint">
                  Detalle de cada brigada enviada junto con sus unidades móviles y recursos asignados.
                </p>
              </div>
              <StatusBadge value={incidente.estado} />
            </div>

            {esOperadorOAdmin && !estaCerrado && (() => {
              const transOperativas = siguientesEstados.filter((est) => est !== 'CERRADO');
              if (transOperativas.length === 0) return null;
              return (
                <div className="inc-dispatch-state-bar">
                  <div className="inc-dispatch-state-copy">
                    <strong>Control del incendio en terreno</strong>
                    <small>
                      Marca el incidente como controlado o extinguido antes de pasar a redactar el Informe Final.
                    </small>
                  </div>
                  <div className="inc-dispatch-state-actions">
                    {transOperativas.map((est) => (
                      <button
                        key={est}
                        type="button"
                        className={est === 'EXTINGUIDO' ? 'inc-btn-nearest-orange' : 'btn-secondary'}
                        onClick={() => onCambiarEstadoIncidente(incidente.id_incidente, est)}
                        disabled={loading}
                      >
                        {ETIQUETA_TRANSICION[est] || est}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {estacionesOrdenadas.length > 0 && onAbrirEstacion && (
              <div className="inc-estaciones-chips">
                {(() => {
                  const estMasCercana = estacionesOrdenadas[0];
                  const otrasEst = estacionesOrdenadas.slice(1);
                  const dispU = (estMasCercana.unidades || []).filter(
                    (u) => u.estado === 'DISPONIBLE'
                  ).length;
                  return (
                    <>
                      <button
                        type="button"
                        className="inc-estacion-chip is-nearest-orange"
                        onClick={() => onAbrirEstacion(estMasCercana.id_estacion)}
                        title={`Ver ficha de ${estMasCercana.nombre}`}
                      >
                        <Icono nombre="estacion" tamano={14} />
                        <span>{estMasCercana.nombre}</span>
                        <small>
                          {estMasCercana.distanciaKm != null
                            ? `~${estMasCercana.distanciaKm} km · `
                            : ''}
                          {dispU} en base
                        </small>
                      </button>
                      {otrasEst.length > 0 && (
                        <select
                          className="inc-estacion-combo"
                          value=""
                          aria-label="Ver ficha de otra estación"
                          onChange={(e) => {
                            if (e.target.value) {
                              onAbrirEstacion(Number(e.target.value));
                            }
                          }}
                        >
                          <option value="">
                            Otras estaciones ({otrasEst.length})...
                          </option>
                          {otrasEst.map((est) => (
                            <option key={est.id_estacion} value={est.id_estacion}>
                              {est.nombre}
                              {est.distanciaKm != null ? ` (${est.distanciaKm} km)` : ''}
                            </option>
                          ))}
                        </select>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {(() => {
              const parseBrigadaIdsMotivo = (motivo) => {
                const match = String(motivo || '').match(/\[Brigadas:\s*([0-9,\s]+)\]/i);
                if (!match) return null;
                return match[1]
                  .split(',')
                  .map((x) => Number(x.trim()))
                  .filter((n) => Number.isFinite(n) && n > 0);
              };

              const itemPerteneceABrigada = (item, brig, metaBrig) => {
                const idsTag = parseBrigadaIdsMotivo(item.motivo_estado);
                if (idsTag !== null) {
                  return idsTag.includes(Number(brig.id_brigada));
                }
                return (
                  metaBrig?.id_estacion != null &&
                  item.id_estacion === metaBrig.id_estacion
                );
              };

              const unidadesUsadasEnBrigadas = new Set();
              const recursosUsadosEnBrigadas = new Set();

              const renderUnidadRow = (u) => {
                const estMeta = estadoUnidad(u.estado);
                return (
                  <div key={`u-${u.id_registro}`} className="inc-carried-row">
                    <div className="inc-recurso-row-main">
                      <span className="inc-recurso-ico">
                        <Icono nombre="automovil" tamano={15} />
                      </span>
                      <div>
                        <strong>
                          Unidad {u.codigo} ({u.tipo})
                        </strong>
                        <div className="item-meta">
                          <span className={`re-estado ${estMeta.clase}`}>
                            <i className="vg-punto" /> {estMeta.etiqueta}
                          </span>
                          <span className="inc-recurso-est">{u.estacion_nombre}</span>
                        </div>
                      </div>
                    </div>
                    {esOperadorOAdmin && onRetornarUnidad && (
                      <div className="item-actions">
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          onClick={() =>
                            onRetornarUnidad(incidente.id_incidente, u)
                          }
                          disabled={loading}
                        >
                          Retornar a base
                        </button>
                      </div>
                    )}
                  </div>
                );
              };

              const renderRecursoRow = (r) => {
                const estMeta = estadoRecurso(r.estado);
                return (
                  <div key={`r-${r.id_registro}`} className="inc-carried-row">
                    <div className="inc-recurso-row-main">
                      <span className="inc-recurso-ico">
                        <Icono nombre={iconoRecurso(r.tipo_recurso)} tamano={15} />
                      </span>
                      <div>
                        <strong>
                          {r.nombre} (cant. {r.cantidad})
                        </strong>
                        <div className="item-meta">
                          <span className={`re-estado ${estMeta.clase}`}>
                            <i className="vg-punto" /> {estMeta.etiqueta}
                          </span>
                          <span className="inc-recurso-est">{r.estacion_nombre}</span>
                        </div>
                      </div>
                    </div>
                    {esOperadorOAdmin && onLiberarRecurso && (
                      <div className="item-actions">
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          onClick={() =>
                            onLiberarRecurso(incidente.id_incidente, r)
                          }
                          disabled={loading}
                        >
                          Liberar
                        </button>
                      </div>
                    )}
                  </div>
                );
              };

              const tarjetasBrigadas = brigadas.map((b) => {
                const next = TRANSICIONES_BRIGADA[b.estado_asignacion] || [];
                const meta = infoBrigada(b.id_brigada);
                const pasoIdx = PASOS_BRIGADA.indexOf(b.estado_asignacion);
                const liberada = b.estado_asignacion === 'LIBERADA';
                const estAsig = estadoAsignacion(b.estado_asignacion);
                const esJefeAqui =
                  Boolean(idPersonaAuth) &&
                  Number(meta?.jefe_cuadrilla_id) === Number(idPersonaAuth);

                const unidadesLlevadas = unidadesAsignadas.filter((u) => {
                  const ok = itemPerteneceABrigada(u, b, meta);
                  if (ok) unidadesUsadasEnBrigadas.add(u.id_registro);
                  return ok;
                });
                const recursosLlevados = recursosAsignados.filter((r) => {
                  const ok = itemPerteneceABrigada(r, b, meta);
                  if (ok) recursosUsadosEnBrigadas.add(r.id_registro);
                  return ok;
                });

                return (
                  <div
                    key={`${b.id_brigada}-${b.fecha_asignacion}`}
                    className="inc-brigada-deployed-card"
                  >
                    <div className="inc-brigada-deployed-head">
                      <div className="inc-brigada-assigned-main">
                        <div>
                          <strong>{nombreBrigada(b.id_brigada)}</strong>{' '}
                          <span className={`re-estado bg-estado-${estAsig.clase}`}>
                            <i className="vg-punto" /> {estAsig.etiqueta}
                          </span>
                        </div>
                        {!liberada && (
                          <div
                            className="inc-brigada-progress"
                            aria-label="Progreso de despliegue de brigada"
                          >
                            {PASOS_BRIGADA.map((paso, idx) => (
                              <span
                                key={paso}
                                className={`inc-bp-step ${
                                  idx <= pasoIdx ? 'is-done' : ''
                                } ${idx === pasoIdx ? 'is-current' : ''}`}
                              >
                                {paso.replace('_', ' ')}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {!estaCerrado && (
                        <div className="item-actions">
                          {onConfirmarRecepcionBrigada &&
                            b.estado_asignacion === 'ASIGNADA' &&
                            esJefeAqui && (
                              <button
                                type="button"
                                onClick={() =>
                                  onConfirmarRecepcionBrigada(
                                    incidente.id_incidente,
                                    b.id_brigada
                                  )
                                }
                                disabled={loading}
                              >
                                ✓ Confirmar recepción (En camino)
                              </button>
                            )}
                          {esOperadorOAdmin &&
                            next.map((st) => (
                              <button
                                key={st}
                                type="button"
                                className="btn-secondary"
                                onClick={() =>
                                  onCambiarEstadoBrigada(
                                    incidente.id_incidente,
                                    b.id_brigada,
                                    st
                                  )
                                }
                                disabled={loading}
                              >
                                {ETIQUETAS_TRANSICION_BRIGADA[st] || st}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>

                    <div className="inc-brigada-carried-box">
                      <span className="inc-carried-label">
                        Unidades y recursos que llevaron:
                      </span>
                      {unidadesLlevadas.length === 0 && recursosLlevados.length === 0 ? (
                        <span className="inc-subpanel-hint">
                          Sin unidades móviles ni recursos vinculados a esta brigada.
                        </span>
                      ) : (
                        <div className="inc-carried-list">
                          {unidadesLlevadas.map(renderUnidadRow)}
                          {recursosLlevados.map(renderRecursoRow)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              });

              const unidadesSueltas = unidadesAsignadas.filter(
                (u) => !unidadesUsadasEnBrigadas.has(u.id_registro)
              );
              const recursosSueltos = recursosAsignados.filter(
                (r) => !recursosUsadosEnBrigadas.has(r.id_registro)
              );

              return (
                <div className="list-stack">
                  {estacionesVisibles.length > 0 && onAbrirEstacion && (
                    <div className="inc-estaciones-chips">
                      {estacionesVisibles.map((est) => {
                        const dispU = Number(
                          est.unidades_disponibles ??
                            (est.unidades || []).filter(
                              (u) => u.estado === 'DISPONIBLE' && !u.dada_de_baja
                            ).length
                        );
                        const asignada = (est.incidentes_asignados || []).some(
                          (id) => Number(id) === Number(incidente.id_incidente)
                        );
                        return (
                          <button
                            key={est.id_estacion}
                            type="button"
                            className="inc-estacion-chip"
                            onClick={() => onAbrirEstacion(est.id_estacion, incidente.id_incidente)}
                            title={`Ver ficha de ${est.nombre}${asignada ? ' (asignada a este incidente)' : ''}`}
                          >
                            <Icono nombre="estacion" tamano={14} />
                            <span>{est.nombre}{asignada ? ' · asignada' : ''}</span>
                            <small>
                              {est.distanciaKm != null ? `~${est.distanciaKm} km · ` : ''}
                              {dispU} en base
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {brigadas.length === 0 ? (
                    <p className="empty-text">Sin brigadas despachadas todavía.</p>
                  ) : (
                    tarjetasBrigadas
                  )}

                  {(unidadesSueltas.length > 0 || recursosSueltos.length > 0) && (
                    <div className="inc-brigada-carried-box">
                      <span className="inc-carried-label">
                        Otras unidades y recursos en el incidente:
                      </span>
                      <div className="inc-carried-list">
                        {unidadesSueltas.map(renderUnidadRow)}
                        {recursosSueltos.map(renderRecursoRow)}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </div>
      {!esCiudadano && (
        <div className="inc-tab-next-bar">
          <span className="inc-subpanel-hint">
            {incidente.estado === 'EXTINGUIDO' || incidente.estado === 'CONTROLADO'
              ? `Incidente en estado ${incidente.estado}: ya puedes redactar los informes y consolidar el Informe Final.`
              : 'Cuando las brigadas controlen o extingan el incendio, continúa a informes y evaluación de daños.'}
          </span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setTabActiva('informes')}
          >
            Continuar a 2. Informes y Daños →
          </button>
        </div>
      )}
      </>
      )}

      {tabEffective === 'informes' && !esCiudadano && (
        <>
        <div className="subgrid inc-informes-grid">
          <div className="subpanel" ref={informesPanelRef}>
            <div className="inc-dispatch-head">
              <div>
                <h3>
                  {esOperadorOAdmin ? 'Informe Final de Operación' : 'Informes de Campo'}
                </h3>
                <p className="inc-subpanel-hint">
                  {esOperadorOAdmin
                    ? 'Registra el informe final oficial del incidente. Puedes editarlo en cualquier momento antes del cierre.'
                    : 'Registra acciones ejecutadas en terreno, observaciones y respaldo fotográfico.'}
                </p>
              </div>
              <span className="inc-dispatch-coverage-badge">
                {esOperadorOAdmin ? (
                  <>
                    Informe Final:{' '}
                    <strong>{informeFinal ? 'Registrado' : 'Pendiente'}</strong>
                  </>
                ) : (
                  <>
                    Registrados: <strong>{informes.length}</strong>
                  </>
                )}
              </span>
            </div>

            {!estaCerrado && informes.length === 0 && (
              <div className="inc-info-banner" role="status">
                Para cerrar oficialmente el incidente se requiere al menos{' '}
                <strong>
                  {esOperadorOAdmin ? 'el informe final o 1 informe de campo' : '1 informe de campo'}
                </strong>.
              </div>
            )}

            {estaCerrado && (
              <div className="inc-locked-banner">
                Expediente cerrado — no se admiten nuevos informes ni ediciones (modo solo lectura).
              </div>
            )}

            {esOperadorOAdmin && informeFinal && !editandoInformeFinal && (
              <article className="inc-informe-card is-final">
                <div className="inc-informe-head">
                  <div className="inc-informe-final-author">
                    <span className="inc-informe-final-badge">INFORME FINAL</span>
                    <strong>👤 {nombrePersona(informeFinal.id_bombero)}</strong>
                  </div>
                  {informeFinal.fecha_hora && (
                    <span className="inc-informe-time">
                      {new Date(informeFinal.fecha_hora).toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="inc-informe-body">{informeFinal.acciones}</p>
                {informeFinal.observaciones && (
                  <p className="inc-informe-obs">
                    <strong>Obs.:</strong> {informeFinal.observaciones}
                  </p>
                )}
                {informeFinal.evidencia && (
                  <div className="evidence-inline">
                    {!/^(https?:\/\/|data:image\/)/i.test(informeFinal.evidencia.trim()) ? (
                      <span className="item-desc">Evidencia: {informeFinal.evidencia}</span>
                    ) : (
                      <button
                        type="button"
                        className="photo-zoom-trigger"
                        onClick={() =>
                          setEvidenciaAmpliada({
                            src: informeFinal.evidencia.trim(),
                            title: `Evidencia Informe Final #${informeFinal.id_informe} — ${nombrePersona(
                              informeFinal.id_bombero
                            )}`,
                          })
                        }
                      >
                        <img
                          src={informeFinal.evidencia.trim()}
                          alt={`Evidencia informe final ${informeFinal.id_informe}`}
                          className="evidence-thumb"
                        />
                      </button>
                    )}
                  </div>
                )}
                {!estaCerrado && (
                  <div className="inc-informe-final-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={iniciarEdicionInformeFinal}
                      disabled={loading}
                    >
                      ✏️ Editar Informe Final
                    </button>
                  </div>
                )}
              </article>
            )}

            {!estaCerrado && esBombero && !bomberoParticipoEnIncidente && (
              <div className="inc-locked-banner">
                Solo los bomberos pertenecientes a una brigada asignada a este incidente pueden registrar informes y reportes de daños en campo.
              </div>
            )}

            {!estaCerrado &&
              ((esOperadorOAdmin && (!informeFinal || editandoInformeFinal)) ||
                (esBombero && bomberoParticipoEnIncidente)) && (
              <form className="form-stack inc-informe-form" onSubmit={handleCrearInforme}>
                <div className="inc-bombero-chip">
                  <span>
                    {esOperadorOAdmin
                      ? 'Emitiendo Informe Final en sesión como:'
                      : 'Reportando en sesión como:'}
                  </span>
                  <strong>{bomberoAutenticadoNombre}</strong>
                </div>

                <div className="inc-field-group">
                  <label className="inc-field-label">Plantillas rápidas</label>
                  <div className="obs-chips" role="group" aria-label="Plantillas rápidas de acción">
                    {ACCIONES_CAMPO_RAPIDAS.map((txt) => (
                      <button
                        key={txt}
                        type="button"
                        className="obs-chip"
                        onClick={() => agregarAccionRapida(txt)}
                        disabled={loading}
                      >
                        + {txt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="inc-field-group">
                  <label className="inc-field-label">Acciones realizadas en terreno *</label>
                  <textarea
                    ref={accionesInputRef}
                    rows={3}
                    className="inc-textarea"
                    placeholder="Describe el control de foco, líneas de defensa, liquidación o evacuación..."
                    value={acciones}
                    onChange={(e) => setAcciones(e.target.value)}
                    required
                  />
                </div>

                <div className="inc-field-group">
                  <label className="inc-field-label">Observaciones adicionales (opcional)</label>
                  <input
                    type="text"
                    placeholder="Condiciones de viento, puntos calientes, novedades de seguridad..."
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value)}
                  />
                </div>

                <div className="inc-evidence-composer">
                  <label className="inc-field-label">Evidencia fotográfica o enlace</label>
                  <div className="inline-form" style={{ marginBottom: 0 }}>
                    <input
                      type="text"
                      placeholder="Referencia / URL de evidencia o adjunta foto →"
                      value={
                        evidencia.startsWith('data:image/')
                          ? 'Fotografía comprimida lista para enviar'
                          : evidencia
                      }
                      onChange={(e) => {
                        if (!evidencia.startsWith('data:image/')) {
                          setEvidencia(e.target.value);
                        }
                      }}
                      readOnly={evidencia.startsWith('data:image/')}
                    />
                    <input
                      ref={fotoFileRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only-input"
                      onChange={handleArchivoEvidencia}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => fotoFileRef.current?.click()}
                      disabled={loading}
                    >
                      📷 Foto de campo
                    </button>
                    {evidencia && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setEvidencia('')}
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                  {evidenciaError && (
                    <p className="field-error">{evidenciaError}</p>
                  )}
                  {/^(https?:\/\/|data:image\/)/i.test(evidencia.trim()) && (
                    <img
                      src={evidencia.trim()}
                      alt="Vista previa de evidencia"
                      className="evidence-thumb"
                    />
                  )}
                </div>

                <div className="embedded-danos inc-embedded-danos-box">
                  <div className="inc-embedded-danos-head">
                    <strong>
                      {esOperadorOAdmin
                        ? 'Evaluación de daños consolidada (obligatoria) *'
                        : 'Daños observados en campo (opcional)'}
                    </strong>
                    {esOperadorOAdmin && informesCampoConDanos.length > 0 && (
                      <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={consolidarDanosDesdeBomberos}
                        disabled={loading}
                      >
                        ↙ Consolidar desde {informesCampoConDanos.length} reporte(s) de bomberos
                      </button>
                    )}
                  </div>
                  {esOperadorOAdmin && informesCampoConDanos.length === 0 && (
                    <span className="inc-subpanel-hint">
                      Aún no hay evaluaciones de daños enviadas por bomberos en campo; puedes consolidarla manualmente.
                    </span>
                  )}
                  <input
                    type="text"
                    placeholder={
                      esOperadorOAdmin
                        ? 'Tipo de daño consolidado * (ej. Bosque nativo, pastizal)'
                        : 'Tipo de daño observado (ej. Pastizal seco, cercado)'
                    }
                    value={tipoDanoInf}
                    onChange={(e) => setTipoDanoInf(e.target.value)}
                    required={esOperadorOAdmin}
                  />
                  <select
                    value={nivelDanoInf}
                    onChange={(e) => setNivelDanoInf(e.target.value)}
                  >
                    {NIVELES_DANO.map((n) => (
                      <option key={n} value={n}>
                        Nivel: {n}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Costo estimado (Bs.)"
                    value={costoEstimadoInf}
                    onChange={(e) => setCostoEstimadoInf(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="Descripción / área afectada"
                    value={descDanoInf}
                    onChange={(e) => setDescDanoInf(e.target.value)}
                  />
                </div>

                <div className="inc-informe-submit-row">
                  <button type="submit" disabled={loading}>
                    {esOperadorOAdmin
                      ? editandoInformeFinal
                        ? 'Guardar Cambios del Informe Final'
                        : 'Registrar Informe Final'
                      : 'Registrar Informe'}
                  </button>
                  {esOperadorOAdmin && editandoInformeFinal && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={cancelarEdicionInformeFinal}
                      disabled={loading}
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </form>
            )}

            <div className="inc-informes-list">
              {esOperadorOAdmin && (
                <h4 className="inc-informes-subhead">
                  Informes de Campo de Bomberos ({informesCampo.length})
                </h4>
              )}
              {(esOperadorOAdmin ? informesCampo : informes).length === 0 ? (
                <p className="empty-text">
                  {esOperadorOAdmin
                    ? 'Sin informes parciales de bomberos registrados.'
                    : 'Sin informes registrados todavía.'}
                </p>
              ) : (
                (esOperadorOAdmin ? informesCampo : informes).map((inf) => {
                  const esImg =
                    typeof inf.evidencia === 'string' &&
                    /^(https?:\/\/|data:image\/)/i.test(inf.evidencia.trim());
                  return (
                    <article
                      key={inf.id_informe}
                      className={`inc-informe-card ${inf.es_final ? 'is-final' : ''}`}
                    >
                      <div className="inc-informe-head">
                        <div className="inc-informe-final-author">
                          {inf.es_final && (
                            <span className="inc-informe-final-badge">INFORME FINAL</span>
                          )}
                          <strong>👤 {nombrePersona(inf.id_bombero)}</strong>
                        </div>
                        {inf.fecha_hora && (
                          <span className="inc-informe-time">
                            {new Date(inf.fecha_hora).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <p className="inc-informe-body">{inf.acciones}</p>
                      {inf.observaciones && (
                        <p className="inc-informe-obs">
                          <strong>Obs.:</strong> {inf.observaciones}
                        </p>
                      )}
                      {inf.danos_campo && inf.danos_campo.tipo_dano && (
                        <div className="inc-danos-campo-card">
                          <div className="inc-danos-campo-head">
                            <strong>📋 Daños reportados en campo:</strong>
                            <StatusBadge value={inf.danos_campo.nivel_dano || 'MODERADO'} />
                          </div>
                          <span>
                            <strong>Tipo:</strong> {inf.danos_campo.tipo_dano}
                            {' · '}
                            <strong>Costo est.:</strong> Bs.{' '}
                            {Number(inf.danos_campo.costo_estimado || 0).toLocaleString()}
                          </span>
                          {inf.danos_campo.descripcion && (
                            <small>{inf.danos_campo.descripcion}</small>
                          )}
                        </div>
                      )}
                      {inf.evidencia && (
                        <div className="evidence-inline">
                          {!esImg && (
                            <span className="item-desc">Evidencia: {inf.evidencia}</span>
                          )}
                          {esImg && (
                            <button
                              type="button"
                              className="photo-zoom-trigger"
                              onClick={() =>
                                setEvidenciaAmpliada({
                                  src: inf.evidencia.trim(),
                                  title: `Evidencia Informe #${inf.id_informe} — ${nombrePersona(
                                    inf.id_bombero
                                  )}`,
                                })
                              }
                            >
                              <img
                                src={inf.evidencia.trim()}
                                alt={`Evidencia informe ${inf.id_informe}`}
                                className="evidence-thumb"
                              />
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>

          <div className="subpanel">
            <div className="inc-dispatch-head">
              <div>
                <h3>Evaluación de Daños Consolidada</h3>
                <p className="inc-subpanel-hint">
                  Resumen oficial de afectación ambiental, infraestructura y costo estimado.
                </p>
              </div>
              {evaluacion && (
                <StatusBadge value={evaluacion.nivel_dano} />
              )}
            </div>

            {evaluacion ? (
              <div className="inc-locked-summary">
                <span>
                  <strong>Tipo:</strong> {evaluacion.tipo_dano}
                </span>
                <span>
                  <strong>Nivel:</strong> <StatusBadge value={evaluacion.nivel_dano} />
                </span>
                <span>
                  <strong>Costo estimado:</strong> Bs.{' '}
                  {Number(evaluacion.costo_estimado || 0).toLocaleString()}
                </span>
                {evaluacion.descripcion && (
                  <span>
                    <strong>Detalle:</strong> {evaluacion.descripcion}
                  </span>
                )}
                {!estaCerrado && esOperadorOAdmin && informeFinal && !editandoInformeFinal && (
                  <div className="inc-informe-final-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={iniciarEdicionInformeFinal}
                      disabled={loading}
                    >
                      ✏️ Editar en el Informe Final
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="empty-text">
                {estaCerrado
                  ? 'Sin evaluación de daños registrada (expediente cerrado).'
                  : esOperadorOAdmin
                    ? informesCampoConDanos.length > 0
                      ? `Hay ${informesCampoConDanos.length} reporte(s) de daños de bomberos listos para consolidar en el Informe Final.`
                      : 'Se registrará de forma obligatoria al emitir el Informe Final de Operación.'
                    : 'Pendiente de consolidación por el operador o administrador en el Informe Final.'}
              </p>
            )}
          </div>
        </div>
        {esOperadorOAdmin && (
          <div className="inc-tab-next-bar">
            <span className="inc-subpanel-hint">
              Paso 2 completado: con los informes y daños registrados, pasa al cierre y estado final del incidente.
            </span>
            <button
              type="button"
              onClick={() => setTabActiva('resumen')}
            >
              Ir a 3. Resumen, Extinción y Cierre →
            </button>
          </div>
        )}
        </>
      )}

      <CerrarIncidenteModal
        abierto={modalCierreAbierto}
        incidente={incidente}
        informes={informes}
        evaluacion={evaluacion}
        brigadasActivasCount={idsBrigadasActivasEnIncidente.size}
        unidadesEnMisionCount={unidadesAsignadas.length}
        recursosEnUsoCount={recursosAsignados.length}
        loading={loading}
        onClose={() => setModalCierreAbierto(false)}
        onIrAInformes={() => {
          setTabActiva('informes');
          setTimeout(() => {
            informesPanelRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            });
            accionesInputRef.current?.focus();
          }, 120);
        }}
        onConfirmarCierre={async (abrirActa) => {
          await onCerrarIncidente(incidente.id_incidente, abrirActa);
          setModalCierreAbierto(false);
        }}
      />

      {evidenciaAmpliada && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setEvidenciaAmpliada(null)}
        >
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-header">
              <strong>{evidenciaAmpliada.title}</strong>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setEvidenciaAmpliada(null)}
              >
                Cerrar ✕
              </button>
            </div>
            <img
              src={evidenciaAmpliada.src}
              alt={evidenciaAmpliada.title}
              className="lightbox-img"
            />
          </div>
        </div>
      )}
    </section>
  );
}
