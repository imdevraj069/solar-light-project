-- Optional Warehouse Location on projects and Drop Location on clusters
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS warehouse_name TEXT,
  ADD COLUMN IF NOT EXISTS warehouse_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS warehouse_longitude DOUBLE PRECISION;

ALTER TABLE public.clusters
  ADD COLUMN IF NOT EXISTS drop_location_name TEXT,
  ADD COLUMN IF NOT EXISTS drop_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS drop_longitude DOUBLE PRECISION;
