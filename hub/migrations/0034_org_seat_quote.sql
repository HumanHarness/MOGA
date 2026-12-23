-- A prorated purchase is for the difference on one specific paid period.
ALTER TABLE billing_test_checkouts ADD COLUMN seat_base INTEGER;
ALTER TABLE billing_test_checkouts ADD COLUMN seat_end TEXT;
