import { Check, Lightbulb, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { desktopApi, type ExpenseCutSuggestion, type LlmStatus } from '../../lib/desktopBridge';
import { formatCAD } from '../../lib/format';
import type { BudgetItem, Transaction } from '../../types';

interface ExpenseCutsCardProps {
  transactions: Transaction[];
  budgets: BudgetItem[];
  monthlyIncome: number;
  llmStatus: LlmStatus | null;
  onApplyBudgetCut: (category: string, monthlySavings: number) => void;
}

function buildFallbackSuggestions(
  transactions: Transaction[],
  budgets: BudgetItem[]
): ExpenseCutSuggestion[] {
  const expenses = transactions.filter((t) => t.txType === 'expense');
  const byCat = new Map<string, number>();
  for (const tx of expenses) {
    byCat.set(tx.category, (byCat.get(tx.category) ?? 0) + tx.amount);
  }

  const ranked = Array.from(byCat.entries())
    .filter(([cat]) => cat !== 'Housing')
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  if (ranked.length === 0) {
    return budgets
      .filter((b) => b.category !== 'Housing')
      .slice(0, 3)
      .map((b, i) => {
        const monthly = Math.max(25, Math.round(b.monthlyLimit * 0.15));
        return {
          id: `cut-fb-${i}`,
          title: `Reduce ${b.category} cap by 15%`,
          category: b.category,
          monthlySavings: monthly,
          fiveYearImpact: monthly * 60,
          reason: `Trimming your ${b.category} budget from ${formatCAD(b.monthlyLimit)} adds ${formatCAD(monthly)}/mo to savings.`,
        };
      });
  }

  return ranked.map(([cat, total], i) => {
    const monthly = Math.max(20, Math.round(total * 0.18));
    return {
      id: `cut-fb-${i}`,
      title: `Cut ${cat} spending by 18%`,
      category: cat,
      monthlySavings: monthly,
      fiveYearImpact: monthly * 60,
      reason: `${cat} is one of your top spending categories (${formatCAD(total)} tracked). Reducing it by 18% frees up ${formatCAD(monthly)}/mo.`,
    };
  });
}

export function ExpenseCutsCard({
  transactions,
  budgets,
  monthlyIncome,
  llmStatus,
  onApplyBudgetCut,
}: ExpenseCutsCardProps) {
  const [suggestions, setSuggestions] = useState<ExpenseCutSuggestion[]>([]);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  async function handleAnalyze() {
    setLoading(true);
    try {
      if (desktopApi && llmStatus?.mode === 'local' && llmStatus.available) {
        const res = await desktopApi.suggestExpenseCuts(monthlyIncome);
        setSuggestions(
          res.length > 0 ? res : buildFallbackSuggestions(transactions, budgets)
        );
      } else {
        setSuggestions(buildFallbackSuggestions(transactions, budgets));
      }
      setAppliedIds(new Set());
    } catch {
      setSuggestions(buildFallbackSuggestions(transactions, budgets));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
            <Lightbulb className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              Ways to Cut Down on Expenses
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Personalized savings tips based on your income ({formatCAD(monthlyIncome)}/mo) and expense patterns.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleAnalyze()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-400 dark:text-slate-950"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {loading ? 'Analyzing Income & Expenses...' : 'Suggest Expense Cuts'}
        </button>
      </div>

      {suggestions.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {suggestions.map((s) => {
            const applied = appliedIds.has(s.id);
            return (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                      {s.title}
                    </h4>
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono-num text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      +{formatCAD(s.monthlySavings)}/mo
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{s.reason}</p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-200/80 pt-2.5 text-xs dark:border-slate-800">
                  <span className="font-mono-num font-semibold text-indigo-700 dark:text-sky-300">
                    5-Yr Impact: +{formatCAD(s.fiveYearImpact)}
                  </span>
                  <button
                    type="button"
                    disabled={applied}
                    onClick={() => {
                      onApplyBudgetCut(s.category, s.monthlySavings);
                      setAppliedIds((prev) => new Set(prev).add(s.id));
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
                      applied
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900'
                    }`}
                  >
                    {applied ? (
                      <>
                        <Check className="h-3 w-3" /> Applied to Budget
                      </>
                    ) : (
                      'Apply to Budget'
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
