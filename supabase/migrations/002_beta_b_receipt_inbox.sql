-- Receipt Inbox for Android Lite Camera -> Mac Desktop Real-Time Processing
CREATE TABLE IF NOT EXISTS beta_b_receipt_inbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_key TEXT NOT NULL DEFAULT 'hh-local-001',
  member_id TEXT NOT NULL DEFAULT 'mem-alex',
  member_name TEXT NOT NULL DEFAULT 'Alex',
  mime_type TEXT NOT NULL DEFAULT 'image/webp',
  image_base64 TEXT,
  file_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'processed', 'error')),
  error_message TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_beta_b_inbox_status ON beta_b_receipt_inbox (status, created_at);

ALTER TABLE beta_b_receipt_inbox ENABLE ROW LEVEL SECURITY;

-- Allow anon/authenticated household clients to insert & sync inbox receipts
DROP POLICY IF EXISTS "Allow BETA-B inbox access" ON beta_b_receipt_inbox;
CREATE POLICY "Allow BETA-B inbox access"
  ON beta_b_receipt_inbox
  FOR ALL
  USING (true)
  WITH CHECK (true);

-- Enable Realtime INSERT/UPDATE events for the Mac desktop listener
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'beta_b_receipt_inbox'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE beta_b_receipt_inbox;
  END IF;
END $$;
