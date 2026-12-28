-- Dynamic project-wise pre-dispatch photo checklist.
-- Default is [] (blank, NOT mandatory) for every project unless Admin adds items.
-- Seeds the existing 4 Aurangabad/ONGC items ONLY on project code 'AUR-PRJCT'.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS dispatch_checklist_config JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.projects
SET dispatch_checklist_config = '[
  {"key":"sticker_50ah","label":"The 50Ah sticker must be on each box.","required":true},
  {"key":"battery_stuck","label":"The battery should be stuck in the box and should not be taken out easily.","required":true},
  {"key":"battery_face_upside","label":"The battery face must be upside while loading.","required":true},
  {"key":"branding_ongc_sunboard","label":"The branding plate should mention ONGC and the Sunboard material.","required":true}
]'::jsonb
WHERE code = 'AUR-PRJCT'
  AND (dispatch_checklist_config IS NULL OR jsonb_array_length(dispatch_checklist_config) = 0);
