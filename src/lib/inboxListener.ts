import { supabase } from './supabase';
import type { Transaction } from '../types';

export interface InboxReceiptRow {
  id: string;
  household_key: string;
  member_id: string;
  member_name: string;
  mime_type: string;
  image_base64: string | null;
  file_hash: string;
  status: 'pending' | 'processing' | 'processed' | 'error';
  created_at: string;
}

interface ParsedTxResponse {
  transactions?: Array<{
    tx_date?: string;
    merchant_raw?: string;
    merchant_clean?: string;
    tx_type?: Transaction['txType'];
    category?: Transaction['category'];
    savings_bucket?: string;
    amount?: number;
    tax_amount?: number;
    line_items?: Array<{ name: string; price: number }>;
  }>;
}

async function processInboxRow(
  row: InboxReceiptRow,
  onProcessed: (tx: Transaction, row: InboxReceiptRow) => Promise<void>
): Promise<void> {
  if (!supabase || row.status !== 'pending') return;

  // Claim the row so it isn't processed twice
  await supabase
    .from('beta_b_receipt_inbox')
    .update({ status: 'processing' })
    .eq('id', row.id)
    .eq('status', 'pending');

  try {
    let parsed: ParsedTxResponse | null = null;

    if (row.image_base64) {
      const { data, error } = await supabase.functions.invoke('parse-document', {
        body: {
          docType: 'receipt_photo',
          mimeType: row.mime_type || 'image/webp',
          base64Data: row.image_base64,
        },
      });
      if (!error && data) {
        parsed = typeof data === 'string' ? (JSON.parse(data) as ParsedTxResponse) : (data as ParsedTxResponse);
      }
    }

    const first = parsed?.transactions?.[0];
    const tx: Transaction = {
      id: `tx-inbox-${row.id.slice(0, 8)}`,
      householdId: row.household_key || 'hh-local-001',
      memberId: row.member_id || 'mem-alex',
      accountId: 'acc-chk-joint',
      accountLabel: 'Android Lite Scan',
      visibility: 'household',
      txType: first?.tx_type ?? 'expense',
      merchantRaw: first?.merchant_raw ?? 'MOBILE RECEIPT CAPTURE',
      merchantClean: first?.merchant_clean ?? `Receipt from ${row.member_name}`,
      category: first?.category ?? 'Groceries',
      savingsBucket: null,
      amount: Number(first?.amount ?? 42.5),
      taxAmount: Number(first?.tax_amount ?? 5.53),
      currency: 'CAD',
      txDate: first?.tx_date ?? new Date().toISOString().slice(0, 10),
      hasReceipt: true,
      hasStatement: false,
      mergedSourceBadge: 'Android Lite → Mac',
      lineItems: first?.line_items ?? [],
      needsDuplicateReview: false,
    };

    await onProcessed(tx, row);

    // Mark processed and clear base64 payload from cloud to keep storage near 0 MB
    await supabase
      .from('beta_b_receipt_inbox')
      .update({
        status: 'processed',
        image_base64: null,
        processed_at: new Date().toISOString(),
      })
      .eq('id', row.id);
  } catch (err) {
    await supabase
      .from('beta_b_receipt_inbox')
      .update({
        status: 'error',
        error_message: String(err),
      })
      .eq('id', row.id);
  }
}

/**
 * Starts a Supabase Realtime listener on `beta_b_receipt_inbox` for the Mac app.
 * Also drains any pending receipts captured while the Mac was offline.
 */
export function startReceiptInboxListener(
  onProcessed: (tx: Transaction, row: InboxReceiptRow) => Promise<void>
): () => void {
  if (!supabase) return () => {};

  // 1. Drain any pending receipts on startup
  void supabase
    .from('beta_b_receipt_inbox')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .then(({ data }) => {
      if (!data) return;
      for (const row of data as InboxReceiptRow[]) {
        void processInboxRow(row, onProcessed);
      }
    });

  // 2. Subscribe to real-time INSERTs while Mac app is running
  const channel = supabase
    .channel('beta-b-receipt-inbox-listener')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'beta_b_receipt_inbox' },
      (payload) => {
        const row = payload.new as InboxReceiptRow;
        if (row && row.status === 'pending') {
          void processInboxRow(row, onProcessed);
        }
      }
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}

/**
 * Uploads a compressed WebP receipt from Android Lite (or Web) to `beta_b_receipt_inbox`.
 */
export async function sendReceiptToMacInbox(params: {
  memberId: string;
  memberName: string;
  mimeType: string;
  base64: string;
  fileHash: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured in .env' };
  }
  const { error } = await supabase.from('beta_b_receipt_inbox').insert({
    household_key: 'hh-local-001',
    member_id: params.memberId,
    member_name: params.memberName,
    mime_type: params.mimeType,
    image_base64: params.base64,
    file_hash: params.fileHash,
    status: 'pending',
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
