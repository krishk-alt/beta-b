import type { CreditCardDueDate } from '../types';

export interface CardDuePrediction {
  accountLabel: string;
  predictedNextDueDate: string; // YYYY-MM-DD
  notifyDate: string; // YYYY-MM-DD (5 weekdays before due)
  weekdaysLeft: number;
  isAlertActive: boolean;
  statementBalance: number;
  minimumPayment: number;
  historicalDueDates: string[];
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/**
 * Subtracts `count` weekdays (Mon-Fri) from a given date.
 */
export function subtractWeekdays(date: Date, count: number): Date {
  const cur = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  let remaining = count;
  while (remaining > 0) {
    cur.setDate(cur.getDate() - 1);
    const dow = cur.getDay();
    if (dow !== 0 && dow !== 6) {
      remaining--;
    }
  }
  return cur;
}

/**
 * Counts weekdays (Mon-Fri) from `from` (exclusive) to `to` (inclusive).
 */
export function countWeekdaysBetween(from: Date, to: Date): number {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  if (end <= start) return 0;

  let count = 0;
  const cur = new Date(start);
  while (cur < end) {
    cur.setDate(cur.getDate() + 1);
    const dow = cur.getDay();
    if (dow !== 0 && dow !== 6) count++;
  }
  return count;
}

function buildClampedDate(year: number, monthIndex: number, targetDay: number): Date {
  const lastDayOfMonth = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(targetDay, lastDayOfMonth));
}

export function predictCreditCardDueDates(
  records: CreditCardDueDate[],
  referenceDate: Date = new Date()
): CardDuePrediction[] {
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  const grouped = new Map<string, CreditCardDueDate[]>();
  for (const r of records) {
    const list = grouped.get(r.accountLabel) ?? [];
    list.push(r);
    grouped.set(r.accountLabel, list);
  }

  const predictions: CardDuePrediction[] = [];

  for (const [accountLabel, list] of grouped.entries()) {
    const sorted = [...list].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
    const latest = sorted[0];

    // Median due day-of-month across all historical statements for this card
    const days = sorted
      .map((item) => parseIsoLocal(item.dueDate).getDate())
      .sort((a, b) => a - b);
    const typicalDay = days[Math.floor(days.length / 2)] || 15;

    let nextDue = parseIsoLocal(latest.dueDate);
    if (nextDue < today) {
      let y = today.getFullYear();
      let m = today.getMonth();
      nextDue = buildClampedDate(y, m, typicalDay);
      if (nextDue < today) {
        m += 1;
        if (m > 11) {
          m = 0;
          y += 1;
        }
        nextDue = buildClampedDate(y, m, typicalDay);
      }
    }

    const notifyDateObj = subtractWeekdays(nextDue, 5);
    const weekdaysLeft = countWeekdaysBetween(today, nextDue);
    const isAlertActive = today >= notifyDateObj && weekdaysLeft <= 5;

    predictions.push({
      accountLabel,
      predictedNextDueDate: toIsoDate(nextDue),
      notifyDate: toIsoDate(notifyDateObj),
      weekdaysLeft,
      isAlertActive,
      statementBalance: latest.statementBalance,
      minimumPayment: latest.minimumPayment,
      historicalDueDates: sorted.map((s) => s.dueDate),
    });
  }

  return predictions.sort((a, b) => a.predictedNextDueDate.localeCompare(b.predictedNextDueDate));
}
