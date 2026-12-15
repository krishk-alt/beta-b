import { Check, Lock, Mail, Play, ShieldCheck } from 'lucide-react';
import type { GmailScanProgress, GmailScanStep } from '../../lib/gmailEphemeral';

interface GmailSyncCardProps {
  progress: GmailScanProgress;
  onStartScan: () => void;
  lastSyncAt: string | null;
}

const STEPS: Array<{ id: GmailScanStep; label: string }> = [
  { id: 'connecting', label: '1. Connect Read-Only' },
  { id: 'scanning', label: '2. Scan Receipts' },
  { id: 'deduplicating', label: '3. AI Deduplicate' },
  { id: 'disconnecting', label: '4. Auto-Disconnect Token' },
];

const ORDER: GmailScanStep[] = [
  'idle',
  'connecting',
  'scanning',
  'deduplicating',
  'disconnecting',
  'complete',
];

export function GmailSyncCard({ progress, onStartScan, lastSyncAt }: GmailSyncCardProps) {
  const activeIdx = ORDER.indexOf(progress.step);
  const isRunning = progress.step !== 'idle' && progress.step !== 'complete';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              Ephemeral Gmail Scanner
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manual one-time scan. Read-only OAuth lives strictly in browser RAM and revokes immediately.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onStartScan}
          disabled={isRunning}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-emerald-400 dark:text-slate-950 dark:hover:bg-emerald-300"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          {isRunning ? 'Scanning Ephemerally...' : 'Start One-Time Gmail Scan'}
        </button>
      </div>

      {/* 4-Step Visual Stepper */}
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {STEPS.map((s, idx) => {
          const stepOrderIdx = idx + 1;
          const completed = activeIdx > stepOrderIdx || progress.step === 'complete';
          const current = activeIdx === stepOrderIdx;

          return (
            <div
              key={s.id}
              className={`rounded-xl border p-3 transition ${
                completed
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                  : current
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-sky-400/50 dark:bg-sky-500/10 dark:text-sky-300'
                  : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold">{s.label}</span>
                {completed && <Check className="h-3.5 w-3.5 shrink-0" />}
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Status & Privacy Notice */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
          {progress.tokenRevoked ? (
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Lock className="h-4 w-4 shrink-0 text-slate-400" />
          )}
          <span>{progress.message}</span>
        </div>

        <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
          {lastSyncAt
            ? `Last scan: ${new Date(lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : 'Zero tokens stored in DB'}
        </span>
      </div>
    </section>
  );
}
