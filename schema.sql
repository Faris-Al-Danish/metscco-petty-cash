-- =====================================================================
-- Enterprise Petty Cash Management System
-- PostgreSQL 16 schema  (Phase 1)
--
-- Design rules enforced HERE, in the database, not only in the app:
--   * money is numeric(14,2); there is no editable balance column --
--     the balance is SUM(ledger_transactions.amount)
--   * ledger, approval records and audit logs are append-only
--   * an expense can only become "approved" together with exactly one
--     matching ledger debit (deferred constraint trigger)
--   * approvals/rejections/funding go through fn_* functions that lock
--     rows in a fixed order (expense -> account) and are idempotent
--   * vendor placeholders ("unknown", "n/a", ...) are rejected
--
-- Apply with:  psql -v ON_ERROR_STOP=1 -1 -f schema.sql
-- Operational note: set the database timezone to Asia/Riyadh
--   ALTER DATABASE <db> SET timezone = 'Asia/Riyadh';
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------
CREATE TYPE expense_status AS ENUM
  ('draft', 'processing', 'pending_approval', 'approved', 'rejected', 'needs_review');

CREATE TYPE ledger_txn_type AS ENUM
  ('allocation_initial', 'allocation_additional', 'replenishment',
   'expense_approved', 'expense_reversal', 'adjustment');

CREATE TYPE approval_decision AS ENUM ('approved', 'rejected', 'flagged', 'reopened');
CREATE TYPE extraction_status AS ENUM ('queued', 'running', 'succeeded', 'failed');
CREATE TYPE duplicate_status  AS ENUM ('open', 'confirmed_duplicate', 'dismissed');

-- ---------------------------------------------------------------------
-- Generic helper functions
-- ---------------------------------------------------------------------
CREATE FUNCTION forbid_modification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$;

-- Canonical vendor name: strips Arabic diacritics/tatweel, unifies alef
-- variants and ya, collapses whitespace, lower-cases.
CREATE FUNCTION normalize_vendor_name(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(regexp_replace(
           translate(regexp_replace(t, '[ً-ٰٟـ]', '', 'g'),
                     'أإآٱى', 'ااااي'),
           '\s+', ' ', 'g')))
$$;

-- Hamming distance between two 64-bit perceptual hashes (hex, 16 chars).
CREATE FUNCTION phash_distance(a text, b text) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT bit_count(('x' || a)::bit(64) # ('x' || b)::bit(64))::integer
$$;

-- ---------------------------------------------------------------------
-- Identity and access
-- ---------------------------------------------------------------------
CREATE TABLE roles (
  id      smallint PRIMARY KEY,
  code    text NOT NULL UNIQUE CHECK (code IN ('general_manager', 'site_user')),
  name_en text NOT NULL,
  name_ar text NOT NULL
);
INSERT INTO roles (id, code, name_en, name_ar) VALUES
  (1, 'general_manager', 'General Manager', 'المدير العام'),
  (2, 'site_user',       'Site User',       'مستخدم موقع');

CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                citext NOT NULL UNIQUE,
  full_name            text NOT NULL CHECK (length(btrim(full_name)) > 0),
  password_hash        text NOT NULL,                -- argon2id, never plaintext
  role_id              smallint NOT NULL REFERENCES roles (id),
  preferred_language   text NOT NULL DEFAULT 'ar' CHECK (preferred_language IN ('ar', 'en')),
  is_active            boolean NOT NULL DEFAULT true,
  mfa_enabled          boolean NOT NULL DEFAULT false,
  mfa_secret_encrypted bytea,                        -- encrypted by the app (envelope key outside DB)
  failed_login_count   integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until         timestamptz,
  password_changed_at  timestamptz NOT NULL DEFAULT now(),
  last_login_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT mfa_enabled OR mfa_secret_encrypted IS NOT NULL)
);
CREATE INDEX ix_users_role ON users (role_id);

CREATE TABLE auth_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash   bytea NOT NULL UNIQUE,                -- SHA-256 of the refresh token
  ip           inet,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX ix_auth_sessions_user ON auth_sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE sites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{2,20}$'),
  name_en    text NOT NULL CHECK (length(btrim(name_en)) > 0),
  name_ar    text NOT NULL CHECK (length(btrim(name_ar)) > 0),
  city       text,
  kind       text NOT NULL DEFAULT 'factory' CHECK (kind IN ('factory', 'branch', 'project')),
  is_active  boolean NOT NULL DEFAULT true,
  closed_at  timestamptz,                          -- set when a site/project is closed (archived)
  closure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (closed_at IS NULL OR NOT is_active)
);

CREATE TABLE user_sites (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  site_id    uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
  granted_by uuid REFERENCES users (id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, site_id)
);
CREATE INDEX ix_user_sites_site ON user_sites (site_id);

-- ---------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------
CREATE TABLE expense_categories (
  id         smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code       text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  name_en    text NOT NULL,
  name_ar    text NOT NULL,
  is_other   boolean NOT NULL DEFAULT false,   -- the "Other" category: description becomes mandatory
  is_active  boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_single_other_category ON expense_categories ((true)) WHERE is_other;

INSERT INTO expense_categories (code, name_en, name_ar, is_other, sort_order) VALUES
  ('fuel',                'Fuel',                 'وقود',               false, 10),
  ('food_restaurants',    'Food & Restaurants',   'مطاعم وأغذية',       false, 20),
  ('maintenance',         'Maintenance',          'صيانة',              false, 30),
  ('spare_parts',         'Spare Parts',          'قطع غيار',           false, 40),
  ('transportation',      'Transportation',       'نقل ومواصلات',       false, 50),
  ('office_supplies',     'Office Supplies',      'مستلزمات مكتبية',    false, 60),
  ('electrical_materials','Electrical Materials', 'مواد كهربائية',      false, 70),
  ('mechanical_materials','Mechanical Materials', 'مواد ميكانيكية',     false, 80),
  ('cleaning_supplies',   'Cleaning Supplies',    'مستلزمات نظافة',     false, 90),
  ('tools_equipment',     'Tools & Equipment',    'أدوات ومعدات',       false, 100),
  ('accommodation',       'Accommodation',        'سكن وإقامة',         false, 110),
  ('other',               'Other',                'أخرى',               true,  999);

CREATE TABLE vendors (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name    text NOT NULL,
  normalized_name text GENERATED ALWAYS AS (normalize_vendor_name(display_name)) STORED,
  tax_number      text,                           -- VAT registration number when known
  created_by      uuid REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vendors_normalized_name_key UNIQUE (normalized_name),
  CONSTRAINT vendor_name_not_placeholder CHECK (
    length(normalize_vendor_name(display_name)) >= 2
    AND normalize_vendor_name(display_name) !~ '^[\s\-_.?/\\0-9]+$'
    AND normalize_vendor_name(display_name) NOT IN
      ('unknown', 'n/a', 'na', 'none', 'null', 'nil', 'vendor', 'merchant', 'supplier',
       'test', 'other', 'tbd', 'no name', 'unnamed',
       'غير معروف', 'غير محدد', 'لا يوجد', 'مجهول', 'بدون', 'بدون اسم', 'تاجر', 'مورد'))
);
CREATE INDEX ix_vendors_name_trgm ON vendors USING gin (normalized_name gin_trgm_ops);

-- ---------------------------------------------------------------------
-- Petty cash accounts (one per site)
-- ---------------------------------------------------------------------
CREATE TABLE petty_cash_accounts (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id               uuid NOT NULL UNIQUE REFERENCES sites (id),
  currency              char(3) NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
  low_balance_alert_pct numeric(5,2) NOT NULL DEFAULT 20 CHECK (low_balance_alert_pct BETWEEN 0 AND 100),
  is_active             boolean NOT NULL DEFAULT true,
  created_at            timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------
CREATE TABLE expenses (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by         uuid NOT NULL REFERENCES users (id),
  site_id              uuid NOT NULL REFERENCES sites (id),     -- the site being CHARGED
  category_id          smallint REFERENCES expense_categories (id),
  vendor_id            uuid REFERENCES vendors (id),
  amount               numeric(14,2) CHECK (amount > 0),         -- gross total in SAR
  currency             char(3) NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
  vat_amount           numeric(14,2) CHECK (vat_amount >= 0),
  expense_date         date,
  receipt_number       text,
  description          text,
  status               expense_status NOT NULL DEFAULT 'draft',
  needs_review_reasons text[] NOT NULL DEFAULT '{}',
  approval_round       integer NOT NULL DEFAULT 0 CHECK (approval_round >= 0),
  reviewed_by          uuid REFERENCES users (id),
  reviewed_at          timestamptz,
  rejection_reason     text,
  version              integer NOT NULL DEFAULT 1,
  submitted_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (vat_amount IS NULL OR amount IS NULL OR vat_amount <= amount),
  CHECK (status <> 'rejected' OR length(btrim(coalesce(rejection_reason, ''))) >= 3),
  CHECK (status NOT IN ('approved', 'rejected') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  CHECK (status <> 'approved' OR approval_round >= 1)
);
CREATE INDEX ix_expenses_site_status_date ON expenses (site_id, status, expense_date);
CREATE INDEX ix_expenses_submitter        ON expenses (submitted_by, created_at DESC);
CREATE INDEX ix_expenses_vendor           ON expenses (vendor_id);
CREATE INDEX ix_expenses_category_date    ON expenses (category_id, expense_date) WHERE status = 'approved';
CREATE INDEX ix_expenses_queue            ON expenses (submitted_at) WHERE status IN ('pending_approval', 'needs_review');
CREATE INDEX ix_expenses_dup_lookup       ON expenses (vendor_id, expense_date, amount);
CREATE INDEX ix_expenses_receipt_number   ON expenses (receipt_number) WHERE receipt_number IS NOT NULL;

-- ---------------------------------------------------------------------
-- Cash movements and the ledger
-- ---------------------------------------------------------------------
CREATE TABLE cash_allocations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES petty_cash_accounts (id),
  kind       text NOT NULL CHECK (kind IN ('initial', 'additional')),
  amount     numeric(14,2) NOT NULL CHECK (amount > 0),
  reason     text,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_one_initial_allocation ON cash_allocations (account_id) WHERE kind = 'initial';

CREATE TABLE replenishments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES petty_cash_accounts (id),
  amount     numeric(14,2) NOT NULL CHECK (amount > 0),
  reference  text,                                   -- e.g. bank transfer number
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- the same transfer can never be counted twice
CREATE UNIQUE INDEX ux_replenishments_account_reference
  ON replenishments (account_id, lower(btrim(reference))) WHERE reference IS NOT NULL;

CREATE TABLE ledger_transactions (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id         uuid NOT NULL REFERENCES petty_cash_accounts (id),
  txn_type           ledger_txn_type NOT NULL,
  amount             numeric(14,2) NOT NULL CHECK (amount <> 0),   -- credit > 0, debit < 0
  expense_id         uuid REFERENCES expenses (id),
  approval_round     integer,
  allocation_id      uuid REFERENCES cash_allocations (id),
  replenishment_id   uuid REFERENCES replenishments (id),
  reverses_ledger_id bigint REFERENCES ledger_transactions (id),
  reason             text,
  idempotency_key    text UNIQUE,
  created_by         uuid NOT NULL REFERENCES users (id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (
       (txn_type IN ('allocation_initial', 'allocation_additional', 'replenishment') AND amount > 0)
    OR (txn_type = 'expense_approved' AND amount < 0)
    OR (txn_type = 'expense_reversal' AND amount > 0)
    OR  txn_type = 'adjustment'),
  CHECK ((txn_type IN ('allocation_initial', 'allocation_additional')) = (allocation_id IS NOT NULL)),
  CHECK ((txn_type = 'replenishment') = (replenishment_id IS NOT NULL)),
  CHECK ((txn_type IN ('expense_approved', 'expense_reversal')) = (expense_id IS NOT NULL)),
  CHECK (txn_type <> 'expense_approved' OR approval_round >= 1),
  CHECK (txn_type <> 'expense_reversal' OR reverses_ledger_id IS NOT NULL),
  CHECK (txn_type <> 'adjustment' OR length(btrim(coalesce(reason, ''))) >= 5)
);
CREATE INDEX ix_ledger_account ON ledger_transactions (account_id, id);
CREATE INDEX ix_ledger_expense ON ledger_transactions (expense_id) WHERE expense_id IS NOT NULL;
-- one debit per approval round; one reversal per debit => no duplicate deductions
CREATE UNIQUE INDEX ux_ledger_one_approval_per_round
  ON ledger_transactions (expense_id, approval_round) WHERE txn_type = 'expense_approved';
CREATE UNIQUE INDEX ux_ledger_one_reversal
  ON ledger_transactions (reverses_ledger_id) WHERE reverses_ledger_id IS NOT NULL;

CREATE TRIGGER trg_ledger_append_only
  BEFORE UPDATE OR DELETE ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE TRIGGER trg_ledger_no_truncate
  BEFORE TRUNCATE ON ledger_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_modification();

CREATE FUNCTION ledger_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e         expenses%ROWTYPE;
  acct_site uuid;
  ref       ledger_transactions%ROWTYPE;
BEGIN
  IF NEW.expense_id IS NOT NULL THEN
    SELECT * INTO e FROM expenses WHERE id = NEW.expense_id;
    SELECT site_id INTO acct_site FROM petty_cash_accounts WHERE id = NEW.account_id;
    IF e.site_id IS DISTINCT FROM acct_site THEN
      RAISE EXCEPTION 'LEDGER_ACCOUNT_MISMATCH: expense is charged to a different site';
    END IF;
    IF NEW.txn_type = 'expense_approved' THEN
      IF e.status <> 'approved' OR e.approval_round <> NEW.approval_round THEN
        RAISE EXCEPTION 'LEDGER_EXPENSE_NOT_APPROVED: expense is not approved for this round';
      END IF;
      IF NEW.amount <> -e.amount THEN
        RAISE EXCEPTION 'LEDGER_AMOUNT_MISMATCH: debit % does not match expense amount %', NEW.amount, e.amount;
      END IF;
    END IF;
  END IF;
  IF NEW.txn_type = 'expense_reversal' THEN
    SELECT * INTO ref FROM ledger_transactions WHERE id = NEW.reverses_ledger_id;
    IF NOT FOUND OR ref.txn_type <> 'expense_approved' OR ref.account_id <> NEW.account_id
       OR ref.expense_id <> NEW.expense_id OR NEW.amount <> -ref.amount THEN
      RAISE EXCEPTION 'LEDGER_BAD_REVERSAL: reversal must exactly negate an approved debit';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ledger_guard
  BEFORE INSERT ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION ledger_guard();

-- ---------------------------------------------------------------------
-- Receipts, AI extraction, duplicates
-- ---------------------------------------------------------------------
CREATE TABLE receipt_attachments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id    uuid NOT NULL REFERENCES expenses (id) ON DELETE RESTRICT,
  storage_key   text NOT NULL UNIQUE,                -- key in PRIVATE object storage; never a public URL
  original_filename text NOT NULL,
  mime_type     text NOT NULL CHECK (mime_type IN
                  ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf')),
  size_bytes    bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 15 * 1024 * 1024),
  sha256        char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  phash         char(16) CHECK (phash ~ '^[0-9a-f]{16}$'),   -- 64-bit perceptual hash (images)
  page_count    integer CHECK (page_count > 0),
  uploaded_by   uuid NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (expense_id, sha256)
);
CREATE INDEX ix_attachments_sha256 ON receipt_attachments (sha256);
CREATE INDEX ix_attachments_phash  ON receipt_attachments (phash) WHERE phash IS NOT NULL;

CREATE TABLE ai_extractions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id           uuid NOT NULL REFERENCES expenses (id) ON DELETE RESTRICT,
  attachment_id        uuid NOT NULL REFERENCES receipt_attachments (id) ON DELETE RESTRICT,
  engine               text NOT NULL,                -- e.g. 'tesseract-ara+eng'
  engine_version       text,
  status               extraction_status NOT NULL DEFAULT 'queued',
  raw_text             text,
  fields               jsonb NOT NULL DEFAULT '{}',  -- vendor, date, number, total, vat, currency, category, description
  field_confidence     jsonb NOT NULL DEFAULT '{}',
  overall_confidence   numeric(4,3) CHECK (overall_confidence BETWEEN 0 AND 1),
  low_confidence_fields text[] NOT NULL DEFAULT '{}',
  error                text,
  is_current           boolean NOT NULL DEFAULT true,
  started_at           timestamptz,
  finished_at          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('succeeded', 'failed') OR finished_at IS NOT NULL)
);
CREATE UNIQUE INDEX ux_ai_current_per_expense ON ai_extractions (expense_id) WHERE is_current;

CREATE TABLE duplicate_flags (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  expense_id         uuid NOT NULL REFERENCES expenses (id),      -- the newer expense under suspicion
  matches_expense_id uuid NOT NULL REFERENCES expenses (id),      -- the earlier expense it resembles
  reasons            text[] NOT NULL,                              -- e.g. {'same_file_hash','same_vendor_date_amount'}
  score              numeric(4,3) NOT NULL CHECK (score BETWEEN 0 AND 1),
  status             duplicate_status NOT NULL DEFAULT 'open',
  reviewed_by        uuid REFERENCES users (id),
  reviewed_at        timestamptz,
  review_note        text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (expense_id <> matches_expense_id),
  UNIQUE (expense_id, matches_expense_id)
);
CREATE INDEX ix_duplicate_flags_open ON duplicate_flags (status) WHERE status = 'open';

-- ---------------------------------------------------------------------
-- Approval records (append-only)
-- ---------------------------------------------------------------------
CREATE TABLE approval_records (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  expense_id     uuid NOT NULL REFERENCES expenses (id),
  actor_id       uuid NOT NULL REFERENCES users (id),
  decision       approval_decision NOT NULL,
  reason         text,
  approval_round integer,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (decision = 'approved' OR length(btrim(coalesce(reason, ''))) >= 3)
);
CREATE INDEX ix_approval_records_expense ON approval_records (expense_id, id);
CREATE TRIGGER trg_approval_append_only
  BEFORE UPDATE OR DELETE ON approval_records
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE TRIGGER trg_approval_no_truncate
  BEFORE TRUNCATE ON approval_records
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_modification();

-- ---------------------------------------------------------------------
-- Audit log: append-only + tamper-evident hash chain
-- ---------------------------------------------------------------------
CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chain_seq   bigint NOT NULL UNIQUE,                -- assigned by trigger under a lock
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id    uuid REFERENCES users (id),            -- NULL for system events / failed logins
  actor_label text,                                  -- e.g. the e-mail used in a failed login
  ip          inet,
  user_agent  text,
  request_id  text,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   text,
  before_data jsonb,
  after_data  jsonb,
  metadata    jsonb,
  prev_hash   bytea,
  row_hash    bytea NOT NULL
);
CREATE INDEX ix_audit_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX ix_audit_actor  ON audit_logs (actor_id, occurred_at);
CREATE INDEX ix_audit_time   ON audit_logs (occurred_at);

CREATE FUNCTION audit_row_hash(prev bytea, a audit_logs) RETURNS bytea
LANGUAGE sql STABLE AS $$
  SELECT digest(convert_to(concat_ws('|',
           coalesce(encode(prev, 'hex'), ''),
           a.chain_seq::text,
           to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
           coalesce(a.actor_id::text, ''),
           coalesce(a.actor_label, ''),
           a.action, a.entity_type, coalesce(a.entity_id, ''),
           coalesce(a.before_data::text, ''),
           coalesce(a.after_data::text, ''),
           coalesce(a.metadata::text, '')), 'UTF8'), 'sha256')
$$;

CREATE FUNCTION audit_chain() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  last_seq  bigint;
  last_hash bytea;
BEGIN
  -- serialise writers so the chain has a single, gap-free order
  PERFORM pg_advisory_xact_lock(hashtext('audit_logs_chain'));
  SELECT chain_seq, row_hash INTO last_seq, last_hash
    FROM audit_logs ORDER BY chain_seq DESC LIMIT 1;
  NEW.chain_seq := coalesce(last_seq, 0) + 1;
  NEW.prev_hash := last_hash;
  NEW.row_hash  := audit_row_hash(last_hash, NEW);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_audit_chain
  BEFORE INSERT ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_chain();
CREATE TRIGGER trg_audit_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE TRIGGER trg_audit_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_modification();

-- Returns one row per integrity problem; empty result = chain intact.
CREATE FUNCTION verify_audit_chain() RETURNS TABLE (bad_chain_seq bigint, problem text)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r         audit_logs%ROWTYPE;
  exp_seq   bigint := 1;
  exp_prev  bytea  := NULL;
BEGIN
  FOR r IN SELECT * FROM audit_logs ORDER BY chain_seq LOOP
    IF r.chain_seq <> exp_seq THEN
      bad_chain_seq := r.chain_seq; problem := format('gap: expected seq %s', exp_seq); RETURN NEXT;
      exp_seq := r.chain_seq;
    END IF;
    IF r.prev_hash IS DISTINCT FROM exp_prev THEN
      bad_chain_seq := r.chain_seq; problem := 'prev_hash does not match previous row'; RETURN NEXT;
    END IF;
    IF r.row_hash IS DISTINCT FROM audit_row_hash(r.prev_hash, r) THEN
      bad_chain_seq := r.chain_seq; problem := 'row content was modified'; RETURN NEXT;
    END IF;
    exp_prev := r.row_hash;
    exp_seq  := exp_seq + 1;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- Expense guard triggers
-- ---------------------------------------------------------------------
CREATE FUNCTION expenses_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_is_other boolean;
  v_role     text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('draft', 'processing') THEN
      RAISE EXCEPTION 'INVALID_INITIAL_STATUS: new expenses must start as draft or processing, not %', NEW.status;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE ---------------------------------------------------------
  IF OLD.status = 'rejected' THEN
    RAISE EXCEPTION 'EXPENSE_IMMUTABLE: a rejected expense cannot be modified; submit a new expense';
  END IF;

  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'draft'            AND NEW.status IN ('processing', 'pending_approval', 'needs_review'))
    OR (OLD.status = 'processing'       AND NEW.status IN ('draft', 'needs_review'))
    OR (OLD.status = 'pending_approval' AND NEW.status IN ('approved', 'rejected', 'needs_review'))
    OR (OLD.status = 'needs_review'     AND NEW.status IN ('pending_approval', 'approved', 'rejected'))
    OR (OLD.status = 'approved'         AND NEW.status = 'needs_review')) THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: % -> % is not allowed', OLD.status, NEW.status;
  END IF;

  IF OLD.status = 'approved' AND (
       NEW.amount       IS DISTINCT FROM OLD.amount
    OR NEW.site_id      <> OLD.site_id
    OR NEW.vendor_id    IS DISTINCT FROM OLD.vendor_id
    OR NEW.category_id  IS DISTINCT FROM OLD.category_id
    OR NEW.expense_date IS DISTINCT FROM OLD.expense_date
    OR NEW.submitted_by <> OLD.submitted_by) THEN
    RAISE EXCEPTION 'APPROVED_EXPENSE_FROZEN: reopen the expense (which reverses the ledger debit) before editing it';
  END IF;

  IF OLD.status = 'approved' AND NEW.status <> 'approved' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM ledger_transactions r
        JOIN ledger_transactions a ON a.id = r.reverses_ledger_id
       WHERE a.expense_id = OLD.id AND a.txn_type = 'expense_approved'
         AND a.approval_round = OLD.approval_round) THEN
      RAISE EXCEPTION 'REVERSAL_REQUIRED: leaving approved status requires a ledger reversal';
    END IF;
  END IF;

  IF NEW.status IN ('pending_approval', 'approved') THEN
    IF NEW.vendor_id IS NULL OR NEW.amount IS NULL OR NEW.expense_date IS NULL OR NEW.category_id IS NULL THEN
      RAISE EXCEPTION 'SUBMISSION_INCOMPLETE: vendor, amount, date and category are mandatory';
    END IF;
    SELECT is_other INTO v_is_other FROM expense_categories WHERE id = NEW.category_id;
    IF v_is_other AND length(btrim(coalesce(NEW.description, ''))) < 3 THEN
      RAISE EXCEPTION 'OTHER_REQUIRES_DESCRIPTION: category "Other" needs a vendor and an expense description';
    END IF;

    IF NEW.status <> OLD.status THEN
      IF NEW.expense_date > current_date THEN
        RAISE EXCEPTION 'FUTURE_DATE: receipt date % is in the future', NEW.expense_date;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM receipt_attachments WHERE expense_id = NEW.id) THEN
        RAISE EXCEPTION 'ATTACHMENT_REQUIRED: a receipt file must be attached';
      END IF;
      IF OLD.status = 'draft' THEN
        IF NOT EXISTS (SELECT 1 FROM sites WHERE id = NEW.site_id AND is_active) THEN
          RAISE EXCEPTION 'SITE_INACTIVE: the charged site is not active';
        END IF;
        SELECT r.code INTO v_role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = NEW.submitted_by;
        IF v_role = 'site_user'
           AND NOT EXISTS (SELECT 1 FROM user_sites WHERE user_id = NEW.submitted_by AND site_id = NEW.site_id) THEN
          RAISE EXCEPTION 'SITE_NOT_AUTHORIZED: user is not assigned to the charged site';
        END IF;
      END IF;
    END IF;
  END IF;

  NEW.version    := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_expenses_guard
  BEFORE INSERT OR UPDATE ON expenses
  FOR EACH ROW EXECUTE FUNCTION expenses_guard();

-- At COMMIT time every approved expense must have its matching ledger debit.
CREATE FUNCTION expenses_approved_has_ledger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'approved' AND NOT EXISTS (
       SELECT 1 FROM ledger_transactions
        WHERE expense_id = NEW.id AND txn_type = 'expense_approved'
          AND approval_round = NEW.approval_round) THEN
    RAISE EXCEPTION 'APPROVED_WITHOUT_LEDGER: expense % is approved but has no ledger debit', NEW.id;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_expenses_approved_has_ledger
  AFTER INSERT OR UPDATE ON expenses
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION expenses_approved_has_ledger();

-- ---------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------
CREATE VIEW v_account_balances AS
SELECT a.id      AS account_id,
       a.site_id AS site_id,
       COALESCE(SUM(l.amount), 0)::numeric(14,2) AS balance_sar,
       COALESCE(SUM(l.amount) FILTER (WHERE l.txn_type IN
         ('allocation_initial', 'allocation_additional', 'replenishment')), 0)::numeric(14,2) AS funded_sar,
       COALESCE(-SUM(l.amount) FILTER (WHERE l.txn_type IN
         ('expense_approved', 'expense_reversal')), 0)::numeric(14,2) AS approved_spend_sar,
       COALESCE(SUM(l.amount) FILTER (WHERE l.txn_type = 'adjustment'), 0)::numeric(14,2) AS adjustments_sar
  FROM petty_cash_accounts a
  LEFT JOIN ledger_transactions l ON l.account_id = a.id
 GROUP BY a.id, a.site_id;

-- Pending commitments are reported separately and never touch the balance.
CREATE VIEW v_site_pending_commitments AS
SELECT site_id,
       COUNT(*)                                  AS pending_count,
       COALESCE(SUM(amount), 0)::numeric(14,2)   AS pending_amount_sar
  FROM expenses
 WHERE status IN ('pending_approval', 'needs_review')
 GROUP BY site_id;

-- ---------------------------------------------------------------------
-- Financial functions (SECURITY DEFINER: the app role has no direct write
-- access to the ledger, it can only call these)
-- Lock order everywhere: expense row first, then the account row.
-- ---------------------------------------------------------------------
CREATE FUNCTION assert_general_manager(p_actor uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_actor IS NULL OR NOT EXISTS (
       SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id
        WHERE u.id = p_actor AND u.is_active AND r.code = 'general_manager') THEN
    RAISE EXCEPTION 'FORBIDDEN: actor is not an active general manager'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

-- kind: 'initial' | 'additional' | 'replenishment'. Idempotent per key.
CREATE FUNCTION fn_post_cash_movement(
  p_account_id uuid, p_kind text, p_amount numeric, p_actor uuid,
  p_idempotency_key text, p_reference text DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_acct      petty_cash_accounts%ROWTYPE;
  v_existing  ledger_transactions%ROWTYPE;
  v_alloc_id  uuid;
  v_repl_id   uuid;
  v_ledger_id bigint;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF p_kind NOT IN ('initial', 'additional', 'replenishment') THEN
    RAISE EXCEPTION 'INVALID_KIND: %', p_kind;
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR scale(p_amount) > 2 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: must be positive with at most 2 decimals';
  END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: supply a unique key of at least 8 characters';
  END IF;

  SELECT * INTO v_acct FROM petty_cash_accounts WHERE id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_NOT_FOUND'; END IF;
  IF NOT v_acct.is_active THEN RAISE EXCEPTION 'ACCOUNT_INACTIVE'; END IF;

  SELECT * INTO v_existing FROM ledger_transactions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.account_id <> p_account_id OR v_existing.amount <> p_amount THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED: key already used for a different movement';
    END IF;
    RETURN v_existing.id;                       -- replay: no second posting
  END IF;

  IF p_kind = 'initial' AND EXISTS (
       SELECT 1 FROM cash_allocations WHERE account_id = p_account_id AND kind = 'initial') THEN
    RAISE EXCEPTION 'INITIAL_ALLOCATION_EXISTS: use an additional allocation instead';
  END IF;

  IF p_kind = 'replenishment' THEN
    INSERT INTO replenishments (account_id, amount, reference, created_by)
    VALUES (p_account_id, p_amount, p_reference, p_actor) RETURNING id INTO v_repl_id;
    INSERT INTO ledger_transactions
      (account_id, txn_type, amount, replenishment_id, reason, idempotency_key, created_by)
    VALUES (p_account_id, 'replenishment', p_amount, v_repl_id, p_reason, p_idempotency_key, p_actor)
    RETURNING id INTO v_ledger_id;
  ELSE
    INSERT INTO cash_allocations (account_id, kind, amount, reason, created_by)
    VALUES (p_account_id, p_kind, p_amount, p_reason, p_actor) RETURNING id INTO v_alloc_id;
    INSERT INTO ledger_transactions
      (account_id, txn_type, amount, allocation_id, reason, idempotency_key, created_by)
    VALUES (p_account_id,
            CASE p_kind WHEN 'initial' THEN 'allocation_initial'::ledger_txn_type
                        ELSE 'allocation_additional'::ledger_txn_type END,
            p_amount, v_alloc_id, p_reason, p_idempotency_key, p_actor)
    RETURNING id INTO v_ledger_id;
  END IF;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, after_data)
  VALUES (p_actor, 'cash.' || p_kind, 'petty_cash_account', p_account_id::text,
          jsonb_build_object('amount', p_amount, 'reference', p_reference,
                             'reason', p_reason, 'ledger_id', v_ledger_id));
  RETURN v_ledger_id;
END $$;

-- Signed adjustment with a mandatory documented reason.
CREATE FUNCTION fn_post_adjustment(
  p_account_id uuid, p_amount numeric, p_reason text, p_actor uuid, p_idempotency_key text)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_acct      petty_cash_accounts%ROWTYPE;
  v_existing  ledger_transactions%ROWTYPE;
  v_balance   numeric(14,2);
  v_ledger_id bigint;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF p_amount IS NULL OR p_amount = 0 OR scale(p_amount) > 2 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: must be non-zero with at most 2 decimals';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: an adjustment needs a documented reason';
  END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: supply a unique key of at least 8 characters';
  END IF;

  SELECT * INTO v_acct FROM petty_cash_accounts WHERE id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_NOT_FOUND'; END IF;

  SELECT * INTO v_existing FROM ledger_transactions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.account_id <> p_account_id OR v_existing.amount <> p_amount THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED: key already used for a different movement';
    END IF;
    RETURN v_existing.id;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_balance FROM ledger_transactions WHERE account_id = p_account_id;
  IF v_balance + p_amount < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE: adjustment would make the balance negative (% + %)', v_balance, p_amount;
  END IF;

  INSERT INTO ledger_transactions (account_id, txn_type, amount, reason, idempotency_key, created_by)
  VALUES (p_account_id, 'adjustment', p_amount, p_reason, p_idempotency_key, p_actor)
  RETURNING id INTO v_ledger_id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, after_data)
  VALUES (p_actor, 'cash.adjustment', 'petty_cash_account', p_account_id::text,
          jsonb_build_object('amount', p_amount, 'reason', p_reason, 'ledger_id', v_ledger_id));
  RETURN v_ledger_id;
END $$;

-- Approve: debits the ledger exactly once, atomically with the status change.
CREATE FUNCTION fn_approve_expense(
  p_expense_id uuid, p_actor uuid, p_expected_version integer DEFAULT NULL,
  p_allow_overdraft boolean DEFAULT false, p_note text DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  e           expenses%ROWTYPE;
  v_acct      petty_cash_accounts%ROWTYPE;
  v_balance   numeric(14,2);
  v_round     integer;
  v_ledger_id bigint;
BEGIN
  PERFORM assert_general_manager(p_actor);

  SELECT * INTO e FROM expenses WHERE id = p_expense_id FOR UPDATE;   -- serialises concurrent approvals
  IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;
  IF e.status NOT IN ('pending_approval', 'needs_review') THEN
    RAISE EXCEPTION 'EXPENSE_NOT_APPROVABLE: status is %', e.status;
  END IF;
  IF p_expected_version IS NOT NULL AND e.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION: expected %, current %', p_expected_version, e.version;
  END IF;
  IF EXISTS (SELECT 1 FROM duplicate_flags WHERE expense_id = e.id AND status = 'open') THEN
    RAISE EXCEPTION 'DUPLICATE_UNRESOLVED: resolve the suspected-duplicate flag first';
  END IF;
  IF EXISTS (SELECT 1 FROM duplicate_flags WHERE expense_id = e.id AND status = 'confirmed_duplicate') THEN
    RAISE EXCEPTION 'DUPLICATE_CONFIRMED: this expense was confirmed as a duplicate; reject it';
  END IF;

  SELECT * INTO v_acct FROM petty_cash_accounts WHERE site_id = e.site_id FOR UPDATE;  -- serialises balance checks
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: site has no petty cash account'; END IF;
  IF NOT v_acct.is_active THEN RAISE EXCEPTION 'ACCOUNT_INACTIVE'; END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_balance FROM ledger_transactions WHERE account_id = v_acct.id;
  IF v_balance - e.amount < 0 THEN
    IF NOT p_allow_overdraft THEN
      RAISE EXCEPTION 'INSUFFICIENT_BALANCE: balance % is below expense amount %', v_balance, e.amount;
    ELSIF length(btrim(coalesce(p_note, ''))) < 5 THEN
      RAISE EXCEPTION 'OVERDRAFT_NOTE_REQUIRED: approving beyond the balance needs a documented reason';
    END IF;
  END IF;

  v_round := e.approval_round + 1;
  UPDATE expenses
     SET status = 'approved', approval_round = v_round, reviewed_by = p_actor,
         reviewed_at = now(), rejection_reason = NULL
   WHERE id = e.id;

  INSERT INTO ledger_transactions (account_id, txn_type, amount, expense_id, approval_round, reason, created_by)
  VALUES (v_acct.id, 'expense_approved', -e.amount, e.id, v_round, p_note, p_actor)
  RETURNING id INTO v_ledger_id;

  INSERT INTO approval_records (expense_id, actor_id, decision, reason, approval_round)
  VALUES (e.id, p_actor, 'approved', p_note, v_round);

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (p_actor, 'expense.approve', 'expense', e.id::text,
          jsonb_build_object('status', e.status, 'balance_before', v_balance),
          jsonb_build_object('status', 'approved', 'amount', e.amount, 'site_id', e.site_id,
                             'ledger_id', v_ledger_id, 'overdraft', (v_balance - e.amount < 0)));
  RETURN v_ledger_id;
END $$;

CREATE FUNCTION fn_reject_expense(
  p_expense_id uuid, p_actor uuid, p_reason text, p_expected_version integer DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE e expenses%ROWTYPE;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: a rejection needs a reason';
  END IF;
  SELECT * INTO e FROM expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;
  IF e.status NOT IN ('pending_approval', 'needs_review') THEN
    RAISE EXCEPTION 'EXPENSE_NOT_REJECTABLE: status is %', e.status;
  END IF;
  IF p_expected_version IS NOT NULL AND e.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION: expected %, current %', p_expected_version, e.version;
  END IF;

  UPDATE expenses
     SET status = 'rejected', rejection_reason = p_reason, reviewed_by = p_actor, reviewed_at = now()
   WHERE id = e.id;
  INSERT INTO approval_records (expense_id, actor_id, decision, reason)
  VALUES (e.id, p_actor, 'rejected', p_reason);
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (p_actor, 'expense.reject', 'expense', e.id::text,
          jsonb_build_object('status', e.status),
          jsonb_build_object('status', 'rejected', 'reason', p_reason));
END $$;

CREATE FUNCTION fn_flag_expense(
  p_expense_id uuid, p_actor uuid, p_reason text, p_expected_version integer DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE e expenses%ROWTYPE;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: flagging needs a reason';
  END IF;
  SELECT * INTO e FROM expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;
  IF e.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'EXPENSE_NOT_FLAGGABLE: status is %', e.status;
  END IF;
  IF p_expected_version IS NOT NULL AND e.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION: expected %, current %', p_expected_version, e.version;
  END IF;

  UPDATE expenses
     SET status = 'needs_review', needs_review_reasons = array_append(needs_review_reasons, p_reason)
   WHERE id = e.id;
  INSERT INTO approval_records (expense_id, actor_id, decision, reason)
  VALUES (e.id, p_actor, 'flagged', p_reason);
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (p_actor, 'expense.flag', 'expense', e.id::text,
          jsonb_build_object('status', e.status),
          jsonb_build_object('status', 'needs_review', 'reason', p_reason));
END $$;

-- Reopen an approved expense: posts an exact reversal, then returns it to review.
CREATE FUNCTION fn_reopen_expense(p_expense_id uuid, p_actor uuid, p_reason text)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  e           expenses%ROWTYPE;
  v_acct      petty_cash_accounts%ROWTYPE;
  v_debit     ledger_transactions%ROWTYPE;
  v_ledger_id bigint;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF length(btrim(coalesce(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: reopening an approved expense needs a documented reason';
  END IF;
  SELECT * INTO e FROM expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;
  IF e.status <> 'approved' THEN
    RAISE EXCEPTION 'EXPENSE_NOT_APPROVED: status is %', e.status;
  END IF;

  SELECT * INTO v_acct FROM petty_cash_accounts WHERE site_id = e.site_id FOR UPDATE;
  SELECT * INTO v_debit FROM ledger_transactions
   WHERE expense_id = e.id AND txn_type = 'expense_approved' AND approval_round = e.approval_round;
  IF NOT FOUND THEN RAISE EXCEPTION 'LEDGER_DEBIT_NOT_FOUND'; END IF;

  INSERT INTO ledger_transactions
    (account_id, txn_type, amount, expense_id, approval_round, reverses_ledger_id, reason, created_by)
  VALUES (v_acct.id, 'expense_reversal', -v_debit.amount, e.id, e.approval_round, v_debit.id, p_reason, p_actor)
  RETURNING id INTO v_ledger_id;

  UPDATE expenses
     SET status = 'needs_review', reviewed_by = NULL, reviewed_at = NULL,
         needs_review_reasons = array_append(needs_review_reasons, 'reopened: ' || p_reason)
   WHERE id = e.id;
  INSERT INTO approval_records (expense_id, actor_id, decision, reason, approval_round)
  VALUES (e.id, p_actor, 'reopened', p_reason, e.approval_round);
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (p_actor, 'expense.reopen', 'expense', e.id::text,
          jsonb_build_object('status', 'approved', 'amount', e.amount),
          jsonb_build_object('status', 'needs_review', 'reason', p_reason, 'reversal_ledger_id', v_ledger_id));
  RETURN v_ledger_id;
END $$;

CREATE FUNCTION fn_resolve_duplicate(
  p_flag_id bigint, p_actor uuid, p_status duplicate_status, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f duplicate_flags%ROWTYPE;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF p_status = 'open' THEN RAISE EXCEPTION 'INVALID_STATUS: resolve to confirmed_duplicate or dismissed'; END IF;
  SELECT * INTO f FROM duplicate_flags WHERE id = p_flag_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FLAG_NOT_FOUND'; END IF;
  UPDATE duplicate_flags
     SET status = p_status, reviewed_by = p_actor, reviewed_at = now(), review_note = p_note
   WHERE id = p_flag_id;
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (p_actor, 'duplicate.resolve', 'duplicate_flag', p_flag_id::text,
          jsonb_build_object('status', f.status),
          jsonb_build_object('status', p_status, 'note', p_note));
END $$;

-- ---------------------------------------------------------------------
-- Site / project lifecycle.
-- A site that has receipts or cash history is never deleted: it is CLOSED
-- (remaining cash settled to zero, history kept, new receipts blocked) and
-- can be reopened. Only a site with no history at all can be deleted.
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_create_site(
  p_code text, p_name_en text, p_name_ar text, p_city text, p_kind text,
  p_initial_amount numeric, p_actor uuid, p_idempotency_key text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_site    uuid;
  v_account uuid;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF p_initial_amount IS NOT NULL AND p_initial_amount <> 0
     AND (p_initial_amount < 0 OR scale(p_initial_amount) > 2) THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: opening cash must be positive with at most 2 decimals';
  END IF;

  INSERT INTO sites (code, name_en, name_ar, city, kind)
  VALUES (upper(btrim(p_code)), btrim(p_name_en),
          coalesce(nullif(btrim(p_name_ar), ''), btrim(p_name_en)),
          nullif(btrim(p_city), ''), p_kind)
  RETURNING id INTO v_site;
  INSERT INTO petty_cash_accounts (site_id) VALUES (v_site) RETURNING id INTO v_account;

  IF coalesce(p_initial_amount, 0) > 0 THEN
    PERFORM fn_post_cash_movement(v_account, 'initial', p_initial_amount, p_actor,
              coalesce(p_idempotency_key, 'site-open-' || v_site::text), NULL, 'Opening allocation');
  END IF;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, after_data)
  VALUES (p_actor, 'site.create', 'site', v_site::text,
          jsonb_build_object('code', upper(btrim(p_code)), 'name', btrim(p_name_en), 'kind', p_kind,
                             'opening_amount', coalesce(p_initial_amount, 0)));
  RETURN v_site;
END $$;

-- Returns the balance that was settled to zero.
CREATE FUNCTION fn_close_site(p_site_id uuid, p_actor uuid, p_reason text)
RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_site    sites%ROWTYPE;
  v_acct    petty_cash_accounts%ROWTYPE;
  v_open    integer;
  v_balance numeric(14,2);
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF length(btrim(coalesce(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: closing a site needs a documented reason';
  END IF;
  SELECT * INTO v_site FROM sites WHERE id = p_site_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SITE_NOT_FOUND'; END IF;
  IF NOT v_site.is_active THEN RAISE EXCEPTION 'SITE_ALREADY_INACTIVE'; END IF;
  SELECT * INTO v_acct FROM petty_cash_accounts WHERE site_id = p_site_id FOR UPDATE;

  SELECT count(*) INTO v_open FROM expenses
   WHERE site_id = p_site_id AND status IN ('draft', 'processing', 'pending_approval', 'needs_review');
  IF v_open > 0 THEN
    RAISE EXCEPTION 'OPEN_EXPENSES: % receipt(s) still awaiting a decision; approve or reject them first', v_open;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_balance FROM ledger_transactions WHERE account_id = v_acct.id;
  IF v_balance <> 0 THEN
    INSERT INTO ledger_transactions (account_id, txn_type, amount, reason, idempotency_key, created_by)
    VALUES (v_acct.id, 'adjustment', -v_balance, 'Site closed: remaining balance settled to zero',
            'site-close-' || p_site_id::text || '-' || gen_random_uuid()::text, p_actor);
  END IF;

  UPDATE sites SET is_active = false, closed_at = now(), closure_reason = p_reason, updated_at = now()
   WHERE id = p_site_id;
  UPDATE petty_cash_accounts SET is_active = false WHERE id = v_acct.id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (p_actor, 'site.close', 'site', p_site_id::text,
          jsonb_build_object('balance_before', v_balance),
          jsonb_build_object('reason', p_reason, 'settled', v_balance));
  RETURN v_balance;
END $$;

CREATE FUNCTION fn_reopen_site(p_site_id uuid, p_actor uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_site sites%ROWTYPE;
BEGIN
  PERFORM assert_general_manager(p_actor);
  IF length(btrim(coalesce(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: reopening a site needs a documented reason';
  END IF;
  SELECT * INTO v_site FROM sites WHERE id = p_site_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SITE_NOT_FOUND'; END IF;
  IF v_site.is_active THEN RAISE EXCEPTION 'SITE_ALREADY_ACTIVE'; END IF;
  UPDATE sites SET is_active = true, closed_at = NULL, closure_reason = NULL, updated_at = now()
   WHERE id = p_site_id;
  UPDATE petty_cash_accounts SET is_active = true WHERE site_id = p_site_id;
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, after_data)
  VALUES (p_actor, 'site.reopen', 'site', p_site_id::text, jsonb_build_object('reason', p_reason));
END $$;

CREATE FUNCTION fn_delete_site(p_site_id uuid, p_actor uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_site sites%ROWTYPE;
  v_acct petty_cash_accounts%ROWTYPE;
BEGIN
  PERFORM assert_general_manager(p_actor);
  SELECT * INTO v_site FROM sites WHERE id = p_site_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SITE_NOT_FOUND'; END IF;
  SELECT * INTO v_acct FROM petty_cash_accounts WHERE site_id = p_site_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM expenses WHERE site_id = p_site_id)
     OR (v_acct.id IS NOT NULL AND EXISTS (SELECT 1 FROM ledger_transactions WHERE account_id = v_acct.id)) THEN
    RAISE EXCEPTION 'SITE_HAS_HISTORY: this site has receipts or cash history and cannot be deleted; close it instead';
  END IF;
  DELETE FROM user_sites WHERE site_id = p_site_id;
  DELETE FROM petty_cash_accounts WHERE site_id = p_site_id;
  DELETE FROM sites WHERE id = p_site_id;
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data)
  VALUES (p_actor, 'site.delete', 'site', p_site_id::text,
          jsonb_build_object('code', v_site.code, 'name', v_site.name_en, 'kind', v_site.kind));
END $$;

-- Functions are not callable by everyone by default; roles.sql grants EXECUTE to the app role.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'fn\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
  END LOOP;
END $$;
