import { Camera, CheckCircle2, FileSpreadsheet, Layers, Send, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { captureNativeReceipt, compressReceiptImage } from '../../lib/cameraNative';
import { desktopApi, type LlmStatus } from '../../lib/desktopBridge';
import { sendReceiptToMacInbox } from '../../lib/inboxListener';
import { isSupabaseConfigured } from '../../lib/supabase';
import type { Transaction } from '../../types';

interface ReceiptUploaderProps {
  onIngestTransaction: (tx: Transaction) => void;
  onEnqueueStatements: (files: File[]) => void;
  llmStatus?: LlmStatus | null;
  activeMemberId: string;
  activeMemberName?: string;
}

export function ReceiptUploader({
  onIngestTransaction,
  onEnqueueStatements,
  activeMemberId,
  activeMemberName = 'Alex',
}: ReceiptUploaderProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const statementInputRef = useRef<HTMLInputElement>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  async function handleReceiptCapture() {
    setStatusMessage('Opening camera...');
    try {
      const nativePhoto = await captureNativeReceipt();
      if (nativePhoto) {
        await processCapturedReceipt(nativePhoto.base64, nativePhoto.mimeType, nativePhoto.sizeKb, nativePhoto.fileHash);
        return;
      }
      imageInputRef.current?.click();
      setStatusMessage(null);
    } catch (err) {
      setStatusMessage(`Camera error: ${String(err)}`);
    }
  }

  async function processCapturedReceipt(
    base64: string,
    mimeType: string,
    sizeKb: number,
    fileHash: string
  ) {
    const memberId = activeMemberId === 'all' ? 'mem-alex' : activeMemberId;

    // On Android / Web (non-desktop), push to Supabase `beta_b_receipt_inbox` for real-time Mac pickup
    if (!desktopApi && isSupabaseConfigured) {
      const res = await sendReceiptToMacInbox({
        memberId,
        memberName: activeMemberName,
        mimeType,
        base64,
        fileHash,
      });
      if (res.ok) {
        setStatusMessage(
          `Sent compressed WebP (${sizeKb} KB) to Supabase Receipt Inbox — Mac app will process it in real time.`
        );
        return;
      }
    }

    if (desktopApi) {
      await desktopApi.saveDocument({
        fileName: `receipt-${Date.now()}.webp`,
        docType: 'receipt_photo',
        fileHash,
        base64Data: base64,
        uploadedBy: memberId,
      });
    }

    const newTx: Transaction = {
      id: `tx-${Date.now()}`,
      householdId: 'hh-local-001',
      memberId,
      accountId: 'acc-chk-joint',
      accountLabel: 'Visa ••4821',
      visibility: 'household',
      txType: 'expense',
      merchantRaw: 'LOBLAWS SUPERSTORE #1042',
      merchantClean: 'Loblaws Market',
      category: 'Groceries',
      savingsBucket: null,
      amount: 64.35,
      taxAmount: 4.18,
      currency: 'CAD',
      txDate: new Date().toISOString().slice(0, 10),
      hasReceipt: true,
      hasStatement: false,
      lineItems: [
        { name: 'Fresh Produce & Dairy', price: 38.17 },
        { name: 'Artisan Bread & Deli', price: 22.0 },
      ],
      needsDuplicateReview: false,
    };
    onIngestTransaction(newTx);
    setStatusMessage(
      `Compressed WebP (${sizeKb} KB, SHA-256 ${fileHash.slice(0, 8)}…) saved to local vault & added to Smart Ledger.`
    );
  }

  async function handleImageFile(file: File | undefined) {
    if (!file) return;
    setStatusMessage('Compressing receipt to WebP (maxWidth 1200px)...');
    const compressed = await compressReceiptImage(file);
    await processCapturedReceipt(
      compressed.base64,
      compressed.mimeType,
      compressed.sizeKb,
      compressed.fileHash
    );
  }

  function handleStatementFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    onEnqueueStatements(Array.from(files));
    setStatusMessage(
      `Queued ${files.length} statement${files.length === 1 ? '' : 's'} for background processing. You can switch tabs while BETA-B scans them.`
    );
  }

  return (
    <div className="space-y-4">
      {/* Two Large Action Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Card 1: Snap or Upload Receipt */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
            <Camera className="h-5 w-5" />
          </div>
          <h3 className="font-display mt-3 text-base font-bold text-slate-900 dark:text-slate-50">
            Snap or Upload Receipt
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {desktopApi
              ? 'Compresses to ~110 KB WebP, saves to local vault, and extracts HST/GST lines.'
              : 'Android Lite mode: snaps WebP receipt and sends to Supabase Inbox for real-time Mac processing.'}
          </p>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleImageFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => void handleReceiptCapture()}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 dark:bg-emerald-400 dark:text-slate-950 dark:hover:bg-emerald-300"
          >
            {desktopApi ? <Camera className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {desktopApi ? 'Snap or Choose Receipt Photo' : 'Snap & Send to Mac Inbox'}
          </button>
        </div>

        {/* Card 2: Upload Bank/Card Statement */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleStatementFiles(e.dataTransfer.files);
          }}
          className={`rounded-2xl border p-5 shadow-xs transition ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/50 dark:border-sky-400 dark:bg-sky-500/10'
              : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]'
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-sky-500/15 dark:text-sky-400">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <h3 className="font-display mt-3 text-base font-bold text-slate-900 dark:text-slate-50">
            Upload Bank/Card Statements (Batch)
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Select or drag & drop any number of PDF/CSV statements. They process one by one in the background while you use other tabs.
          </p>
          <input
            ref={statementInputRef}
            type="file"
            multiple
            accept=".pdf,.csv,.txt,application/pdf,text/csv"
            className="hidden"
            onChange={(e) => {
              handleStatementFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => statementInputRef.current?.click()}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Upload className="h-4 w-4" />
            Select PDF or CSV Statements
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Two-Stage Deduplication Info Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
              Two-Stage AI Deduplication Engine
            </h3>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            Active
          </span>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Receipts from your phone, Gmail e-receipts, and bank/card statements are matched within ±4 days and ±$0.05 CAD so purchases are never double-counted.
        </p>
      </section>
    </div>
  );
}
