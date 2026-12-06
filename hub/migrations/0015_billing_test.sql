-- Waffo Pancake Test Mode personal billing (hub/billing.ts, docs/decisions/hub.md#billing-test):
-- server-side checkout bindings (orderMerchantExternalId / orderId -> Hub user id and mapped test product)
-- and verified webhook delivery inbox scoped by (mode, store_id, event_type, event_id).
-- Test-only tables: never touched unless WAFFO_TEST_MODE is enabled on the Hub.
CREATE TABLE IF NOT EXISTS billing_test_checkouts (
  external_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  env TEXT NOT NULL,
  store_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  interval TEXT NOT NULL,
  product_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  session_id TEXT NOT NULL,
  order_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  expires_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_billing_test_checkouts_user ON billing_test_checkouts (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS billing_test_events (
  mode TEXT NOT NULL,
  store_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_id TEXT NOT NULL,
  order_id TEXT,
  external_id TEXT,
  user_id TEXT,
  event_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  outcome TEXT NOT NULL,
  PRIMARY KEY (mode, store_id, event_type, event_id)
);
