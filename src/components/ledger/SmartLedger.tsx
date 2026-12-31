import { CheckCircle2, ChevronRight, FileText, HelpCircle, Layers, Search, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { ASSIGNABLE_CATEGORIES } from '../../lib/categories';
import { formatCAD } from '../../lib/format';
import type { CategoryType, HouseholdMember, Transaction } from '../../types';

interface SmartLedgerProps {
  transactions: Transaction[];
  members: HouseholdMember[];
  onSelectTransaction: (tx: Transaction) => void;
  onUpdateCategory?: (txId: string, category: CategoryType) => void;
}

export function SmartLedger({
  transactions,
  members,
  onSelectTransaction,
  onUpdateCategory,
}: SmartLedgerProps) {
  const [query, setQuery] = useState('');
  const [onlyUncategorized, setOnlyUncategorized] = useState(false);

  const uncategorizedCount = transactions.filter((t) => t.category === 'Uncategorized').length;

  const filtered = transactions.filter((tx) => {
    if (onlyUncategorized && tx.category !== 'Uncategorized') return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      tx.merchantClean.toLowerCase().includes(q) ||
      tx.category.toLowerCase().includes(q) ||
      tx.accountLabel.toLowerCase().includes(q) ||
      (tx.sourceFileName?.toLowerCase().includes(q) ?? false)
    );
  });

  const memberMap = new Map(members.map((m) => [m.id, m]));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
            Recent Verified Transactions
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Auto-categorized & deduplicated across receipts, Gmail, and bank statements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {uncategorizedCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyUncategorized((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                onlyUncategorized
                  ? 'bg-amber-600 text-white'
                  : 'border border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
              {onlyUncategorized ? 'Show All' : `${uncategorizedCount} Needs Category`}
            </button>
          )}
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search merchant or category..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-emerald-400"
            />
          </div>
        </div>
      </div>

      {uncategorizedCount > 0 && (
        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          {uncategorizedCount} transaction{uncategorizedCount === 1 ? '' : 's'} could not be auto-categorized. Pick a category below—BETA-B will learn it for all matching and future transactions.
        </p>
      )}

      <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
        {filtered.map((tx) => {
          const member = memberMap.get(tx.memberId);
          const isIncome = tx.txType === 'income';
          const isSavings = tx.txType === 'savings_contribution';

          return (
            <button
              key={tx.id}
              type="button"
              onClick={() => onSelectTransaction(tx)}
              className="flex w-full items-center justify-between gap-3 py-3.5 text-left transition hover:bg-slate-50/80 sm:px-2 sm:rounded-xl dark:hover:bg-slate-800/40"
            >
              <div className="flex min-w-0 items-center gap-3">
                {/* Member Avatar Badge */}
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-xs"
                  style={{ backgroundColor: member?.avatarColor ?? '#64748B' }}
                  title={member?.displayName ?? 'Household'}
                >
                  {member?.initials ?? 'HH'}
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-sm text-slate-900 dark:text-slate-50">
                      {tx.merchantClean}
                    </span>
                    {onUpdateCategory ? (
                      <select
                        value={tx.category}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          onUpdateCategory(tx.id, e.target.value as CategoryType);
                        }}
                        aria-label={`Category for ${tx.merchantClean}`}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold outline-none ${
                          tx.category === 'Uncategorized'
                            ? 'border border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-200'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {tx.category === 'Uncategorized' && (
                          <option value="Uncategorized">Uncategorized (Select...)</option>
                        )}
                        {ASSIGNABLE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {tx.category}
                      </span>
                    )}
                    {tx.mergedSourceBadge && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                        <Layers className="h-3 w-3" />
                        {tx.mergedSourceBadge}
                      </span>
                    )}
                    {tx.needsDuplicateReview && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        <ShieldAlert className="h-3 w-3" />
                        Review Duplicate
                      </span>
                    )}
                  </div>

                  <p className="font-mono-num mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {tx.txDate} • {tx.accountLabel}
                      {tx.taxAmount > 0 && ` • HST ${formatCAD(tx.taxAmount)}`}
                    </span>
                    {tx.sourceFileName && (
                      <span
                        className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        title={`Extracted from ${tx.sourceFileName}`}
                      >
                        <FileText className="h-3 w-3 shrink-0" />
                        {tx.sourceFileName}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="text-right">
                  <p
                    className={`font-mono-num text-sm font-bold ${
                      isIncome
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isSavings
                        ? 'text-indigo-600 dark:text-sky-400'
                        : 'text-slate-900 dark:text-slate-50'
                    }`}
                  >
                    {isIncome ? '+' : isSavings ? '→ ' : '-'}
                    {formatCAD(tx.amount)}
                  </p>
                  {tx.hasReceipt && tx.hasStatement && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" />0 duplicates
                    </span>
                  )}
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </div>
            </button>
          );
        })}

        {filtered.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {query.trim()
              ? `No transactions match "${query}".`
              : 'No transactions yet. Open Scan & Sync to upload a bank statement or snap a receipt.'}
          </p>
        )}
      </div>
    </section>
  );
}
