-- Cross-device Consignment Draft synchronization payload
ALTER TABLE public.consignments
  ADD COLUMN IF NOT EXISTS draft_payload JSONB;
