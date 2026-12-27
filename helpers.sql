-- TEST SUPPORT ONLY. Load into a throw-away test database, never into production.
CREATE SCHEMA IF NOT EXISTS test_support;

CREATE OR REPLACE FUNCTION test_support.assert(p_cond boolean, p_msg text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: %', p_msg;
  END IF;
  RAISE NOTICE 'PASS: %', p_msg;
END $$;

-- Runs p_sql and requires it to fail with a message matching p_pattern.
CREATE OR REPLACE FUNCTION test_support.expect_error(p_label text, p_sql text, p_pattern text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ~ p_pattern THEN
      RAISE NOTICE 'PASS: % (rejected: %)', p_label, left(SQLERRM, 80);
      RETURN;
    END IF;
    RAISE EXCEPTION 'FAIL: % -- expected error ~ "%", got: %', p_label, p_pattern, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL: % -- statement unexpectedly succeeded', p_label;
END $$;

CREATE OR REPLACE FUNCTION test_support.mk_user(p_email text, p_role text) RETURNS uuid
LANGUAGE sql AS $$
  INSERT INTO users (email, full_name, password_hash, role_id)
  SELECT p_email, 'Test ' || p_email, 'not-a-real-hash', r.id FROM roles r WHERE r.code = p_role
  RETURNING id
$$;

-- creates a site and its petty cash account; returns the site id
CREATE OR REPLACE FUNCTION test_support.mk_site(p_code text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_site uuid;
BEGIN
  INSERT INTO sites (code, name_en, name_ar) VALUES (p_code, 'Site ' || p_code, 'موقع ' || p_code)
  RETURNING id INTO v_site;
  INSERT INTO petty_cash_accounts (site_id) VALUES (v_site);
  RETURN v_site;
END $$;

CREATE OR REPLACE FUNCTION test_support.account_of(p_site uuid) RETURNS uuid
LANGUAGE sql AS $$ SELECT id FROM petty_cash_accounts WHERE site_id = p_site $$;

CREATE OR REPLACE FUNCTION test_support.balance_of(p_site uuid) RETURNS numeric
LANGUAGE sql AS $$ SELECT balance_sar FROM v_account_balances WHERE site_id = p_site $$;

CREATE OR REPLACE FUNCTION test_support.mk_expense(
  p_user uuid, p_site uuid, p_amount numeric,
  p_vendor text DEFAULT 'Al Noor Trading Establishment',
  p_category text DEFAULT 'fuel',
  p_description text DEFAULT NULL,
  p_submit boolean DEFAULT true,
  p_assign boolean DEFAULT true,
  p_attach boolean DEFAULT true,
  p_date date DEFAULT current_date) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_vendor uuid; v_cat smallint; v_exp uuid;
BEGIN
  IF p_assign THEN
    INSERT INTO user_sites (user_id, site_id) VALUES (p_user, p_site) ON CONFLICT DO NOTHING;
  END IF;
  IF p_vendor IS NOT NULL THEN
    INSERT INTO vendors (display_name) VALUES (p_vendor)
    ON CONFLICT ON CONSTRAINT vendors_normalized_name_key DO UPDATE SET display_name = vendors.display_name
    RETURNING id INTO v_vendor;
  END IF;
  SELECT id INTO v_cat FROM expense_categories WHERE code = p_category;
  INSERT INTO expenses (submitted_by, site_id, category_id, vendor_id, amount, expense_date, description)
  VALUES (p_user, p_site, v_cat, v_vendor, p_amount, p_date, p_description)
  RETURNING id INTO v_exp;
  IF p_attach THEN
    INSERT INTO receipt_attachments
      (expense_id, storage_key, original_filename, mime_type, size_bytes, sha256, uploaded_by)
    VALUES (v_exp, 'test/' || gen_random_uuid(), 'r.jpg', 'image/jpeg', 1000,
            encode(digest(gen_random_uuid()::text, 'sha256'), 'hex'), p_user);
  END IF;
  IF p_submit THEN
    UPDATE expenses SET status = 'pending_approval', submitted_at = now() WHERE id = v_exp;
  END IF;
  RETURN v_exp;
END $$;
