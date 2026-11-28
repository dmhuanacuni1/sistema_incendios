-- Detalle operativo de estaciones, unidades y recursos (revisión del proyecto).
-- Migración ADITIVA y RE-EJECUTABLE: no elimina tablas, columnas ni filas.
-- NO ejecutar `database/schema/01_crear_tablas.sql` sobre una base existente.
-- Aplica sobre la base que ya tiene 002-008. Los estados de unidades se mantienen
-- dentro del CHECK original: una unidad dada de baja queda FUERA_DE_SERVICIO y
-- se distingue por `fecha_baja` / `tipo_baja` / `justificativo_baja`.

-- -----------------------------------------------------------------------------
-- Estaciones: tres teléfonos, responsables, coordenadas exactas, sector y baja
-- -----------------------------------------------------------------------------
ALTER TABLE public.estaciones
    ADD COLUMN IF NOT EXISTS telefono2 VARCHAR(20),
    ADD COLUMN IF NOT EXISTS telefono3 VARCHAR(20),
    ADD COLUMN IF NOT EXISTS responsable VARCHAR(100),
    ADD COLUMN IF NOT EXISTS id_operador INT REFERENCES public.personas(id_persona) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS id_bombero INT REFERENCES public.personas(id_persona) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS latitud DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS longitud DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS sector VARCHAR(100),
    ADD COLUMN IF NOT EXISTS sector_anterior VARCHAR(100),
    ADD COLUMN IF NOT EXISTS justificativo_baja TEXT,
    ADD COLUMN IF NOT EXISTS tipo_baja VARCHAR(20),
    ADD COLUMN IF NOT EXISTS fecha_reactivacion DATE;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.estaciones'::regclass
           AND conname = 'chk_estaciones_tipo_baja'
    ) THEN
        ALTER TABLE public.estaciones
            ADD CONSTRAINT chk_estaciones_tipo_baja
            CHECK (tipo_baja IS NULL OR tipo_baja IN ('TEMPORAL', 'PERMANENTE'));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.estaciones'::regclass
           AND conname = 'chk_estaciones_coordenadas'
    ) THEN
        ALTER TABLE public.estaciones
            ADD CONSTRAINT chk_estaciones_coordenadas
            CHECK (
                (latitud IS NULL AND longitud IS NULL)
                OR (latitud BETWEEN -90 AND 90 AND longitud BETWEEN -180 AND 180)
            );
    END IF;
END $$;

-- El nombre de una estación no se repite (comparación sin distinción de mayúsculas).
-- Si hubiera filas repetidas antes de la migración se avisa y se mantiene la
-- validación en la capa de servicio; el índice se crea cuando no hay duplicados.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.estaciones GROUP BY lower(nombre) HAVING count(*) > 1
    ) THEN
        RAISE NOTICE 'Hay estaciones con nombre repetido: normalízalas antes de exigir el índice único';
    ELSE
        CREATE UNIQUE INDEX IF NOT EXISTS uq_estaciones_nombre_lower
            ON public.estaciones (lower(nombre));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_estaciones_coordenadas
    ON public.estaciones (latitud, longitud);

-- -----------------------------------------------------------------------------
-- Unidades: descripción, unidad de medida, baja con justificativo y fechas
-- -----------------------------------------------------------------------------
ALTER TABLE public.unidades
    ADD COLUMN IF NOT EXISTS descripcion TEXT,
    ADD COLUMN IF NOT EXISTS unidad_medida VARCHAR(30),
    ADD COLUMN IF NOT EXISTS justificativo_baja TEXT,
    ADD COLUMN IF NOT EXISTS tipo_baja VARCHAR(20),
    ADD COLUMN IF NOT EXISTS fecha_baja TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS fecha_reactivacion DATE,
    ADD COLUMN IF NOT EXISTS id_estacion_reasignada INT
        REFERENCES public.estaciones(id_estacion) ON DELETE SET NULL;

-- -----------------------------------------------------------------------------
-- Recursos: descripción, unidad de medida y baja con justificativo y fechas
-- -----------------------------------------------------------------------------
ALTER TABLE public.recursos
    ADD COLUMN IF NOT EXISTS descripcion TEXT,
    ADD COLUMN IF NOT EXISTS unidad_medida VARCHAR(30),
    ADD COLUMN IF NOT EXISTS justificativo_baja TEXT,
    ADD COLUMN IF NOT EXISTS tipo_baja VARCHAR(20),
    ADD COLUMN IF NOT EXISTS fecha_baja TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS fecha_reactivacion DATE,
    ADD COLUMN IF NOT EXISTS id_estacion_reasignada INT
        REFERENCES public.estaciones(id_estacion) ON DELETE SET NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.unidades'::regclass
           AND conname = 'chk_unidades_tipo_baja'
    ) THEN
        ALTER TABLE public.unidades
            ADD CONSTRAINT chk_unidades_tipo_baja
            CHECK (tipo_baja IS NULL OR tipo_baja IN ('TEMPORAL', 'PERMANENTE'));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.recursos'::regclass
           AND conname = 'chk_recursos_tipo_baja'
    ) THEN
        ALTER TABLE public.recursos
            ADD CONSTRAINT chk_recursos_tipo_baja
            CHECK (tipo_baja IS NULL OR tipo_baja IN ('TEMPORAL', 'PERMANENTE'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_unidades_baja ON public.unidades (fecha_baja);
CREATE INDEX IF NOT EXISTS idx_recursos_baja ON public.recursos (fecha_baja);

-- -----------------------------------------------------------------------------
-- Trazabilidad: histórico de bajas y sector al que se movió una estación de baja
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.historial_bajas (
    id_historial BIGSERIAL PRIMARY KEY,
    categoria VARCHAR(20) NOT NULL CHECK (categoria IN ('ESTACION', 'UNIDAD', 'RECURSO')),
    id_registro INT NOT NULL,
    nombre TEXT NOT NULL,
    id_estacion INT REFERENCES public.estaciones(id_estacion) ON DELETE SET NULL,
    motivo TEXT,
    justificativo TEXT NOT NULL,
    tipo_baja VARCHAR(20) NOT NULL CHECK (tipo_baja IN ('TEMPORAL', 'PERMANENTE')),
    fecha_desde TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    fecha_hasta DATE,
    fecha_reactivacion TIMESTAMPTZ,
    registrado_por INT REFERENCES public.personas(id_persona) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.movimientos_sector (
    id_movimiento BIGSERIAL PRIMARY KEY,
    id_estacion INT NOT NULL REFERENCES public.estaciones(id_estacion) ON DELETE CASCADE,
    sector_anterior VARCHAR(100),
    sector_nuevo VARCHAR(100) NOT NULL,
    justificativo TEXT NOT NULL,
    fecha_movimiento TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    registrado_por INT REFERENCES public.personas(id_persona) ON DELETE SET NULL
);

-- -----------------------------------------------------------------------------
-- Registro de llamadas: tres teléfonos, a quién se llama y quién está a cargo
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.llamadas_estacion (
    id_llamada BIGSERIAL PRIMARY KEY,
    id_estacion INT NOT NULL REFERENCES public.estaciones(id_estacion) ON DELETE CASCADE,
    fecha_hora TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    telefono VARCHAR(20) NOT NULL,
    destinatario VARCHAR(100) NOT NULL,
    motivo VARCHAR(255),
    responsable VARCHAR(100),
    operador VARCHAR(100),
    bombero VARCHAR(100),
    resultado VARCHAR(50) NOT NULL DEFAULT 'CONTACTADO'
        CHECK (resultado IN ('CONTACTADO', 'SIN_RESPUESTA', 'OCUPADO', 'DERIVADO')),
    registrado_por INT REFERENCES public.personas(id_persona) ON DELETE SET NULL
);

-- -----------------------------------------------------------------------------
-- Atención de incidentes por estación y flujo de alertas con brigadas y zonas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.estacion_incidentes (
    id_estacion INT NOT NULL REFERENCES public.estaciones(id_estacion) ON DELETE CASCADE,
    id_incidente INT NOT NULL REFERENCES public.incidentes(id_incidente) ON DELETE CASCADE,
    fecha_atencion TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    rol VARCHAR(50),
    observaciones TEXT,
    PRIMARY KEY (id_estacion, id_incidente)
);

CREATE TABLE IF NOT EXISTS public.alerta_brigadas (
    id_alerta INT NOT NULL REFERENCES public.alertas(id_alerta) ON DELETE CASCADE,
    id_brigada INT NOT NULL REFERENCES public.brigadas(id_brigada) ON DELETE CASCADE,
    fecha_vinculacion TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id_alerta, id_brigada)
);

CREATE TABLE IF NOT EXISTS public.alerta_zonas (
    id_alerta INT NOT NULL REFERENCES public.alertas(id_alerta) ON DELETE CASCADE,
    id_zona INT NOT NULL REFERENCES public.zonas_riesgo(id_zona) ON DELETE CASCADE,
    fecha_vinculacion TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id_alerta, id_zona)
);

CREATE INDEX IF NOT EXISTS idx_historial_bajas_categoria
    ON public.historial_bajas (categoria, fecha_desde DESC);
CREATE INDEX IF NOT EXISTS idx_llamadas_estacion
    ON public.llamadas_estacion (id_estacion, fecha_hora DESC);
