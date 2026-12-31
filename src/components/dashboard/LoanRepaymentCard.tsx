import { AlertTriangle, CalendarClock, CheckCircle2, CreditCard, DollarSign, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatCAD } from '../../lib/format';
import type { LoanItem } from '../../types';

interface LoanRepaymentCardProps {
  loans: LoanItem[];
  onRecordPayment: (loanId: string, paymentAmount: number) => void;
  onUpdateLoan: (
    loanId: string,
    updates: { amountPaid?: number; promoApr?: number; regularApr?: number; promoEndDate?: string | null }
  ) => void;
  onRemoveLoan: (loanId: string) => void;
}

function monthsUntil(dateStr: string | null): number {
  if (!dateStr) return 12;
  const now = new Date();
  const target = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(target.getTime())) return 12;
  const diffMonths =
    (target.getFullYear() - now.getFullYear()) * 12 + (target.getMonth() - now.getMonth());
  return Math.max(1, diffMonths);
}

function calcRequiredMonthlyPayment(remaining: number, aprPercent: number, months: number): number {
  if (remaining <= 0) return 0;
  if (months <= 1) return remaining;
  const r = aprPercent / 100 / 12;
  if (r <= 0) return remaining / months;
  return (remaining * r) / (1 - Math.pow(1 + r, -months));
}

function calcPayoffMonthsAtPayment(remaining: number, aprPercent: number, monthlyPayment: number): number | null {
  if (remaining <= 0) return 0;
  if (monthlyPayment <= 0) return null;
  const r = aprPercent / 100 / 12;
  if (r <= 0) return Math.ceil(remaining / monthlyPayment);
  if (monthlyPayment <= remaining * r) return null; // Payment doesn't cover interest
  return Math.ceil(-Math.log(1 - (remaining * r) / monthlyPayment) / Math.log(1 + r));
}

const LOAN_TYPE_LABELS: Record<LoanItem['loanType'], string> = {
  cash_advance: 'Cash Advance Loan',
  promo_apr_balance: 'Promo APR Balance',
  balance_transfer: 'Balance Transfer Loan',
};

export function LoanRepaymentCard({
  loans,
  onRecordPayment,
  onUpdateLoan,
  onRemoveLoan,
}: LoanRepaymentCardProps) {
  const [paymentInputs, setPaymentInputs] = useState<Record<string, string>>({});
  const [customPlanInputs, setCustomPlanInputs] = useState<Record<string, string>>({});

  if (loans.length === 0) return null;

  const totalRemaining = loans
    .filter((l) => l.status === 'active')
    .reduce((s, l) => s + l.remainingBalance, 0);

  return (
    <section className="rounded-2xl border border-amber-200/90 bg-white p-5 shadow-xs dark:border-amber-500/30 dark:bg-[#111827]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              Credit Card Advances & Promo APR Loans ({loans.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Repayment plans auto-recalculate as you log or adjust payments.
            </p>
          </div>
        </div>

        <div className="text-right">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Remaining Debt
          </span>
          <p className="font-mono-num text-base font-bold text-amber-700 dark:text-amber-300">
            {formatCAD(totalRemaining)}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-4">
        {loans.map((loan) => {
          const monthsLeft = monthsUntil(loan.promoEndDate);
          const requiredMonthly = calcRequiredMonthlyPayment(
            loan.remainingBalance,
            loan.promoApr,
            monthsLeft
          );
          const customMonthly = Number(customPlanInputs[loan.id] ?? '') || requiredMonthly;
          const projectedMonths = calcPayoffMonthsAtPayment(
            loan.remainingBalance,
            loan.promoApr,
            customMonthly
          );
          const paidPct =
            loan.principalAmount > 0
              ? Math.min(100, Math.round((loan.amountPaid / loan.principalAmount) * 100))
              : 0;
          const isPaidOff = loan.status === 'paid_off' || loan.remainingBalance <= 0.01;

          return (
            <div
              key={loan.id}
              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                      {loan.accountLabel}
                    </span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                      {LOAN_TYPE_LABELS[loan.loanType]}
                    </span>
                    {isPaidOff && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" /> Paid Off
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Promo APR: <strong className="font-mono-num">{loan.promoApr}%</strong> → Post-Promo APR:{' '}
                    <strong className="font-mono-num text-rose-600 dark:text-rose-400">
                      {loan.regularApr}%
                    </strong>
                    {loan.promoEndDate && (
                      <>
                        {' '}
                        • Promo Ends: <strong className="font-mono-num">{loan.promoEndDate}</strong> ({monthsLeft}{' '}
                        mo left)
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveLoan(loan.id)}
                  aria-label="Remove loan"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              {/* Progress Bar */}
              <div className="mt-3">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">
                    Paid: <strong className="font-mono-num">{formatCAD(loan.amountPaid)}</strong> of{' '}
                    <span className="font-mono-num">{formatCAD(loan.principalAmount)}</span> ({paidPct}%)
                  </span>
                  <span className="font-mono-num font-bold text-slate-900 dark:text-slate-50">
                    Remaining: {formatCAD(loan.remainingBalance)}
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300 dark:bg-emerald-400"
                    style={{ width: `${paidPct}%` }}
                  />
                </div>
              </div>

              {/* Payment Plan */}
              {!isPaidOff && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-500/30 dark:bg-emerald-500/10">
                    <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                      <CalendarClock className="h-4 w-4" />
                      <span>Required Payment Plan</span>
                    </div>
                    <p className="mt-1 text-emerald-900 dark:text-emerald-200">
                      Pay <strong className="font-mono-num text-sm">{formatCAD(requiredMonthly)}/mo</strong> for{' '}
                      <strong>{monthsLeft}</strong> month{monthsLeft === 1 ? '' : 's'} to clear before{' '}
                      <strong>{loan.promoEndDate ?? 'promo expiry'}</strong> and avoid {loan.regularApr}% APR.
                    </p>
                  </div>

                  {/* Interactive Payment & Recalculation Controls */}
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const amt = Number(paymentInputs[loan.id]);
                        if (!amt || amt <= 0) return;
                        onRecordPayment(loan.id, amt);
                        setPaymentInputs((prev) => ({ ...prev, [loan.id]: '' }));
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={paymentInputs[loan.id] ?? ''}
                        onChange={(e) =>
                          setPaymentInputs((prev) => ({ ...prev, [loan.id]: e.target.value }))
                        }
                        placeholder="Log payment (CAD)"
                        className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-400 dark:text-slate-950"
                      >
                        <DollarSign className="h-3.5 w-3.5" /> Pay
                      </button>
                    </form>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="text-[11px] text-slate-500 dark:text-slate-400">
                        Test monthly payment:
                      </label>
                      <input
                        type="number"
                        step="10"
                        min="10"
                        value={customPlanInputs[loan.id] ?? Math.round(requiredMonthly)}
                        onChange={(e) =>
                          setCustomPlanInputs((prev) => ({ ...prev, [loan.id]: e.target.value }))
                        }
                        className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono-num text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        {projectedMonths === null ? (
                          <span className="inline-flex items-center gap-1 text-rose-600">
                            <AlertTriangle className="h-3 w-3" /> Never pays off
                          </span>
                        ) : (
                          `Payoff in ${projectedMonths} mo`
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-100 pt-1.5 text-[11px] dark:border-slate-800">
                      <span className="text-slate-500">Edit total paid:</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={loan.amountPaid}
                        onChange={(e) =>
                          onUpdateLoan(loan.id, { amountPaid: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-right font-mono-num text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
