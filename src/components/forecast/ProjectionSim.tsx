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
import type { BudgetItem, FinancialAccount } from '../../types';

interface ProjectionSimProps {
  budgets: BudgetItem[];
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
  onUpdateBudgetLimit,
  onAutoGenerateBudgets,
  accounts,
  scopeLabel,
  isIndividualScope,
  onToggleScopeMode,
  isDark,
  dependentsCount,
}: ProjectionSimProps) {
  const [monthlyExtraSavings, setMonthlyExtraSavings] = useState(400);
  const [aiBannerMsg, setAiBannerMsg] = useState<string | null>(null);

  const totalBudget = budgets.reduce((s, b) => s + b.monthlyLimit, 0);
  const totalAiBaseline = budgets.reduce((s, b) => s + b.aiRecommendedLimit, 0);
  const monthlySavingsDelta = Math.max(0, totalAiBaseline - totalBudget) + monthlyExtraSavings;

  const bucketStarts = useMemo(() => {
    const sum = (type: FinancialAccount['bucketType']) =>
      accounts.filter((a) => a.bucketType === type).reduce((s, a) => s + a.currentBalance, 0);
    return {
      TFSA: sum('TFSA'),
      RRSP: sum('RRSP'),
      RESP: sum('RESP'),
      Investments: sum('Investments'),
      Checking: sum('Checking'),
      Savings: sum('Savings'),
    };
  }, [accounts]);

  // 12-month stacked projection across all 6 Canadian wealth buckets
  const projectionData = useMemo(() => {
    const months = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11', 'M12'];
    const baseMonthlyAlloc = {
      TFSA: 650 + monthlySavingsDelta * 0.35,
      RRSP: 700 + monthlySavingsDelta * 0.3,
      RESP: 350 + monthlySavingsDelta * 0.1,
      Investments: 300 + monthlySavingsDelta * 0.15,
      Checking: 120,
      Savings: 250 + monthlySavingsDelta * 0.1,
    };

    return months.map((m, idx) => {
      const n = idx + 1;
      const respPrincipal = baseMonthlyAlloc.RESP * n;
      const cesgBonus = Math.min(dependentsCount * 500, respPrincipal * 0.2);

      return {
        month: m,
        TFSA: Math.round(bucketStarts.TFSA + baseMonthlyAlloc.TFSA * n * 1.004),
        RRSP: Math.round(bucketStarts.RRSP + baseMonthlyAlloc.RRSP * n * 1.004),
        RESP: Math.round(bucketStarts.RESP + respPrincipal + cesgBonus),
        Investments: Math.round(bucketStarts.Investments + baseMonthlyAlloc.Investments * n * 1.005),
        Checking: Math.round(bucketStarts.Checking + baseMonthlyAlloc.Checking * n),
        Savings: Math.round(bucketStarts.Savings + baseMonthlyAlloc.Savings * n * 1.003),
      };
    });
  }, [bucketStarts, monthlySavingsDelta, dependentsCount]);

  const endingMonth = projectionData[projectionData.length - 1];
  const projectedTotal12M =
    endingMonth.TFSA +
    endingMonth.RRSP +
    endingMonth.RESP +
    endingMonth.Investments +
    endingMonth.Checking +
    endingMonth.Savings;

  const cesgEstimate = Math.min(dependentsCount * 500, Math.round((350 + monthlySavingsDelta * 0.1) * 12 * 0.2));
  const rrspRefundEstimate = Math.round((700 + monthlySavingsDelta * 0.3) * 12 * 0.31);

  return (
    <div className="space-y-4">
      {/* Auto-Generate Budget Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-indigo-50 p-5 dark:border-emerald-500/30 dark:from-emerald-500/10 dark:to-sky-500/10">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              AI Budget & 1-Year Canadian Wealth Simulator
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Synthesized from 12 months of statements (seasonal utilities & school expenses adjusted, internal transfers excluded).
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
              setAiBannerMsg('Generating CAD budgets...');
              void Promise.resolve(onAutoGenerateBudgets()).then((msg) => {
                setAiBannerMsg(
                  typeof msg === 'string' && msg
                    ? msg
                    : 'Reset category caps to 12-month seasonal baselines.'
                );
              });
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 dark:bg-emerald-400 dark:text-slate-950 dark:hover:bg-emerald-300"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Auto-Generate Budget from 12-Mo Statements
          </button>
        </div>
      </div>

      {aiBannerMsg && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          {aiBannerMsg}
        </p>
      )}

      {/* Interactive Category Sliders + 12-Month Stacked Chart */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Budget Sliders */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5 dark:border-slate-800 dark:bg-[#111827]">
          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
            Interactive Category Caps
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Slide caps down to redirect cash into TFSA, RRSP, and RESP
          </p>

          <div className="mt-4 space-y-4">
            {budgets.map((b) => (
              <div key={b.id}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {b.category}
                  </span>
                  <span className="font-mono-num font-bold text-slate-900 dark:text-slate-50">
                    {formatCAD(b.monthlyLimit)}
                    <span className="ml-1.5 text-[10px] font-normal text-slate-500 dark:text-slate-400">
                      (AI: {formatCAD(b.aiRecommendedLimit)})
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  min={Math.round(b.aiRecommendedLimit * 0.5)}
                  max={Math.round(b.aiRecommendedLimit * 1.4)}
                  step={10}
                  value={b.monthlyLimit}
                  onChange={(e) => onUpdateBudgetLimit(b.id, Number(e.target.value))}
                  className="mt-1.5 h-1.5 w-full cursor-pointer accent-emerald-600 dark:accent-emerald-400"
                />
              </div>
            ))}

            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-indigo-700 dark:text-sky-300">
                  Extra Monthly Savings Boost
                </span>
                <span className="font-mono-num font-bold text-indigo-700 dark:text-sky-300">
                  +{formatCAD(monthlyExtraSavings)}/mo
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2000}
                step={50}
                value={monthlyExtraSavings}
                onChange={(e) => setMonthlyExtraSavings(Number(e.target.value))}
                className="mt-1.5 h-1.5 w-full cursor-pointer accent-indigo-600 dark:accent-sky-400"
              />
            </div>
          </div>
        </section>

        {/* Right: 12-Month Stacked Wealth Projection */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7 dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                12-Month Projected Ending Wealth • {scopeLabel}
              </p>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-50">
                  {formatCAD(projectedTotal12M)}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <TrendingUp className="h-3.5 w-3.5" />
                  1-Yr Horizon
                </span>
              </div>
            </div>

            <div className="flex gap-2 text-[11px]">
              <div className="rounded-xl bg-sky-50 px-2.5 py-1.5 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300">
                CESG Grant: <strong className="font-mono-num">+{formatCAD(cesgEstimate)}</strong>
              </div>
              <div className="rounded-xl bg-indigo-50 px-2.5 py-1.5 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300">
                RRSP Refund: <strong className="font-mono-num">~{formatCAD(rrspRefundEstimate)}</strong>
              </div>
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
                  dataKey="month"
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
                <Bar dataKey="RRSP" stackId="a" fill="#4F46E5" />
                <Bar dataKey="TFSA" stackId="a" fill="#059669" />
                <Bar dataKey="RESP" stackId="a" fill="#0EA5E9" />
                <Bar dataKey="Investments" stackId="a" fill="#8B5CF6" />
                <Bar dataKey="Savings" stackId="a" fill="#F59E0B" />
                <Bar dataKey="Checking" stackId="a" fill="#64748B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
