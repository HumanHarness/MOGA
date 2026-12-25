-- What waits for a person who runs the Hub (hub/billing-review.ts, docs/decisions/hub.md#payment-review): verified
-- payment news the Hub could not take (outcome 'refused'), or took and a person should look at ('look'), and why, until
-- a later delivery takes it or someone settles it.
ALTER TABLE billing_test_events ADD COLUMN reason TEXT;
CREATE INDEX IF NOT EXISTS idx_billing_test_events_waiting ON billing_test_events (received_at) WHERE outcome IN ('refused', 'look');
-- What an organization's checkout quoted, in dollars as Waffo writes them ("12.00"): the price of a period or of a
-- one-time order, and what a change of seats charges at once. None on a checkout from before this.
ALTER TABLE billing_test_checkouts ADD COLUMN price TEXT;
ALTER TABLE billing_test_checkouts ADD COLUMN change_price TEXT;
