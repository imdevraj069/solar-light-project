ALTER TABLE public.clusters
  ADD COLUMN IF NOT EXISTS heatmap_color TEXT;
