import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

interface LockScreenProps {
  isConfigured: boolean;
  defaultUsername: string | null;
  isDesktop: boolean;
  onSetup: (username: string, password: string) => Promise<void>;
  onUnlock: (username: string, password: string) => Promise<void>;
}

export function LockScreen({
  isConfigured,
  defaultUsername,
  isDesktop,
  onSetup,
  onUnlock,
}: LockScreenProps) {
  const [username, setUsername] = useState(defaultUsername ?? 'admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isConfigured && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      if (isConfigured) {
        await onUnlock(username, password);
      } else {
        await onSetup(username, password);
      }
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4 py-8 dark:bg-[#0B0F19]">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-xl dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-indigo-600 text-white dark:from-emerald-400 dark:to-sky-400 dark:text-slate-950">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-extrabold text-slate-900 dark:text-slate-50">
              BETA-B
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Best Expense Tracking and Budgeting App
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <div className="flex items-center gap-2 font-bold">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {isConfigured ? 'Vault Locked — Admin Authentication Required' : 'Create Admin Account & Encryption Key'}
            </span>
          </div>
          <p className="mt-1 opacity-90">
            {isDesktop
              ? 'Your local SQLite ledger (beta-b.db.enc), PDF vault, and Google Drive backups are encrypted at rest with AES-256-GCM.'
              : 'Protected by PBKDF2-SHA256 admin authentication.'}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Admin Username
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {isConfigured ? 'Admin Password' : 'Master Password (min 8 characters)'}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isConfigured ? 'current-password' : 'new-password'}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {!isConfigured && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Confirm Master Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-400 dark:text-slate-950 dark:hover:bg-emerald-300"
          >
            <KeyRound className="h-4 w-4" />
            {busy
              ? 'Deriving Encryption Key...'
              : isConfigured
              ? 'Unlock BETA-B Vault'
              : 'Create Admin & Encrypt Vault'}
          </button>
        </form>
      </div>
    </div>
  );
}
