CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Households
CREATE TABLE IF NOT EXISTS beta_b_households (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'CAD',
  last_gmail_sync_at TIMESTAMPTZ,
  auto_purge_raw_statements BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Household Members (Enforces Max 10 Users per Household)
CREATE TABLE IF NOT EXISTS beta_b_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'adult', 'dependent')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(household_id, user_id)
);

CREATE OR REPLACE FUNCTION enforce_max_beta_b_members()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM beta_b_members WHERE household_id = NEW.household_id) >= 10 THEN
    RAISE EXCEPTION 'BETA-B Error: A household cannot exceed 10 members.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_max_beta_b_members ON beta_b_members;
CREATE TRIGGER trg_max_beta_b_members
BEFORE INSERT ON beta_b_members
FOR EACH ROW EXECUTE FUNCTION enforce_max_beta_b_members();

-- 3. Financial Accounts & Canadian Savings Buckets
CREATE TABLE IF NOT EXISTS beta_b_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  member_id UUID REFERENCES beta_b_members(id) ON DELETE SET NULL,
  is_shared BOOLEAN NOT NULL DEFAULT true,
  account_name TEXT NOT NULL,
  institution TEXT,
  last4 TEXT,
  bucket_type TEXT NOT NULL CHECK (bucket_type IN (
    'TFSA', 'RRSP', 'RESP', 'Investments', 'Checking', 'Savings', 'Credit Card'
  )),
  current_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Encrypted Document Metadata
CREATE TABLE IF NOT EXISTS beta_b_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES beta_b_members(id),
  doc_type TEXT NOT NULL CHECK (doc_type IN ('receipt_photo', 'gmail_receipt', 'bank_statement', 'cc_statement')),
  storage_key TEXT,
  file_hash TEXT NOT NULL,
  statement_period_start DATE,
  statement_period_end DATE,
  status TEXT NOT NULL DEFAULT 'processed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(household_id, file_hash)
);

-- 5. Unified Smart Ledger (Merged Receipts + Statements)
CREATE TABLE IF NOT EXISTS beta_b_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  member_id UUID REFERENCES beta_b_members(id),
  account_id UUID REFERENCES beta_b_accounts(id),
  visibility TEXT NOT NULL DEFAULT 'household' CHECK (visibility IN ('household', 'private')),
  tx_type TEXT NOT NULL CHECK (tx_type IN ('income', 'expense', 'transfer', 'savings_contribution')),
  merchant_raw TEXT,
  merchant_clean TEXT NOT NULL,
  category TEXT NOT NULL,
  savings_bucket TEXT CHECK (savings_bucket IN ('TFSA', 'RRSP', 'RESP', 'Investments', 'Checking', 'Savings', NULL)),
  amount NUMERIC(12,2) NOT NULL,
  tax_amount NUMERIC(12,2) DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  tx_date DATE NOT NULL,
  receipt_doc_id UUID REFERENCES beta_b_documents(id) ON DELETE SET NULL,
  statement_doc_id UUID REFERENCES beta_b_documents(id) ON DELETE SET NULL,
  line_items JSONB DEFAULT '[]'::jsonb,
  needs_duplicate_review BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_beta_b_tx_dedupe_lookup ON beta_b_transactions (household_id, tx_date, amount);

-- 6. AI-Generated & Custom Budgets
CREATE TABLE IF NOT EXISTS beta_b_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  member_id UUID REFERENCES beta_b_members(id),
  category TEXT NOT NULL,
  monthly_limit NUMERIC(12,2) NOT NULL,
  is_ai_generated BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Row-Level Security (RLS)
ALTER TABLE beta_b_households ENABLE ROW LEVEL SECURITY;
ALTER TABLE beta_b_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE beta_b_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE beta_b_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE beta_b_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE beta_b_budgets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "BETA-B members can view their household" ON beta_b_households;
CREATE POLICY "BETA-B members can view their household"
  ON beta_b_households FOR SELECT
  USING (id IN (SELECT household_id FROM beta_b_members WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "BETA-B members can view household roster" ON beta_b_members;
CREATE POLICY "BETA-B members can view household roster"
  ON beta_b_members FOR SELECT
  USING (household_id IN (SELECT household_id FROM beta_b_members WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "BETA-B members can view shared or own private transactions" ON beta_b_transactions;
CREATE POLICY "BETA-B members can view shared or own private transactions"
  ON beta_b_transactions FOR SELECT
  USING (
    household_id IN (SELECT household_id FROM beta_b_members WHERE user_id = auth.uid())
    AND (
      visibility = 'household'
      OR member_id IN (SELECT id FROM beta_b_members WHERE user_id = auth.uid())
    )
  );
