#!/usr/bin/env bash
# Concurrency tests against a real PostgreSQL: parallel psql sessions race on the same rows.
# Usage: concurrency.sh <psql-connection-args...>   e.g.  -h 127.0.0.1 -p 54329 -U postgres -d pettycash_test
set -u
PSQL=(psql -X -q -t -A -v ON_ERROR_STOP=1 "$@")
OUT="$(mktemp -d)"
fail=0
ok()   { echo "PASS: $1"; }
bad()  { echo "FAIL: $1"; fail=1; }

q() { "${PSQL[@]}" -c "$1"; }

# ---- fixtures (test database only) ----
GM=$(q "SELECT test_support.mk_user('gm-conc@test.local','general_manager')")
U=$(q "SELECT test_support.mk_user('u-conc@test.local','site_user')")
S1=$(q "SELECT test_support.mk_site('CC1')"); A1=$(q "SELECT test_support.account_of('$S1')")
S2=$(q "SELECT test_support.mk_site('CC2')"); A2=$(q "SELECT test_support.account_of('$S2')")
S3=$(q "SELECT test_support.mk_site('CC3')"); A3=$(q "SELECT test_support.account_of('$S3')")

# ---- Test A: 8 sessions approve the SAME expense -> exactly one debit ----
q "SELECT fn_post_cash_movement('$A2','initial',1000,'$GM','conc-init-cc2-01')" >/dev/null
E=$(q "SELECT test_support.mk_expense('$U','$S2',10)")
for i in $(seq 1 8); do
  ( "${PSQL[@]}" -c "SELECT fn_approve_expense('$E','$GM')" >"$OUT/a_$i.out" 2>"$OUT/a_$i.err"; echo $? >"$OUT/a_$i.rc" ) &
done
wait
succ=$(cat "$OUT"/a_*.rc | grep -c '^0$')
debits=$(q "SELECT count(*) FROM ledger_transactions WHERE expense_id='$E' AND txn_type='expense_approved'")
bal=$(q "SELECT test_support.balance_of('$S2')")
[ "$succ" = "1" ]      && ok "same expense, 8 parallel approvals: exactly 1 succeeded" || bad "expected 1 success, got $succ"
[ "$debits" = "1" ]    && ok "same expense: exactly 1 ledger debit" || bad "expected 1 debit, got $debits"
[ "$bal" = "990.00" ]  && ok "same expense: balance = 990.00 (deducted once)" || bad "balance $bal, expected 990.00"

# ---- Test B: balance 100, six pending expenses of 30, parallel approvals -> exactly 3 succeed ----
q "SELECT fn_post_cash_movement('$A1','initial',100,'$GM','conc-init-cc1-01')" >/dev/null
EXPS=()
for i in $(seq 1 6); do EXPS+=("$(q "SELECT test_support.mk_expense('$U','$S1',30)")"); done
for i in "${!EXPS[@]}"; do
  ( "${PSQL[@]}" -c "SELECT fn_approve_expense('${EXPS[$i]}','$GM')" >"$OUT/b_$i.out" 2>"$OUT/b_$i.err"; echo $? >"$OUT/b_$i.rc" ) &
done
wait
succ=$(cat "$OUT"/b_*.rc | grep -c '^0$')
bal=$(q "SELECT test_support.balance_of('$S1')")
insuff=$(cat "$OUT"/b_*.err | grep -c 'INSUFFICIENT_BALANCE')
[ "$succ" = "3" ]     && ok "balance race: exactly 3 of 6 approvals succeeded" || bad "expected 3 successes, got $succ"
[ "$bal" = "10.00" ]  && ok "balance race: final balance = 10.00 (never negative)" || bad "balance $bal, expected 10.00"
[ "$insuff" = "3" ]   && ok "balance race: the other 3 failed with INSUFFICIENT_BALANCE" || bad "expected 3 INSUFFICIENT_BALANCE errors, got $insuff"

# ---- Test C: 8 parallel replenishments with the same idempotency key -> counted once ----
for i in $(seq 1 8); do
  ( "${PSQL[@]}" -c "SELECT fn_post_cash_movement('$A3','replenishment',250,'$GM','conc-repl-cc3-01','BANK-REF-77')" >"$OUT/c_$i.out" 2>"$OUT/c_$i.err"; echo $? >"$OUT/c_$i.rc" ) &
done
wait
rows=$(q "SELECT count(*) FROM ledger_transactions WHERE account_id='$A3'")
bal=$(q "SELECT test_support.balance_of('$S3')")
ids=$(cat "$OUT"/c_*.out | sort -u | grep -c .)
[ "$rows" = "1" ]      && ok "replenishment race: exactly 1 ledger row" || bad "expected 1 ledger row, got $rows"
[ "$bal" = "250.00" ]  && ok "replenishment race: counted once (balance = 250.00)" || bad "balance $bal, expected 250.00"
[ "$ids" = "1" ]       && ok "replenishment race: every caller received the same ledger id" || bad "callers got $ids different ids"

# ---- Test D: audit chain still intact after all concurrent writers ----
n=$(q "SELECT count(*) FROM verify_audit_chain()")
[ "$n" = "0" ] && ok "audit hash chain intact after concurrent writes" || bad "audit chain reports $n problems"

rm -rf "$OUT"
if [ "$fail" = "0" ]; then echo "== ALL CONCURRENCY TESTS PASSED =="; else echo "== CONCURRENCY TESTS FAILED =="; exit 1; fi
