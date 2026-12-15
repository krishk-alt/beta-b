import { ArrowUpRight } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCAD } from '../../lib/format';
import type { MonthlyCashFlowPoint } from '../../types';

interface CashFlowChartProps {
  data: MonthlyCashFlowPoint[];
  scopeLabel: string;
  scopeScale: number;
  isDark: boolean;
}

export function CashFlowChart({ data, scopeLabel, scopeScale, isDark }: CashFlowChartProps) {
  const scaled = data.map((d) => ({
    month: d.month,
    income: Math.round(d.income * scopeScale),
    expenses: Math.round(d.expenses * scopeScale),
    savings: Math.round(d.savings * scopeScale),
  }));

  const latest = scaled[scaled.length - 1] ?? { income: 0, expenses: 0, savings: 0 };
  const savingsRate = latest.income > 0 ? Math.round((latest.savings / latest.income) * 100) : 0;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Net Monthly Cash Flow & Budget Health • {scopeLabel}
          </p>
          <div className="mt-1.5 flex items-baseline gap-3">
            <h2 className="font-mono-num text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              +{formatCAD(latest.savings)}
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {savingsRate}% savings rate
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Internal credit card transfers excluded • Income{' '}
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {formatCAD(latest.income)}
            </span>{' '}
            vs. Expenses{' '}
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {formatCAD(latest.expenses)}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Income
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500 dark:bg-sky-400" />
            Expenses
          </span>
        </div>
      </div>

      <div className="mt-4 h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={scaled} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <defs>
              <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={isDark ? '#34D399' : '#059669'} stopOpacity={0.28} />
                <stop offset="95%" stopColor={isDark ? '#34D399' : '#059669'} stopOpacity={0} />
              </linearGradient>
              <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={isDark ? '#38BDF8' : '#4F46E5'} stopOpacity={0.22} />
                <stop offset="95%" stopColor={isDark ? '#38BDF8' : '#4F46E5'} stopOpacity={0} />
              </linearGradient>
            </defs>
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
              formatter={(value: number) => [formatCAD(value), '']}
            />
            <Area
              type="monotone"
              dataKey="income"
              name="Income"
              stroke={isDark ? '#34D399' : '#059669'}
              strokeWidth={2.2}
              fill="url(#incomeGrad)"
            />
            <Area
              type="monotone"
              dataKey="expenses"
              name="Expenses"
              stroke={isDark ? '#38BDF8' : '#4F46E5'}
              strokeWidth={2.2}
              fill="url(#expenseGrad)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
