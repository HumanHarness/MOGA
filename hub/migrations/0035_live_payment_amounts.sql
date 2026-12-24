-- What a live subscription was quoted and what each of its payments took (hub/billing-amount.ts,
-- docs/decisions/hub.md#billing-live). Amounts are in dollars, as Waffo writes them ("6.00").
-- price: what the checkout quoted per period. The checkouts opened before this were quoted these prices, the only ones
-- there had been; a Dodo Payments checkout keeps none.
ALTER TABLE billing_live_checkouts ADD COLUMN price TEXT;
UPDATE billing_live_checkouts SET price = CASE plan || '_' || interval
  WHEN 'plus_monthly' THEN '6.00'
  WHEN 'plus_yearly' THEN '60.00'
  WHEN 'pro_monthly' THEN '12.00'
  WHEN 'pro_yearly' THEN '120.00'
  WHEN 'studio_monthly' THEN '24.00'
  WHEN 'studio_yearly' THEN '240.00'
END WHERE env IN ('prod', 'test');
-- of a payment event: MOGA's price, what Waffo expected to charge (tax and discount counted), what it charged
ALTER TABLE billing_live_events ADD COLUMN price TEXT;
ALTER TABLE billing_live_events ADD COLUMN expected TEXT;
ALTER TABLE billing_live_events ADD COLUMN charged TEXT;
