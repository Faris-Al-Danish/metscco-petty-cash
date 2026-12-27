-- =====================================================================
-- Application database role (least privilege)
--
-- Usage (password comes from the operator / secret manager, never from git):
--   psql -v ON_ERROR_STOP=1 -v app_password="'<secret>'" -f roles.sql
--
-- The app role can NOT write to ledger_transactions, cash_allocations,
-- replenishments or approval_records directly. Money only moves through
-- the SECURITY DEFINER fn_* functions. It cannot update or delete audit rows.
-- =====================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'petty_app') THEN
    CREATE ROLE petty_app NOLOGIN;
  END IF;
END $$;

ALTER ROLE petty_app LOGIN PASSWORD :'app_password';

GRANT USAGE ON SCHEMA public TO petty_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO petty_app;

GRANT INSERT, UPDATE ON
  users, sites, expense_categories, vendors, petty_cash_accounts,
  expenses, receipt_attachments, ai_extractions, duplicate_flags,
  auth_sessions, user_sites
TO petty_app;
GRANT DELETE ON auth_sessions, user_sites TO petty_app;
GRANT INSERT ON audit_logs TO petty_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO petty_app;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON
  ledger_transactions, cash_allocations, replenishments, approval_records
FROM petty_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM petty_app;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'fn\_%'
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO petty_app', r.sig);
  END LOOP;
END $$;
