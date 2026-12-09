-- Altas de unidades y recursos independientes de la estación (revisión del proyecto).
-- Migración ADITIVA y RE-EJECUTABLE: no elimina tablas, columnas ni filas.
-- NO ejecutar `database/schema/01_crear_tablas.sql` sobre una base existente.
-- Aplica sobre la base que ya tiene 002-009. Una unidad o recurso puede crearse
-- primero y asignarse a una estación activa después desde la consulta.

-- La llave foránea permite NULL: solo se relaja NOT NULL, se conserva la integridad
-- referencial para los registros que sí tienen estación.
ALTER TABLE public.unidades
    ALTER COLUMN id_estacion DROP NOT NULL;

ALTER TABLE public.recursos
    ALTER COLUMN id_estacion DROP NOT NULL;
