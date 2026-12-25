-- 1. Align surveys table with Admin Panel UI
ALTER TABLE public.surveys
  ADD COLUMN IF NOT EXISTS site_name TEXT;

-- 2. Stop silently defaulting missing wattage to '30W'
ALTER TABLE public.surveys
  ALTER COLUMN recommended_wattage SET DEFAULT 'Others';
