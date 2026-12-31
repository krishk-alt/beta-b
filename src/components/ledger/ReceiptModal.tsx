import { CheckCircle2, FileCheck2, Receipt, ShieldAlert, X } from 'lucide-react';
import { formatCAD } from '../../lib/format';
import type { HouseholdMember, Transaction } from '../../types';

interface ReceiptModalProps {
  transaction: Transaction | null;
  member?: HouseholdMember;
  onClose: () => void;
  onResolveDuplicate: (txId: string, action: 'merge' | 'keep') => void;
}

export function ReceiptModal({
  transaction,
  member,
  onClose,
  onResolveDuplicate,
}: ReceiptModalProps) {
  if (!transaction) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Transaction Details"
    >
      <div className="w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                {transaction.merchantClean}
              </h3>
              <p className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                {transaction.txDate} • {transaction.accountLabel} • {member?.displayName ?? 'Household'}
              </p>
              {transaction.sourceFileName && (
                <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Source statement: <span className="font-semibold text-slate-700 dark:text-slate-200">{transaction.sourceFileName}</span>
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Amount & Tax Breakdown */}
        <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Amount (CAD)
            </p>
            <p className="font-mono-num mt-0.5 text-2xl font-bold text-slate-900 dark:text-slate-50">
              {formatCAD(transaction.amount)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              HST / GST Extracted
            </p>
            <p className="font-mono-num mt-0.5 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatCAD(transaction.taxAmount)}
            </p>
          </div>
        </div>

        {/* Two-Stage Deduplication Proof */}
        {transaction.mergedSourceBadge && (
          <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
              <FileCheck2 className="h-4 w-4" />
              <span>
                Two-Stage Deduplication Verified ({Math.round((transaction.dedupeConfidence ?? 0.95) * 100)}% match)
              </span>
            </div>
            <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300/90">
              {transaction.dedupeReason}
            </p>
          </div>
        )}

        {/* Ambiguous Duplicate Review */}
        {transaction.needsDuplicateReview && (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
              <ShieldAlert className="h-4 w-4" />
              <span>Possible Duplicate Detected ({Math.round((transaction.dedupeConfidence ?? 0.72) * 100)}%)</span>
            </div>
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-200/90">
              {transaction.dedupeReason}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => onResolveDuplicate(transaction.id, 'merge')}
                className="flex-1 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-amber-700"
              >
                Merge with Statement
              </button>
              <button
                type="button"
                onClick={() => onResolveDuplicate(transaction.id, 'keep')}
                className="flex-1 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-50 dark:border-amber-500/40 dark:bg-slate-900 dark:text-amber-200"
              >
                Keep Separate
              </button>
            </div>
          </div>
        )}

        {/* Itemized Receipt Lines */}
        <div className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Itemized Receipt Lines ({transaction.lineItems.length})
          </h4>
          {transaction.lineItems.length > 0 ? (
            <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {transaction.lineItems.map((item, idx) => (
                <li key={idx} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                  <span className="text-slate-700 dark:text-slate-200">{item.name}</span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-50">
                    {formatCAD(item.price)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Statement-only entry. Upload a photo receipt or run Gmail Scan to attach itemized lines.
            </p>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            AES-256-GCM Encrypted Vault
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
