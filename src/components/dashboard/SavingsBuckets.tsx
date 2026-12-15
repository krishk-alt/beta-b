import {
  Briefcase,
  GraduationCap,
  Landmark,
  PiggyBank,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { formatCAD } from '../../lib/format';
import type { FinancialAccount, SavingsBucket } from '../../types';

interface SavingsBucketsProps {
  accounts: FinancialAccount[];
}

const BUCKET_META: Record<
  SavingsBucket,
  {
    label: string;
    subtitle: string;
    icon: typeof ShieldCheck;
    accentClass: string;
    barClass: string;
  }
> = {
  TFSA: {
    label: 'TFSA',
    subtitle: 'Tax-Free Savings • CRA Limit',
    icon: ShieldCheck,
    accentClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    barClass: 'bg-emerald-600 dark:bg-emerald-400',
  },
  RRSP: {
    label: 'RRSP',
    subtitle: 'Retirement • Tax Refund Eligible',
    icon: Landmark,
    accentClass: 'bg-indigo-50 text-indigo-700 dark:bg-sky-500/15 dark:text-sky-300',
    barClass: 'bg-indigo-600 dark:bg-sky-400',
  },
  RESP: {
    label: 'RESP',
    subtitle: '20% CESG Grant (up to $500/yr)',
    icon: GraduationCap,
    accentClass: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
    barClass: 'bg-sky-600 dark:bg-sky-400',
  },
  Investments: {
    label: 'Investments',
    subtitle: 'Non-Registered ETFs',
    icon: Briefcase,
    accentClass: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
    barClass: 'bg-violet-600 dark:bg-violet-400',
  },
  Checking: {
    label: 'Checking',
    subtitle: 'Operating Household Cash',
    icon: Wallet,
    accentClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    barClass: 'bg-slate-600 dark:bg-slate-400',
  },
  Savings: {
    label: 'High-Interest Savings',
    subtitle: 'Emergency & Sinking Funds',
    icon: PiggyBank,
    accentClass: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    barClass: 'bg-amber-500 dark:bg-amber-400',
  },
};

const ORDERED_BUCKETS: SavingsBucket[] = [
  'TFSA',
  'RRSP',
  'RESP',
  'Investments',
  'Checking',
  'Savings',
];

export function SavingsBuckets({ accounts }: SavingsBucketsProps) {
  const totalWealth = accounts.reduce((sum, a) => sum + a.currentBalance, 0);

  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
            Canadian Savings & Registered Buckets
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Consolidated across TFSA, RRSP, RESP, Investments, Checking & HISA
          </p>
        </div>
        <div className="text-right">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Tracked
          </span>
          <p className="font-mono-num text-sm font-bold text-emerald-600 dark:text-emerald-400">
            {formatCAD(totalWealth)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ORDERED_BUCKETS.map((bucket) => {
          const meta = BUCKET_META[bucket];
          const Icon = meta.icon;
          const matching = accounts.filter((a) => a.bucketType === bucket);
          const balance = matching.reduce((s, a) => s + a.currentBalance, 0);
          const annualLimit = matching.reduce((s, a) => s + (a.annualLimit ?? 0), 0);
          const ytd = matching.reduce((s, a) => s + (a.ytdContribution ?? 0), 0);
          const progress =
            annualLimit > 0
              ? Math.min(100, Math.round((ytd / annualLimit) * 100))
              : totalWealth > 0
              ? Math.min(100, Math.round((balance / totalWealth) * 100))
              : 0;

          return (
            <div
              key={bucket}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-slate-700"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${meta.accentClass}`}>
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                      {meta.label}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{meta.subtitle}</p>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-baseline justify-between">
                <span className="font-mono-num text-xl font-bold text-slate-900 dark:text-slate-50">
                  {formatCAD(balance)}
                </span>
                <span className="font-mono-num text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {annualLimit > 0
                    ? `${formatCAD(ytd)} / ${formatCAD(annualLimit)} YTD`
                    : `${matching.length} acct${matching.length === 1 ? '' : 's'}`}
                </span>
              </div>

              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${meta.barClass}`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
