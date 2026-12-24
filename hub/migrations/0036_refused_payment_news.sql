-- Verified payment news the Hub could not take (hub/billing-webhook.ts, hub/billing-review.ts, docs/decisions/hub.md#payment-review):
-- kept with outcome 'refused' and why, until a later delivery takes it or a person who runs the Hub settles it.
ALTER TABLE billing_test_events ADD COLUMN reason TEXT;
CREATE INDEX IF NOT EXISTS idx_billing_test_events_refused ON billing_test_events (received_at) WHERE outcome = 'refused';
