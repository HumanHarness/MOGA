-- Organizations pay for their seats before they work (hub/org-life.ts, docs/decisions/hub.md#lifecycle): a Test Mode
-- checkout may be for an organization's seats instead of a person's plan. org_id names the organization it pays for
-- (its owner is user_id), seats how many. Test-only, like the rest of billing_test_checkouts.
ALTER TABLE billing_test_checkouts ADD COLUMN org_id TEXT;
ALTER TABLE billing_test_checkouts ADD COLUMN seats INTEGER;
CREATE INDEX IF NOT EXISTS idx_billing_test_checkouts_org ON billing_test_checkouts (org_id, created_at DESC);
-- kind says what the checkout buys: subscription, change (a plan or seat change of origin_order_id), prepaid (months
-- paid once), upgrade (a higher plan for the rest of a prepaid period) or seats (more seats for the rest of one).
ALTER TABLE billing_test_checkouts ADD COLUMN kind TEXT;
ALTER TABLE billing_test_checkouts ADD COLUMN months INTEGER;
ALTER TABLE billing_test_checkouts ADD COLUMN origin_order_id TEXT;
