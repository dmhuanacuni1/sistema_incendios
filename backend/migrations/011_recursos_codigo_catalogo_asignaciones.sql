-- Modelo de producción de activos: catálogo, código propio e historial de asignación.
-- Migración ADITIVA y RE-EJECUTABLE: no elimina tablas, columnas ni filas.
-- Aplica sobre la base que ya tiene 002-010. NO ejecutar 01_crear_tablas.sql.
--
-- Reglas que habilita:
--   * El nombre puede repetirse; la identidad es el código del objeto.
--   * El nombre visible se toma de un catálogo, no se teclea libre.
--   * Toda ubicación es una asignación con vigencia (fecha_desde / fecha_hasta).
--   * Los insumos se mueven por lotes con cantidad y movimiento auditado.

-- -----------------------------------------------------------------------------
-- Catálogo de nombres canónicos
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalogo_recursos (
    id_catalogo     SERIAL PRIMARY KEY,
    nombre_canonico VARCHAR(100) NOT NULL,
    tipo_recurso    VARCHAR(30) NOT NULL
        CHECK (tipo_recurso IN ('equipo', 'herramienta', 'insumo')),
    unidad_medida   VARCHAR(30),
    descripcion     TEXT,
    activo          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_catalogo_recursos_nombre_lower
    ON public.catalogo_recursos (lower(nombre_canonico));

-- Catálogo inicial: nombres canónicos known-good + los nombres ya registrados.
-- No renombra datos existentes; solo evita que se sigan creando variantes.
WITH candidatos AS (
    SELECT 'Manguera'::text AS nombre, 'herramienta'::text AS tipo_recurso, 'unidades'::text AS unidad_medida
    UNION ALL SELECT 'Motosierra Stihl MS 381', 'equipo', 'unidades'
    UNION ALL SELECT 'Mochila Aspersora 20L', 'equipo', 'unidades'
    UNION ALL SELECT 'Retardante Químico de Fuego', 'insumo', 'litros'
    UNION ALL SELECT 'Autobomba Pesada', 'equipo', 'unidades'
    UNION ALL SELECT 'Botiquín de Trauma Forestal', 'equipo', 'unidades'
    UNION ALL SELECT 'Rastrillo McLeod', 'herramienta', 'unidades'
    UNION ALL SELECT 'Pulaski (Hacha-Azadón)', 'herramienta', 'unidades'
    UNION ALL SELECT
        btrim(r.nombre),
        r.tipo_recurso,
        NULL
    FROM public.recursos r
), ordenados AS (
    SELECT
        c.nombre,
        c.tipo_recurso,
        c.unidad_medida,
        row_number() OVER (
            PARTITION BY lower(btrim(c.nombre))
            ORDER BY CASE WHEN c.unidad_medida IS NULL THEN 1 ELSE 0 END, c.nombre
        ) AS orden
    FROM candidatos c
)
INSERT INTO public.catalogo_recursos (nombre_canonico, tipo_recurso, unidad_medida)
SELECT o.nombre, o.tipo_recurso, o.unidad_medida
FROM ordenados o
WHERE o.orden = 1
  AND NOT EXISTS (
      SELECT 1
      FROM public.catalogo_recursos c
      WHERE lower(c.nombre_canonico) = lower(btrim(o.nombre))
  );

-- -----------------------------------------------------------------------------
-- Recursos: código único e id_catalogo (nombre desnormalizado solo para mostrar)
-- -----------------------------------------------------------------------------
ALTER TABLE public.recursos
    ADD COLUMN IF NOT EXISTS codigo VARCHAR(50),
    ADD COLUMN IF NOT EXISTS id_catalogo INT
        REFERENCES public.catalogo_recursos(id_catalogo) ON DELETE SET NULL;

-- Backfill de códigos: prefijo por tipo + id, sin tocar otros datos.
UPDATE public.recursos r
SET codigo = CASE r.tipo_recurso
        WHEN 'equipo' THEN 'EQU'
        WHEN 'herramienta' THEN 'HER'
        WHEN 'insumo' THEN 'INS'
        ELSE 'REC'
    END || '-' || lpad(r.id_recurso::text, 4, '0')
WHERE r.codigo IS NULL OR btrim(r.codigo) = '';

UPDATE public.recursos r
SET codigo = upper(btrim(r.codigo))
WHERE codigo IS DISTINCT FROM upper(btrim(codigo));

UPDATE public.recursos r
SET id_catalogo = c.id_catalogo
FROM public.catalogo_recursos c
WHERE r.id_catalogo IS NULL
  AND lower(btrim(r.nombre)) = lower(c.nombre_canonico);

DO $bloque$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'recursos'
          AND column_name = 'codigo' AND is_nullable = 'YES'
    ) THEN
        EXECUTE 'ALTER TABLE public.recursos ALTER COLUMN codigo SET NOT NULL';
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'recursos'
          AND column_name = 'id_catalogo' AND is_nullable = 'YES'
    ) THEN
        EXECUTE 'ALTER TABLE public.recursos ALTER COLUMN id_catalogo SET NOT NULL';
    END IF;
END
$bloque$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_recursos_codigo_lower
    ON public.recursos (lower(codigo));
CREATE INDEX IF NOT EXISTS idx_recursos_catalogo
    ON public.recursos (id_catalogo);

-- -----------------------------------------------------------------------------
-- Asignaciones con vigencia: una ubicación vigente por activo como máximo
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.asignaciones_activos (
    id_asignacion   BIGSERIAL PRIMARY KEY,
    categoria       VARCHAR(10) NOT NULL
        CHECK (categoria IN ('UNIDAD', 'RECURSO')),
    id_activo       INTEGER NOT NULL,
    id_estacion     INTEGER
        REFERENCES public.estaciones(id_estacion) ON DELETE SET NULL,
    fecha_desde     TIMESTAMPTZ NOT NULL DEFAULT now(),
    fecha_hasta     TIMESTAMPTZ,
    registrado_por  INTEGER
        REFERENCES public.personas(id_persona) ON DELETE SET NULL,
    motivo          TEXT,
    clave_operacion VARCHAR(100),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_asignaciones_vigencia
        CHECK (fecha_hasta IS NULL OR fecha_hasta > fecha_desde)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_asignaciones_activo_vigente
    ON public.asignaciones_activos (categoria, id_activo)
    WHERE fecha_hasta IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_asignaciones_clave_operacion
    ON public.asignaciones_activos (clave_operacion)
    WHERE clave_operacion IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_asignaciones_estacion
    ON public.asignaciones_activos (id_estacion, fecha_desde DESC);
CREATE INDEX IF NOT EXISTS idx_asignaciones_activo_historial
    ON public.asignaciones_activos (categoria, id_activo, fecha_desde DESC);

-- Backfill: la ubicación actual de cada activo pasa a ser su asignación vigente.
INSERT INTO public.asignaciones_activos
    (categoria, id_activo, id_estacion, fecha_desde, motivo)
SELECT
    'UNIDAD', u.id_unidad, u.id_estacion,
    COALESCE(u.created_at, now()), 'Backfill migración 011'
FROM public.unidades u
WHERE NOT EXISTS (
    SELECT 1 FROM public.asignaciones_activos a
    WHERE a.categoria = 'UNIDAD'
      AND a.id_activo = u.id_unidad
      AND a.fecha_hasta IS NULL
);

INSERT INTO public.asignaciones_activos
    (categoria, id_activo, id_estacion, fecha_desde, motivo)
SELECT
    'RECURSO', r.id_recurso, r.id_estacion,
    COALESCE(r.created_at, now()), 'Backfill migración 011'
FROM public.recursos r
WHERE NOT EXISTS (
    SELECT 1 FROM public.asignaciones_activos a
    WHERE a.categoria = 'RECURSO'
      AND a.id_activo = r.id_recurso
      AND a.fecha_hasta IS NULL
);

-- -----------------------------------------------------------------------------
-- Movimientos de inventario: traslados parciales, ajustes y bajas de lotes
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.movimientos_inventario (
    id_movimiento       BIGSERIAL PRIMARY KEY,
    id_recurso          INTEGER NOT NULL
        REFERENCES public.recursos(id_recurso) ON DELETE RESTRICT,
    tipo_movimiento     VARCHAR(20) NOT NULL
        CHECK (tipo_movimiento IN (
            'ASIGNACION', 'REASIGNACION', 'TRASLADO_PARCIAL',
            'AJUSTE', 'BAJA', 'ALTA'
        )),
    id_lote_origen      INTEGER REFERENCES public.recursos(id_recurso) ON DELETE SET NULL,
    id_lote_destino     INTEGER REFERENCES public.recursos(id_recurso) ON DELETE SET NULL,
    cantidad            INTEGER NOT NULL CHECK (cantidad > 0),
    id_estacion_origen  INTEGER
        REFERENCES public.estaciones(id_estacion) ON DELETE SET NULL,
    id_estacion_destino INTEGER
        REFERENCES public.estaciones(id_estacion) ON DELETE SET NULL,
    motivo              TEXT,
    registrado_por      INTEGER
        REFERENCES public.personas(id_persona) ON DELETE SET NULL,
    clave_operacion     VARCHAR(100),
    fecha_movimiento    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_movimientos_inventario_clave
    ON public.movimientos_inventario (clave_operacion)
    WHERE clave_operacion IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_movimientos_recurso
    ON public.movimientos_inventario (id_recurso, fecha_movimiento DESC);
CREATE INDEX IF NOT EXISTS idx_movimientos_lote_origen
    ON public.movimientos_inventario (id_lote_origen, fecha_movimiento DESC)
    WHERE id_lote_origen IS NOT NULL;
