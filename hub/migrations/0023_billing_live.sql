-- Waffo Pancake live personal billing (hub/billing-live.ts, docs/decisions/hub.md#billing-live): the server-side
-- checkout binding (orderMerchantExternalId / orderId -> Hub user id and mapped live product) and the verified webhook
-- delivery inbox, scoped by (mode, store_id, event_type, event_id). Apart from the Test Mode tables (0018): a test
-- order can never be read as a live one. env says which Waffo environment the Hub's live config points at (prod; test
-- on UAT, which rehearses the live flow against Waffo Test Mode).
CREATE TABLE IF NOT EXISTS billing_live_checkouts (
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
CREATE INDEX IF NOT EXISTS idx_billing_live_checkouts_user ON billing_live_checkouts (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS billing_live_events (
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
