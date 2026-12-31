import { Sparkles, TrendingUp, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCAD } from '../../lib/format';
import type { BudgetItem, FinancialAccount, FixedCost } from '../../types';

interface ProjectionSimProps {
  budgets: BudgetItem[];
  fixedCosts?: FixedCost[];
  onUpdateBudgetLimit: (id: string, newLimit: number) => void;
  onAutoGenerateBudgets: () => Promise<string | void> | void;
  accounts: FinancialAccount[];
  scopeLabel: string;
  isIndividualScope: boolean;
  onToggleScopeMode: () => void;
  isDark: boolean;
  dependentsCount: number;
}

export function ProjectionSim({
  budgets,
  fixedCosts = [],
  onUpdateBudgetLimit,
  onAutoGenerateBudgets,
  accounts,
  scopeLabel,
  isIndividualScope,
  onToggleScopeMode,
  isDark,
}: ProjectionSimProps) {
  const [monthlyExtraSavings, setMonthlyExtraSavings] = useState(400);
  const [aiBannerMsg, setAiBannerMsg] = useState<string | null>(null);

  const fixedByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const fc of fixedCosts) {
      map.set(fc.category, (map.get(fc.category) ?? 0) + fc.monthlyAmount);
    }
    return map;
  }, [fixedCosts]);

  const totalFixedMonthly = fixedCosts.reduce((s, f) => s + f.monthlyAmount, 0);
  const totalMonthlyBudget = budgets.reduce((s, b) => {
    const floor = fixedByCategory.get(b.category) ?? 0;
    return s + Math.max(floor, b.monthlyLimit);
  }, 0);
  const totalAiBaseline = budgets.reduce((s, b) => s + b.aiRecommendedLimit, 0);
  const monthlySavings = Math.max(0, totalAiBaseline - totalMonthlyBudget) + monthlyExtraSavings;
  const startingSavings = useMemo(
    () => accounts.reduce((s, a) => s + a.currentBalance, 0),
    [accounts]
  );

  // 5-Year (Year 1 - Year 5) projection for Savings and Expenses only
  const projectionData = useMemo(() => {
    const years = ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5'];
    return years.map((year, idx) => {
      const y = idx + 1;
      const annualExpenses = Math.round(totalMonthlyBudget * 12 * Math.pow(1.025, idx));
      const cumulativeSavings = Math.round(startingSavings + monthlySavings * 12 * y * Math.pow(1.04, idx));
      return {
        year,
        Savings: cumulativeSavings,
        Expenses: annualExpenses,
      };
    });
  }, [startingSavings, monthlySavings, totalMonthlyBudget]);

  const endingYear5 = projectionData[projectionData.length - 1];
  const fiveYearTotalExpenses = projectionData.reduce((s, p) => s + p.Expenses, 0);

  return (
    <div className="space-y-4">
      {/* Auto-Generate Budget Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-indigo-50 p-5 dark:border-emerald-500/30 dark:from-emerald-500/10 dark:to-sky-500/10">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              AI Budget & 5-Year Savings & Expense Forecast
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Projects 5 years of cumulative savings and annual expenses from your monthly budgets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleScopeMode}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Users className="h-3.5 w-3.5" />
            {isIndividualScope ? `Viewing: ${scopeLabel}` : 'Viewing: Household Total'}
          </button>

          <button
            type="button"
            onClick={() => {
              setAiBannerMsg('Generating budgets...');
              void Promise.resolve(onAutoGenerateBudgets()).then((msg) => {
                setAiBannerMsg(
                  typeof msg === 'string' && msg
                    ? msg
                    : 'Reset category caps to 12-month baselines.'
                );
              });
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 dark:bg-emerald-400 dark:text-slate-950 dark:hover:bg-emerald-300"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Auto-Generate Budget from Statements
          </button>
        </div>
      </div>

      {aiBannerMsg && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          {aiBannerMsg}
        </p>
      )}

      {/* Interactive Category Sliders + 5-Year Savings & Expense Chart */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Budget Sliders */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5 dark:border-slate-800 dark:bg-[#111827]">
          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
            Monthly Expense Caps
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Adjust category budgets to see the 5-year impact on savings and expenses
          </p>

          <div className="mt-4 space-y-4">
            {budgets.map((b) => {
              const fixedFloor = fixedByCategory.get(b.category) ?? 0;
              const effectiveLimit = Math.max(fixedFloor, b.monthlyLimit);
              const sliderMin = fixedFloor > 0 ? fixedFloor : Math.max(50, Math.round(b.aiRecommendedLimit * 0.5));
              const sliderMax = Math.max(sliderMin + 500, Math.round(b.aiRecommendedLimit * 2), effectiveLimit);

              return (
                <div key={b.id}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {b.category}
                      {fixedFloor > 0 && (
                        <span className="ml-1.5 text-[10px] font-normal text-emerald-700 dark:text-emerald-400">
                          (Fixed min: {formatCAD(fixedFloor)})
                        </span>
                      )}
                    </span>
                    <span className="font-mono-num font-bold text-slate-900 dark:text-slate-50">
                      {formatCAD(effectiveLimit)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={sliderMin}
                    max={sliderMax}
                    step={10}
                    value={effectiveLimit}
                    onChange={(e) =>
                      onUpdateBudgetLimit(b.id, Math.max(fixedFloor, Number(e.target.value)))
                    }
                    className="mt-1.5 h-1.5 w-full cursor-pointer accent-emerald-600 dark:accent-emerald-400"
                  />
                </div>
              );
            })}

            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Monthly Savings Target
                </span>
                <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-300">
                  +{formatCAD(monthlyExtraSavings)}/mo
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3000}
                step={50}
                value={monthlyExtraSavings}
                onChange={(e) => setMonthlyExtraSavings(Number(e.target.value))}
                className="mt-1.5 h-1.5 w-full cursor-pointer accent-emerald-600 dark:accent-emerald-400"
              />
            </div>
          </div>
        </section>

        {/* Right: 5-Year Savings & Expense Projection */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7 dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                5-Year Projected Savings • {scopeLabel}
              </p>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-mono-num text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                  {formatCAD(endingYear5.Savings)}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Year 5 Ending Savings
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-indigo-50 px-3 py-1.5 text-[11px] text-indigo-800 dark:bg-sky-500/15 dark:text-sky-300">
              5-Yr Total Expenses:{' '}
              <strong className="font-mono-num">{formatCAD(fiveYearTotalExpenses)}</strong>
              {totalFixedMonthly > 0 && (
                <span className="ml-1.5 opacity-80">
                  (incl. {formatCAD(totalFixedMonthly)}/mo fixed)
                </span>
              )}
            </div>
          </div>

          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projectionData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#1E293B' : '#E2E8F0'}
                />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
                  tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                    borderColor: isDark ? '#1E293B' : '#E2E8F0',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                  formatter={(v: number) => formatCAD(v)}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  dataKey="Savings"
                  name="Cumulative Savings"
                  fill={isDark ? '#34D399' : '#059669'}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="Expenses"
                  name="Annual Expenses"
                  fill={isDark ? '#38BDF8' : '#4F46E5'}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
