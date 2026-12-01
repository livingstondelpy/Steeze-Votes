-- Add covering indexes for foreign keys reported by the Supabase performance advisor.
-- These are additive and do not alter application data or constraints.
CREATE INDEX IF NOT EXISTS idx_anomalies_nominee_id
  ON public.anomalies (nominee_id);
CREATE INDEX IF NOT EXISTS idx_anomalies_reviewed_by
  ON public.anomalies (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_anomalies_transaction_id
  ON public.anomalies (transaction_id);
CREATE INDEX IF NOT EXISTS idx_free_vote_records_nominee_id
  ON public.free_vote_records (nominee_id);
CREATE INDEX IF NOT EXISTS idx_payout_requests_authorized_by
  ON public.payout_requests (authorized_by);
CREATE INDEX IF NOT EXISTS idx_platform_settings_updated_by
  ON public.platform_settings (updated_by);
