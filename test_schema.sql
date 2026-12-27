-- Database-level tests. Run via db/tests/run_db_tests.sh (needs schema.sql + helpers.sql loaded).
-- Every line printed as "PASS:" is an assertion that actually executed; any failure aborts.
\set ON_ERROR_STOP on
\set QUIET on
SET client_min_messages = notice;

-- ---------- fixtures ----------
SELECT test_support.mk_user('gm@test.local', 'general_manager') AS gm \gset
SELECT test_support.mk_user('u1@test.local', 'site_user')       AS u1 \gset
SELECT test_support.mk_user('u2@test.local', 'site_user')       AS u2 \gset
SELECT test_support.mk_site('RYD') AS ryd \gset
SELECT test_support.mk_site('MED') AS med \gset
SELECT test_support.mk_site('DEC') AS dec \gset
SELECT test_support.account_of(:'ryd') AS a_ryd \gset
SELECT test_support.account_of(:'med') AS a_med \gset
SELECT test_support.account_of(:'dec') AS a_dec \gset

\echo '== vendors =='
SELECT test_support.expect_error('vendor "Unknown" rejected',
  $$INSERT INTO vendors(display_name) VALUES ('Unknown')$$, 'vendor_name_not_placeholder');
SELECT test_support.expect_error('vendor "غير معروف" rejected',
  $$INSERT INTO vendors(display_name) VALUES ('غير معروف')$$, 'vendor_name_not_placeholder');
SELECT test_support.expect_error('vendor "N/A" rejected',
  $$INSERT INTO vendors(display_name) VALUES ('N/A')$$, 'vendor_name_not_placeholder');
SELECT test_support.expect_error('vendor "-" rejected',
  $$INSERT INTO vendors(display_name) VALUES ('-')$$, 'vendor_name_not_placeholder');
SELECT test_support.expect_error('blank vendor rejected',
  $$INSERT INTO vendors(display_name) VALUES ('   ')$$, 'vendor_name_not_placeholder');
INSERT INTO vendors(display_name) VALUES ('Al Noor Trading Establishment');
SELECT test_support.expect_error('duplicate vendor (case/space variants) rejected',
  $$INSERT INTO vendors(display_name) VALUES ('AL NOOR   trading establishment')$$, 'vendors_normalized_name_key');
INSERT INTO vendors(display_name) VALUES ('أحمد للتجارة');
SELECT test_support.expect_error('duplicate Arabic vendor (alef variant) rejected',
  $$INSERT INTO vendors(display_name) VALUES ('احمد للتجارة')$$, 'vendors_normalized_name_key');

\echo '== expense submission rules =='
SELECT test_support.expect_error('negative amount rejected',
  format($$INSERT INTO expenses(submitted_by, site_id, amount) VALUES (%L, %L, -5)$$, :'u1', :'ryd'),
  'violates check constraint');
SELECT test_support.expect_error('cannot insert directly as pending_approval',
  format($$INSERT INTO expenses(submitted_by, site_id, status) VALUES (%L, %L, 'pending_approval')$$, :'u1', :'ryd'),
  'INVALID_INITIAL_STATUS');
SELECT test_support.expect_error('submit without vendor rejected',
  format($$SELECT test_support.mk_expense(%L, %L, 50, p_vendor => NULL)$$, :'u1', :'ryd'),
  'SUBMISSION_INCOMPLETE');
SELECT test_support.expect_error('category Other without description rejected',
  format($$SELECT test_support.mk_expense(%L, %L, 50, p_category => 'other')$$, :'u1', :'ryd'),
  'OTHER_REQUIRES_DESCRIPTION');
SELECT test_support.assert(
  test_support.mk_expense(:'u1', :'ryd', 50, p_category => 'other',
    p_description => 'Purchase of electrical tools for Madinah Factory') IS NOT NULL,
  'category Other with vendor + description accepted');
SELECT test_support.expect_error('user not assigned to charged site rejected',
  format($$SELECT test_support.mk_expense(%L, %L, 50, p_assign => false)$$, :'u2', :'med'),
  'SITE_NOT_AUTHORIZED');
SELECT test_support.expect_error('submit without receipt file rejected',
  format($$SELECT test_support.mk_expense(%L, %L, 50, p_attach => false)$$, :'u1', :'ryd'),
  'ATTACHMENT_REQUIRED');
SELECT test_support.expect_error('future receipt date rejected',
  format($$SELECT test_support.mk_expense(%L, %L, 50, p_date => current_date + 10)$$, :'u1', :'ryd'),
  'FUTURE_DATE');
UPDATE sites SET is_active = false WHERE id = :'med';
SELECT test_support.expect_error('inactive site rejected',
  format($$SELECT test_support.mk_expense(%L, %L, 50)$$, :'u1', :'med'), 'SITE_INACTIVE');
UPDATE sites SET is_active = true WHERE id = :'med';
SELECT test_support.assert(
  test_support.mk_expense(:'u1', :'med', 50) IS NOT NULL,
  'cross-site charge accepted: Riyadh-based user charges Madinah (assigned site)');

\echo '== funding and idempotency =='
SELECT test_support.expect_error('non-GM cannot fund',
  format($$SELECT fn_post_cash_movement(%L, 'initial', 1000, %L, 'key-nongm-0001')$$, :'a_ryd', :'u1'), 'FORBIDDEN');
SELECT test_support.expect_error('amount with 3 decimals rejected',
  format($$SELECT fn_post_cash_movement(%L, 'initial', 10.001, %L, 'key-dec3-00001')$$, :'a_ryd', :'gm'), 'INVALID_AMOUNT');
SELECT test_support.expect_error('zero amount rejected',
  format($$SELECT fn_post_cash_movement(%L, 'initial', 0, %L, 'key-zero-00001')$$, :'a_ryd', :'gm'), 'INVALID_AMOUNT');
SELECT fn_post_cash_movement(:'a_ryd', 'initial', 1000, :'gm', 'key-init-ryd-01', NULL, 'opening cash') AS led1 \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1000.00, 'initial allocation credited: balance = 1000.00');
SELECT test_support.assert(fn_post_cash_movement(:'a_ryd', 'initial', 1000, :'gm', 'key-init-ryd-01') = :led1,
  'replaying the same idempotency key returns the same ledger row');
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1000.00, 'replay did not double-count the allocation');
SELECT test_support.expect_error('second initial allocation rejected',
  format($$SELECT fn_post_cash_movement(%L, 'initial', 500, %L, 'key-init-ryd-02')$$, :'a_ryd', :'gm'),
  'INITIAL_ALLOCATION_EXISTS');
SELECT test_support.expect_error('idempotency key reused with different amount rejected',
  format($$SELECT fn_post_cash_movement(%L, 'initial', 999, %L, 'key-init-ryd-01')$$, :'a_ryd', :'gm'),
  'IDEMPOTENCY_KEY_REUSED');
SELECT fn_post_cash_movement(:'a_ryd', 'replenishment', 500, :'gm', 'key-repl-ryd-01', 'TRX-2026-001') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1500.00, 'replenishment credited: balance = 1500.00');
SELECT test_support.expect_error('same bank transfer reference cannot be counted twice',
  format($$SELECT fn_post_cash_movement(%L, 'replenishment', 500, %L, 'key-repl-ryd-02', 'trx-2026-001')$$, :'a_ryd', :'gm'),
  'ux_replenishments_account_reference');
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1500.00, 'failed duplicate replenishment left balance unchanged');
SELECT test_support.expect_error('adjustment without reason rejected',
  format($$SELECT fn_post_adjustment(%L, -10, '', %L, 'key-adj-000001')$$, :'a_ryd', :'gm'), 'REASON_REQUIRED');
SELECT fn_post_adjustment(:'a_ryd', -100.25, 'Cash count shortage found in monthly count', :'gm', 'key-adj-000002') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1399.75, 'documented adjustment applied: balance = 1399.75');
SELECT fn_post_adjustment(:'a_ryd', 100.25, 'Shortage located and returned to the box', :'gm', 'key-adj-000003') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1500.00, 'compensating adjustment restores balance = 1500.00');

\echo '== approval flow =='
SELECT test_support.mk_expense(:'u1', :'ryd', 100.10) AS e1 \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1500.00, 'pending expense does not change the balance');
SELECT test_support.assert(
  (SELECT pending_amount_sar FROM v_site_pending_commitments WHERE site_id = :'ryd') >= 100.10,
  'pending commitments reported separately');
SELECT version AS v_before FROM expenses WHERE id = :'e1' \gset
SELECT test_support.expect_error('stale version rejected',
  format($$SELECT fn_approve_expense(%L, %L, p_expected_version => 999)$$, :'e1', :'gm'), 'STALE_VERSION');
SELECT test_support.expect_error('non-GM cannot approve',
  format($$SELECT fn_approve_expense(%L, %L)$$, :'e1', :'u1'), 'FORBIDDEN');
SELECT fn_approve_expense(:'e1', :'gm', :v_before) AS led_e1 \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1399.90, 'approval debits the ledger: balance = 1399.90');
SELECT test_support.assert((SELECT status FROM expenses WHERE id = :'e1') = 'approved', 'expense status = approved');
SELECT test_support.assert((SELECT amount FROM ledger_transactions WHERE id = :led_e1) = -100.10, 'ledger row is a -100.10 debit');
SELECT test_support.expect_error('second approval of same expense rejected',
  format($$SELECT fn_approve_expense(%L, %L)$$, :'e1', :'gm'), 'EXPENSE_NOT_APPROVABLE');
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1399.90, 'failed second approval did not deduct again');

SELECT test_support.mk_expense(:'u1', :'ryd', 40) AS e_nodirect \gset
SELECT test_support.expect_error('direct status update to approved (no ledger row) fails at commit',
  format($$SET CONSTRAINTS ALL IMMEDIATE; UPDATE expenses SET status='approved', reviewed_by=%L, reviewed_at=now(), approval_round=1 WHERE id=%L$$, :'gm', :'e_nodirect'),
  'APPROVED_WITHOUT_LEDGER');

SELECT test_support.mk_expense(:'u1', :'ryd', 70) AS e2 \gset
SELECT test_support.expect_error('rejection without reason rejected',
  format($$SELECT fn_reject_expense(%L, %L, '')$$, :'e2', :'gm'), 'REASON_REQUIRED');
SELECT fn_reject_expense(:'e2', :'gm', 'Receipt is not legible') AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1399.90, 'rejected expense does not reduce cash');
SELECT test_support.expect_error('approving a rejected expense fails',
  format($$SELECT fn_approve_expense(%L, %L)$$, :'e2', :'gm'), 'EXPENSE_NOT_APPROVABLE');
SELECT test_support.expect_error('rejected expense is immutable',
  format($$UPDATE expenses SET amount = 5 WHERE id = %L$$, :'e2'), 'EXPENSE_IMMUTABLE');

SELECT test_support.mk_expense(:'u1', :'ryd', 33.33) AS e3 \gset
SELECT fn_flag_expense(:'e3', :'gm', 'Vendor needs verification') AS _ \gset
SELECT test_support.assert((SELECT status FROM expenses WHERE id = :'e3') = 'needs_review', 'flagging moves expense to needs_review');
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1399.90, 'needs_review expense does not change the balance');
SELECT fn_approve_expense(:'e3', :'gm') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = 1366.57, 'approval from needs_review works: balance = 1366.57');

\echo '== overdraft control =='
SELECT test_support.mk_expense(:'u1', :'ryd', 5000) AS e_big \gset
SELECT test_support.expect_error('approval beyond balance blocked',
  format($$SELECT fn_approve_expense(%L, %L)$$, :'e_big', :'gm'), 'INSUFFICIENT_BALANCE');
SELECT fn_post_cash_movement(:'a_med', 'initial', 100, :'gm', 'key-init-med-01') IS NOT NULL AS _ \gset
SELECT test_support.mk_expense(:'u1', :'med', 150) AS e_over \gset
SELECT test_support.expect_error('overdraft override without note rejected',
  format($$SELECT fn_approve_expense(%L, %L, p_allow_overdraft => true)$$, :'e_over', :'gm'), 'OVERDRAFT_NOTE_REQUIRED');
SELECT fn_approve_expense(:'e_over', :'gm', p_allow_overdraft => true, p_note => 'Urgent repair, funds replenishment on the way') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'med') = -50.00, 'documented overdraft override allowed: balance = -50.00');

\echo '== duplicate review gate =='
SELECT test_support.mk_expense(:'u1', :'ryd', 12.00) AS d_old \gset
SELECT test_support.mk_expense(:'u1', :'ryd', 12.00) AS d_new \gset
INSERT INTO duplicate_flags (expense_id, matches_expense_id, reasons, score)
VALUES (:'d_new', :'d_old', ARRAY['same_vendor_date_amount'], 0.9) RETURNING id AS flag_id \gset
SELECT test_support.expect_error('open duplicate flag blocks approval',
  format($$SELECT fn_approve_expense(%L, %L)$$, :'d_new', :'gm'), 'DUPLICATE_UNRESOLVED');
SELECT fn_resolve_duplicate(:flag_id, :'gm', 'confirmed_duplicate', 'same receipt photographed twice') AS _ \gset
SELECT test_support.expect_error('confirmed duplicate cannot be approved',
  format($$SELECT fn_approve_expense(%L, %L)$$, :'d_new', :'gm'), 'DUPLICATE_CONFIRMED');
SELECT fn_reject_expense(:'d_new', :'gm', 'Confirmed duplicate receipt') AS _ \gset
SELECT test_support.assert((SELECT status FROM expenses WHERE id = :'d_new') = 'rejected', 'confirmed duplicate rejected, nothing deleted');
SELECT test_support.assert((SELECT count(*) FROM expenses WHERE id IN (:'d_old', :'d_new')) = 2, 'duplicate receipts are kept for audit, not deleted');
SELECT test_support.mk_expense(:'u1', :'ryd', 13.00) AS d_old2 \gset
SELECT test_support.mk_expense(:'u1', :'ryd', 13.00) AS d_new2 \gset
INSERT INTO duplicate_flags (expense_id, matches_expense_id, reasons, score)
VALUES (:'d_new2', :'d_old2', ARRAY['similar'], 0.6) RETURNING id AS flag2 \gset
SELECT fn_resolve_duplicate(:flag2, :'gm', 'dismissed', 'different purchases') AS _ \gset
SELECT fn_approve_expense(:'d_new2', :'gm') IS NOT NULL AS _ \gset
SELECT test_support.assert((SELECT status FROM expenses WHERE id = :'d_new2') = 'approved', 'dismissed flag allows approval');

\echo '== reopen / reversal / frozen fields =='
SELECT test_support.expect_error('approved expense amount is frozen',
  format($$UPDATE expenses SET amount = 1 WHERE id = %L$$, :'e1'), 'APPROVED_EXPENSE_FROZEN');
SELECT test_support.expect_error('cannot leave approved status without reversal',
  format($$UPDATE expenses SET status = 'needs_review' WHERE id = %L$$, :'e1'), 'REVERSAL_REQUIRED');
SELECT test_support.expect_error('reopen needs a reason',
  format($$SELECT fn_reopen_expense(%L, %L, 'x')$$, :'e1', :'gm'), 'REASON_REQUIRED');
SELECT test_support.balance_of(:'ryd') AS bal_before_reopen \gset
SELECT fn_reopen_expense(:'e1', :'gm', 'Amount was entered incorrectly') AS rev1 \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = :bal_before_reopen + 100.10, 'reopen posts an exact reversal (+100.10)');
SELECT test_support.assert((SELECT status FROM expenses WHERE id = :'e1') = 'needs_review', 'reopened expense is in needs_review');
UPDATE expenses SET amount = 90.00 WHERE id = :'e1';
SELECT fn_approve_expense(:'e1', :'gm') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'ryd') = :bal_before_reopen + 100.10 - 90.00, 'corrected amount re-approved (round 2): net debit = 90.00');
SELECT test_support.assert((SELECT approval_round FROM expenses WHERE id = :'e1') = 2, 'approval_round incremented to 2');
SELECT test_support.assert((SELECT count(*) FROM ledger_transactions WHERE expense_id = :'e1') = 3, 'full history kept: debit, reversal, new debit');
SELECT test_support.expect_error('second reversal of the same debit is impossible',
  format($$INSERT INTO ledger_transactions(account_id, txn_type, amount, expense_id, approval_round, reverses_ledger_id, created_by)
           VALUES (%L, 'expense_reversal', 100.10, %L, 1, %L, %L)$$, :'a_ryd', :'e1', :led_e1, :'gm'),
  'ux_ledger_one_reversal');

\echo '== decimal precision =='
SELECT fn_post_cash_movement(:'a_dec', 'initial', 10.00, :'gm', 'key-init-dec-01') IS NOT NULL AS _ \gset
SELECT test_support.mk_expense(:'u1', :'dec', 0.10) AS x1 \gset
SELECT test_support.mk_expense(:'u1', :'dec', 0.20) AS x2 \gset
SELECT fn_approve_expense(:'x1', :'gm') IS NOT NULL AS _ \gset
SELECT fn_approve_expense(:'x2', :'gm') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'dec') = 9.70, '10.00 - 0.10 - 0.20 = 9.70 exactly (numeric, no float drift)');

\echo '== ledger consistency =='
SELECT test_support.assert(
  (SELECT balance_sar FROM v_account_balances WHERE account_id = :'a_ryd')
  = (SELECT funded_sar - approved_spend_sar + adjustments_sar FROM v_account_balances WHERE account_id = :'a_ryd'),
  'balance = funded - approved spend + adjustments');
SELECT test_support.assert(
  NOT EXISTS (
    SELECT 1 FROM expenses e
     WHERE e.status = 'approved'
       AND -(SELECT COALESCE(SUM(l.amount), 0) FROM ledger_transactions l
              WHERE l.expense_id = e.id) <> e.amount),
  'every approved expense has a net ledger debit equal to its amount');
SELECT test_support.assert(
  NOT EXISTS (
    SELECT 1 FROM expenses e
     WHERE e.status <> 'approved'
       AND COALESCE((SELECT SUM(l.amount) FROM ledger_transactions l WHERE l.expense_id = e.id), 0) <> 0),
  'no non-approved expense has a net ledger effect');

\echo '== append-only protection =='
SELECT test_support.expect_error('ledger UPDATE blocked',
  $$UPDATE ledger_transactions SET reason = 'x' WHERE id = (SELECT min(id) FROM ledger_transactions)$$, 'append-only');
SELECT test_support.expect_error('ledger DELETE blocked',
  $$DELETE FROM ledger_transactions WHERE id = (SELECT min(id) FROM ledger_transactions)$$, 'append-only');
SELECT test_support.expect_error('ledger TRUNCATE blocked', $$TRUNCATE ledger_transactions CASCADE$$, 'append-only');
SELECT test_support.expect_error('approval_records UPDATE blocked',
  $$UPDATE approval_records SET reason = 'x'$$, 'append-only');
SELECT test_support.expect_error('approval_records DELETE blocked',
  $$DELETE FROM approval_records$$, 'append-only');
SELECT test_support.expect_error('audit_logs UPDATE blocked',
  $$UPDATE audit_logs SET action = 'x'$$, 'append-only');
SELECT test_support.expect_error('audit_logs DELETE blocked',
  $$DELETE FROM audit_logs$$, 'append-only');
SELECT test_support.expect_error('audit_logs TRUNCATE blocked', $$TRUNCATE audit_logs$$, 'append-only');

\echo '== audit trail =='
SELECT test_support.assert((SELECT count(*) FROM audit_logs WHERE action = 'expense.approve') >= 6, 'approvals are audited');
SELECT test_support.assert((SELECT count(*) FROM audit_logs WHERE action = 'expense.reject') >= 2, 'rejections are audited');
SELECT test_support.assert((SELECT count(*) FROM audit_logs WHERE action = 'cash.replenishment') >= 1, 'replenishments are audited');
SELECT test_support.assert((SELECT count(*) FROM audit_logs WHERE action = 'expense.reopen') = 1, 'reopen is audited');
SELECT test_support.assert(
  (SELECT after_data->>'status' FROM audit_logs WHERE action = 'expense.reject' ORDER BY id LIMIT 1) = 'rejected'
  AND (SELECT before_data->>'status' FROM audit_logs WHERE action = 'expense.reject' ORDER BY id LIMIT 1) = 'pending_approval',
  'audit rows carry before/after values');
SELECT test_support.assert((SELECT count(*) FROM verify_audit_chain()) = 0, 'audit hash chain verifies as intact');
BEGIN;
  ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_append_only;
  UPDATE audit_logs SET action = 'tampered' WHERE chain_seq = 3;
  SELECT test_support.assert((SELECT count(*) FROM verify_audit_chain() WHERE bad_chain_seq = 3) = 1,
    'tampering with an audit row (even by a superuser) is detected by the chain check');
ROLLBACK;
SELECT test_support.assert((SELECT count(*) FROM verify_audit_chain()) = 0, 'chain intact again after rollback of the tamper test');

\echo '== duplicate detection helpers =='
SELECT test_support.assert(phash_distance('ffffffffffffffff', 'ffffffffffffffff') = 0, 'phash distance: identical = 0');
SELECT test_support.assert(phash_distance('0000000000000000', 'ffffffffffffffff') = 64, 'phash distance: opposite = 64');
SELECT test_support.assert(phash_distance('0000000000000001', '0000000000000003') = 1, 'phash distance: one bit = 1');

\echo '== site and project lifecycle =='
SELECT test_support.expect_error('non-GM cannot create a site',
  format($$SELECT fn_create_site('NEW0', 'New 0', '', 'Riyadh', 'project', 0, %L)$$, :'u1'), 'FORBIDDEN');
SELECT test_support.expect_error('invalid site code rejected',
  format($$SELECT fn_create_site('bad code!', 'X', '', NULL, 'project', 0, %L)$$, :'gm'), 'sites_code_check');
SELECT test_support.expect_error('unknown site type rejected',
  format($$SELECT fn_create_site('NEW0', 'X', '', NULL, 'warehouse', 0, %L)$$, :'gm'), 'sites_kind_check');
SELECT test_support.expect_error('duplicate site code rejected (case-insensitive input)',
  format($$SELECT fn_create_site('ryd', 'Another Riyadh', '', NULL, 'factory', 0, %L)$$, :'gm'), 'sites_code_key');
SELECT fn_create_site('prj-east', 'East Pipeline Project', '', 'Dammam', 'project', 500.00, :'gm') AS prj \gset
SELECT test_support.assert((SELECT kind = 'project' AND is_active FROM sites WHERE id = :'prj'), 'new project created and active');
SELECT test_support.assert(test_support.balance_of(:'prj') = 500.00, 'opening cash credited through the ledger');
SELECT test_support.assert((SELECT name_ar FROM sites WHERE id = :'prj') = 'East Pipeline Project', 'missing Arabic name falls back to the English name');
SELECT test_support.account_of(:'prj') AS a_prj \gset
SELECT test_support.mk_expense(:'u1', :'prj', 120.00) AS prj_e1 \gset
SELECT test_support.expect_error('non-GM cannot close a site',
  format($$SELECT fn_close_site(%L, %L, 'Project completed')$$, :'prj', :'u1'), 'FORBIDDEN');
SELECT test_support.expect_error('closing needs a reason',
  format($$SELECT fn_close_site(%L, %L, 'x')$$, :'prj', :'gm'), 'REASON_REQUIRED');
SELECT test_support.expect_error('cannot close while receipts await a decision',
  format($$SELECT fn_close_site(%L, %L, 'Project completed')$$, :'prj', :'gm'), 'OPEN_EXPENSES');
SELECT fn_approve_expense(:'prj_e1', :'gm') IS NOT NULL AS _ \gset
SELECT test_support.assert(test_support.balance_of(:'prj') = 380.00, 'balance before closing = 380.00');
SELECT fn_close_site(:'prj', :'gm', 'Project completed and handed over') AS settled \gset
SELECT test_support.assert(:settled = 380.00, 'closing reports the settled amount (380.00)');
SELECT test_support.assert(test_support.balance_of(:'prj') = 0.00, 'remaining cash settled to zero on close');
SELECT test_support.assert((SELECT NOT is_active AND closed_at IS NOT NULL FROM sites WHERE id = :'prj'), 'site is closed, not deleted');
SELECT test_support.assert((SELECT count(*) FROM ledger_transactions WHERE account_id = :'a_prj') = 3, 'history kept: opening, approved expense, settlement');
SELECT test_support.expect_error('closing twice rejected',
  format($$SELECT fn_close_site(%L, %L, 'Project completed again')$$, :'prj', :'gm'), 'SITE_ALREADY_INACTIVE');
SELECT test_support.expect_error('receipts cannot be filed against a closed site',
  format($$SELECT test_support.mk_expense(%L, %L, 10)$$, :'u1', :'prj'), 'SITE_INACTIVE');
SELECT test_support.expect_error('a site with history cannot be deleted',
  format($$SELECT fn_delete_site(%L, %L)$$, :'prj', :'gm'), 'SITE_HAS_HISTORY');
SELECT fn_reopen_site(:'prj', :'gm', 'Phase 2 of the project was approved') AS _ \gset
SELECT test_support.assert((SELECT is_active AND closed_at IS NULL FROM sites WHERE id = :'prj'), 'a closed site can be reopened');
SELECT test_support.assert(test_support.mk_expense(:'u1', :'prj', 10) IS NOT NULL, 'receipts are accepted again after reopening');
SELECT fn_create_site('TEMP-1', 'Temporary Site', '', NULL, 'branch', 0, :'gm') AS tmp \gset
SELECT test_support.assert(test_support.balance_of(:'tmp') = 0.00, 'site created without opening cash starts at zero');
INSERT INTO user_sites (user_id, site_id) VALUES (:'u2', :'tmp');
SELECT test_support.expect_error('non-GM cannot delete a site',
  format($$SELECT fn_delete_site(%L, %L)$$, :'tmp', :'u1'), 'FORBIDDEN');
SELECT fn_delete_site(:'tmp', :'gm') AS _ \gset
SELECT test_support.assert(
  NOT EXISTS (SELECT 1 FROM sites WHERE id = :'tmp')
  AND NOT EXISTS (SELECT 1 FROM petty_cash_accounts WHERE site_id = :'tmp')
  AND NOT EXISTS (SELECT 1 FROM user_sites WHERE site_id = :'tmp'),
  'an empty site is deleted together with its account and assignments');
SELECT test_support.assert((SELECT count(*) FROM audit_logs WHERE action IN ('site.create', 'site.close', 'site.reopen', 'site.delete')) >= 5, 'site lifecycle is audited');
SELECT test_support.assert((SELECT count(*) FROM verify_audit_chain()) = 0, 'audit chain intact after site operations');

\echo '== least-privilege app role =='
\set app_password '''test-only-password'''
\i db/roles.sql
GRANT USAGE ON SCHEMA test_support TO petty_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test_support TO petty_app;
SET ROLE petty_app;
SELECT test_support.expect_error('app role cannot insert into the ledger directly',
  format($$INSERT INTO ledger_transactions(account_id, txn_type, amount, reason, created_by)
           VALUES (%L, 'adjustment', 1000000, 'free money', %L)$$, :'a_ryd', :'gm'), 'permission denied');
SELECT test_support.expect_error('app role cannot update the ledger',
  $$UPDATE ledger_transactions SET amount = 1$$, 'permission denied');
SELECT test_support.expect_error('app role cannot update audit logs',
  $$UPDATE audit_logs SET action = 'x'$$, 'permission denied');
SELECT test_support.expect_error('app role cannot delete audit logs',
  $$DELETE FROM audit_logs$$, 'permission denied');
SELECT test_support.expect_error('app role cannot insert cash allocations directly',
  format($$INSERT INTO cash_allocations(account_id, kind, amount, created_by) VALUES (%L, 'additional', 1, %L)$$, :'a_ryd', :'gm'),
  'permission denied');
SELECT test_support.mk_expense(:'u1', :'ryd', 20) AS e_app \gset
SELECT test_support.expect_error('app role cannot fake approval by direct status update',
  format($$SET CONSTRAINTS ALL IMMEDIATE; UPDATE expenses SET status='approved', reviewed_by=%L, reviewed_at=now(), approval_round=1 WHERE id=%L$$, :'gm', :'e_app'),
  'APPROVED_WITHOUT_LEDGER');
SELECT test_support.assert(fn_approve_expense(:'e_app', :'gm') IS NOT NULL, 'app role can approve through fn_approve_expense');
RESET ROLE;

\echo '== ALL DATABASE TESTS PASSED =='
