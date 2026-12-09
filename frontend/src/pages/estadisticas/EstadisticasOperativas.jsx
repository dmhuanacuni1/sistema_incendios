import Icono from "../../components/layout/IconosVigia";

const ETIQUETAS = {
  ACTIVA: "Activa",
  INACTIVA: "Inactiva",
  DE_BAJA: "De baja",
  EN_OPERACION: "En operación",
  DISUELTA: "Disuelta",
  DISPONIBLE: "Disponible",
  EN_MISION: "En misión",
  MANTENIMIENTO: "Mantenimiento",
  SIN_ESTADO: "Sin estado",
  equipo: "Equipos",
  herramienta: "Herramientas",
  insumo: "Insumos",
};

const COLORES = {
  ACTIVA: "#16a34a",
  INACTIVA: "#64748b",
  DE_BAJA: "#963d3b",
  EN_OPERACION: "#16a34a",
  DISUELTA: "#963d3b",
  DISPONIBLE: "#16a34a",
  EN_MISION: "#e86a2a",
  MANTENIMIENTO: "#c48732",
};

function etiqueta(valor) {
  return ETIQUETAS[valor] || valor || "Sin datos";
}

function Tarjeta({
  titulo,
  valor,
  icono,
  descripcion,
  tono = "normal",
}) {
  return (
    <article className={`est-indicador est-indicador-${tono}`}>
      <div className="est-indicador-cabecera">
        <span className="est-indicador-icono">
          <Icono nombre={icono} tamano={22} />
        </span>

        <span className="est-indicador-titulo">
          {titulo}
        </span>
      </div>

      <strong className="est-indicador-valor">
        {valor}
      </strong>

      <small className="est-indicador-descripcion">
        {descripcion}
      </small>
    </article>
  );
}

function DistribucionEstados({ titulo, estados = {} }) {
  const elementos = Object.entries(estados);

  const total = elementos.reduce(
    (suma, [, cantidad]) => suma + cantidad,
    0
  );

  return (
    <article className="est-panel">
      <header className="est-panel-cabecera">
        <h3>{titulo}</h3>
        <p>Total registrado: {total}</p>
      </header>

      {total === 0 ? (
        <p className="est-op-vacio">
          No existen registros.
        </p>
      ) : (
        <div className="est-zonas-lista">
          {elementos.map(([estado, cantidad]) => {
            const porcentaje = cantidad / total * 100;

            return (
              <div className="est-zona-item" key={estado}>
                <div className="est-zona-cabecera">
                  <strong>{etiqueta(estado)}</strong>
                  <span>
                    {cantidad} ({porcentaje.toFixed(1)}%)
                  </span>
                </div>

                <div className="est-zona-pista">
                  <div
                    className="est-zona-barra"
                    style={{
                      width: `${porcentaje}%`,
                      backgroundColor:
                        COLORES[estado] || "#64748b",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

function GraficoEstaciones({ estaciones }) {
  const total = estaciones.total ?? 0;
  const activas = estaciones.activas ?? 0;

  const porcentaje =
    total > 0 ? activas / total * 100 : 0;

  const circunferencia = 2 * Math.PI * 45;

  let acumulado = 0;

  const estados = Object.entries(
    estaciones.por_estado || {}
  );

  return (
    <article className="est-panel">
      <header className="est-panel-cabecera">
        <h3>Estado de las estaciones</h3>
        <p>Distribución de estaciones registradas</p>
      </header>

      <div className="est-circular-contenedor">
        <svg
          viewBox="0 0 120 120"
          className="est-grafico-circular"
          role="img"
          aria-label={`${porcentaje.toFixed(1)}% de estaciones activas`}
        >
          <circle
            cx="60"
            cy="60"
            r="45"
            fill="none"
            stroke="#e5e7eb"
            strokeWidth="17"
          />

          {estados.map(([estado, cantidad]) => {
            const longitud =
              total > 0
                ? cantidad / total * circunferencia
                : 0;

            const desplazamiento = acumulado;
            acumulado += longitud;

            return (
              <circle
                key={estado}
                cx="60"
                cy="60"
                r="45"
                fill="none"
                stroke={COLORES[estado] || "#64748b"}
                strokeWidth="17"
                strokeDasharray={
                  `${longitud} ${circunferencia - longitud}`
                }
                strokeDashoffset={-desplazamiento}
                transform="rotate(-90 60 60)"
              />
            );
          })}

          <text
            x="60"
            y="58"
            textAnchor="middle"
            className="est-circular-total"
          >
            {total > 0 ? `${porcentaje.toFixed(0)}%` : "—"}
          </text>

          <text
            x="60"
            y="74"
            textAnchor="middle"
            className="est-circular-etiqueta"
          >
            Activas
          </text>
        </svg>

        <div className="est-leyenda">
          {estados.map(([estado, cantidad]) => (
            <div className="est-leyenda-item" key={estado}>
              <span
                className="est-leyenda-color"
                style={{
                  backgroundColor:
                    COLORES[estado] || "#64748b",
                }}
              />

              <span>{etiqueta(estado)}</span>

              <strong>{cantidad}</strong>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

function Tabla({ columnas, filas }) {
  return (
    <div className="est-op-tabla-contenedor">
      <table className="est-op-tabla">
        <thead>
          <tr>
            {columnas.map((columna) => (
              <th key={columna} scope="col">
                {columna}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {filas.length === 0 ? (
            <tr>
              <td
                colSpan={columnas.length}
                className="est-op-vacio"
              >
                No existen registros.
              </td>
            </tr>
          ) : (
            filas.map((fila, indice) => (
              <tr key={indice}>
                {fila.map((celda, posicion) => (
                  <td key={posicion}>{celda}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function Estado({ valor }) {
  return (
    <span
      className="est-op-estado"
      style={{
        color: COLORES[valor] || "#64748b",
      }}
    >
      {etiqueta(valor)}
    </span>
  );
}

function DetalleRecursos({ recursos = [] }) {
  return (
    <Tabla
      columnas={[
        "Tipo de recurso",
        "Estado",
        "Registros",
        "Cantidad registrada",
      ]}
      filas={recursos.map((recurso) => [
        etiqueta(recurso.tipo_recurso),
        <Estado valor={recurso.estado} />,
        recurso.total_registros,
        recurso.cantidad,
      ])}
    />
  );
}

export default function EstadisticasOperativas({ datos }) {
  const operativas = datos?.operativas;

  // Compatibilidad con informes anteriores.
  if (!operativas) {
    return null;
  }

  const estaciones = operativas.estaciones || {};
  const brigadas = operativas.brigadas || {};
  const unidades = operativas.unidades || {};
  const recursos = operativas.recursos || {};
  const porEstacion = operativas.por_estacion || [];
  const atencion = operativas.atencion_incidentes || {};

  const indicadores = [
    {
      titulo: "Estaciones registradas",
      valor: estaciones.total ?? 0,
      icono: "capas",
      descripcion: "Total de estaciones del sistema",
    },
    {
      titulo: "Estaciones activas",
      valor: estaciones.activas ?? 0,
      icono: "check",
      descripcion: "Estaciones con estado activo",
    },
    {
      titulo: "Estaciones no activas",
      valor: estaciones.no_activas ?? 0,
      icono: "alerta",
      tono: "critico",
      descripcion: "Estaciones con estado distinto de activa",
    },
    {
      titulo: "Brigadas registradas",
      valor: brigadas.total ?? 0,
      icono: "escudo",
      descripcion: "Total de brigadas registradas",
    },
    {
      titulo: "Brigadas en operación",
      valor: brigadas.por_estado?.EN_OPERACION ?? 0,
      icono: "check",
      descripcion: "Brigadas con estado en operación",
    },
    {
      titulo: "Unidades registradas",
      valor: unidades.total ?? 0,
      icono: "capas",
      descripcion: "Total de unidades registradas",
    },
    {
      titulo: "Unidades disponibles",
      valor: unidades.por_estado?.DISPONIBLE ?? 0,
      icono: "check",
      descripcion: "Unidades con estado disponible",
    },
    {
      titulo: "Registros de recursos",
      valor: recursos.total_registros ?? 0,
      icono: "capas",
      tono: "fuego",
      descripcion: "Registros de equipos, herramientas e insumos",
    },
  ];

  const fechaConsulta = operativas.fecha_consulta
    ? new Date(operativas.fecha_consulta).toLocaleString(
        "es-BO",
        { timeZone: "America/La_Paz" }
      )
    : "Sin datos";

  return (
    <section className="est-operativas">
      <header className="est-seccion-cabecera">
        <h2>Estadísticas operativas</h2>

        <p>
          Estado de las estaciones, brigadas, unidades
          y recursos al momento de la consulta.
        </p>

        <p>Fecha de consulta: {fechaConsulta}</p>
      </header>

      <div className="est-panel est-aviso">
        El inventario y los estados registrados no
        dependen de los filtros de incidentes.
        La sección de atención sí respeta dichos filtros.
      </div>

      {/* Indicadores generales */}

      <div className="est-indicadores-rejilla">
        {indicadores.map((indicador) => (
          <Tarjeta
            key={indicador.titulo}
            {...indicador}
          />
        ))}
      </div>

      {/* Graficos operativos */}

      <div className="est-graficos-rejilla">
        <GraficoEstaciones estaciones={estaciones} />

        <DistribucionEstados
          titulo="Estado de las brigadas"
          estados={brigadas.por_estado}
        />

        <DistribucionEstados
          titulo="Estado de las unidades"
          estados={unidades.por_estado}
        />

        <DistribucionEstados
          titulo="Estado de los registros de recursos"
          estados={recursos.por_estado}
        />
      </div>

      {/* Inventario general */}

      <article className="est-panel">
        <header className="est-panel-cabecera">
          <h3>Inventario de recursos</h3>

          <p>
            Distribución por tipo y estado registrado.
          </p>
        </header>

        <DetalleRecursos recursos={recursos.detalle} />

        <p className="est-op-nota">
          Las cantidades corresponden al inventario
          registrado y pueden representar diferentes
          unidades de medida. No representan consumo
          durante los incendios.
        </p>
      </article>

      {/* Resumen por estacion */}

      <article className="est-panel">
        <header className="est-panel-cabecera">
          <h3>Resumen por estación</h3>

          <p>
            Brigadas, unidades y registros de recursos
            asociados a cada estación.
          </p>
        </header>

        <Tabla
          columnas={[
            "Estación",
            "Estado",
            "Brigadas",
            "Unidades",
            "Registros de recursos",
          ]}
          filas={porEstacion.map((estacion) => [
            estacion.nombre,
            <Estado valor={estacion.estado} />,
            estacion.brigadas?.total ?? 0,
            estacion.unidades?.total ?? 0,
            estacion.recursos?.total_registros ?? 0,
          ])}
        />
      </article>

      {/* Detalle desplegable por estacion */}

      <article className="est-panel">
        <header className="est-panel-cabecera">
          <h3>Detalle operativo por estación</h3>

          <p>
            Selecciona una estación para consultar
            sus recursos y estados registrados.
          </p>
        </header>

        <div className="est-op-estaciones">
          {porEstacion.length === 0 && (
            <p className="est-op-vacio">
              No existen estaciones registradas.
            </p>
          )}

          {porEstacion.map((estacion) => (
            <details
              key={estacion.id_estacion}
              className="est-op-estacion"
            >
              <summary>
                <strong>{estacion.nombre}</strong>
                <Estado valor={estacion.estado} />
              </summary>

              <div className="est-op-estacion-contenido">
                {estacion.estado !== "ACTIVA" && (
                  <div className="est-aviso">
                    Esta estación no se encuentra activa.
                    Sus recursos se muestran únicamente
                    según el inventario registrado.
                  </div>
                )}

                <div className="est-graficos-rejilla">
                  <DistribucionEstados
                    titulo="Brigadas"
                    estados={estacion.brigadas?.por_estado}
                  />

                  <DistribucionEstados
                    titulo="Unidades"
                    estados={estacion.unidades?.por_estado}
                  />
                </div>

                <h4>Recursos asignados a la estación</h4>

                <DetalleRecursos
                  recursos={estacion.recursos?.detalle}
                />
              </div>
            </details>
          ))}
        </div>
      </article>

      {/* Atencion de incidentes */}

      <header className="est-seccion-cabecera">
        <h2>Atención de incidentes</h2>

        <p>
          Estaciones y brigadas vinculadas a los
          incidentes que cumplen los filtros seleccionados.
        </p>
      </header>

      <div className="est-indicadores-rejilla">
        <Tarjeta
          titulo="Estaciones participantes"
          valor={atencion.estaciones_participantes ?? 0}
          icono="capas"
          descripcion="Estaciones vinculadas a los incidentes"
          tono="fuego"
        />

        <Tarjeta
          titulo="Brigadas vinculadas"
          valor={atencion.brigadas_vinculadas ?? 0}
          icono="escudo"
          descripcion="Brigadas asignadas a los incidentes"
        />
      </div>

      <article className="est-panel">
        <header className="est-panel-cabecera">
          <h3>Incidentes atendidos por estación</h3>
        </header>

        <Tabla
          columnas={[
            "Estación",
            "Estado registrado",
            "Incidentes atendidos",
          ]}
          filas={(atencion.por_estacion || []).map(
            (estacion) => [
              estacion.nombre,
              <Estado valor={estacion.estado_actual} />,
              estacion.incidentes_atendidos,
            ]
          )}
        />

        <p className="est-op-nota">
          Un incidente puede estar vinculado a más
          de una estación.
        </p>
      </article>

      <article className="est-panel">
        <header className="est-panel-cabecera">
          <h3>Incidentes asignados por brigada</h3>
        </header>

        <Tabla
          columnas={[
            "Brigada",
            "Estado registrado",
            "Incidentes asignados",
          ]}
          filas={(atencion.por_brigada || []).map(
            (brigada) => [
              brigada.nombre,
              <Estado valor={brigada.estado_actual} />,
              brigada.incidentes_asignados,
            ]
          )}
        />
      </article>

      {atencion.recursos_por_incidente_disponibles === false && (
        <div className="est-panel est-aviso">
          <strong>
            Disponibilidad de información sobre recursos utilizados
          </strong>

          <p>{atencion.observacion}</p>
        </div>
      )}
    </section>
  );
}