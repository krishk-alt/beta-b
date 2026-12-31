import { ArrowDownLeft, ArrowUpRight, PiggyBank, Target } from 'lucide-react';
import { formatCAD } from '../../lib/format';
import type { BudgetItem, FixedCost, Transaction } from '../../types';

interface SavingsBucketsProps {
  transactions: Transaction[];
  budgets: BudgetItem[];
  fixedCosts?: FixedCost[];
}

export function SavingsBuckets({ transactions, budgets, fixedCosts = [] }: SavingsBucketsProps) {
  const totalIncome = transactions
    .filter((t) => t.txType === 'income')
    .reduce((s, t) => s + t.amount, 0);

  const txExpenses = transactions
    .filter((t) => t.txType === 'expense')
    .reduce((s, t) => s + t.amount, 0);

  const totalFixedMonthly = fixedCosts.reduce((s, f) => s + f.monthlyAmount, 0);
  const totalExpenses = txExpenses + totalFixedMonthly;

  const totalSavings = transactions
    .filter((t) => t.txType === 'savings_contribution')
    .reduce((s, t) => s + t.amount, 0);

  const netSavings = Math.max(0, totalIncome - totalExpenses) + totalSavings;
  const totalBudgetLimit = budgets.reduce((s, b) => s + b.monthlyLimit, 0);
  const budgetUsedPct =
    totalBudgetLimit > 0 ? Math.min(100, Math.round((totalExpenses / totalBudgetLimit) * 100)) : 0;

  const cards = [
    {
      label: 'Income',
      subtitle: 'Employer direct deposits',
      amount: totalIncome,
      icon: ArrowDownLeft,
      accent: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
      bar: 'bg-emerald-600 dark:bg-emerald-400',
      progress: totalIncome > 0 ? 100 : 0,
    },
    {
      label: 'Expenses',
      subtitle:
        totalFixedMonthly > 0
          ? `Includes ${formatCAD(totalFixedMonthly)}/mo fixed costs`
          : 'Total tracked spending',
      amount: totalExpenses,
      icon: ArrowUpRight,
      accent: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
      bar: 'bg-rose-600 dark:bg-rose-400',
      progress: totalIncome > 0 ? Math.min(100, Math.round((totalExpenses / totalIncome) * 100)) : 0,
    },
    {
      label: 'Savings',
      subtitle: 'Net saved & contributions',
      amount: netSavings,
      icon: PiggyBank,
      accent: 'bg-indigo-50 text-indigo-700 dark:bg-sky-500/15 dark:text-sky-300',
      bar: 'bg-indigo-600 dark:bg-sky-400',
      progress: totalIncome > 0 ? Math.min(100, Math.round((netSavings / totalIncome) * 100)) : 0,
    },
    {
      label: 'Monthly Budget',
      subtitle: `${budgetUsedPct}% of ${formatCAD(totalBudgetLimit)} used`,
      amount: Math.max(0, totalBudgetLimit - totalExpenses),
      icon: Target,
      accent: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
      bar: 'bg-amber-500 dark:bg-amber-400',
      progress: budgetUsedPct,
    },
  ];

  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
          Income, Expenses, Savings & Budget
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Live summary from your ledger, fixed monthly costs, and category budgets
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#111827]"
            >
              <div className="flex items-center gap-2.5">
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${c.accent}`}>
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                    {c.label}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{c.subtitle}</p>
                </div>
              </div>

              <p className="font-mono-num mt-3 text-xl font-bold text-slate-900 dark:text-slate-50">
                {formatCAD(c.amount)}
              </p>

              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${c.bar}`}
                  style={{ width: `${c.progress}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {fixedCosts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-[#111827]">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            Fixed Monthly Expenses:
          </span>
          {fixedCosts.map((fc) => (
            <span
              key={fc.id}
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-800 dark:bg-rose-500/15 dark:text-rose-300"
            >
              <span>{fc.name}</span>
              <span className="font-mono-num font-bold">-{formatCAD(fc.monthlyAmount)}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
