import { Lock, Moon, ShieldCheck, ShieldAlert, Sun, Users } from 'lucide-react';
import type { HouseholdMember } from '../../types';

interface HeaderScopeBarProps {
  members: HouseholdMember[];
  selectedMemberId: string | 'all';
  onSelectMember: (id: string | 'all') => void;
  isDark: boolean;
  onToggleTheme: () => void;
  gmailConnected: boolean;
  demoMode: boolean;
  onLockApp?: () => void;
}

export function HeaderScopeBar({
  members,
  selectedMemberId,
  onSelectMember,
  isDark,
  onToggleTheme,
  gmailConnected,
  demoMode,
  onLockApp,
}: HeaderScopeBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B0F19]/90">
      <div className="mx-auto max-w-6xl px-4 py-3">
        {/* Top Row: Brand + Security Pill + Theme Toggle */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* BETA-B Geometric Logo Mark */}
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-indigo-600 text-white shadow-sm shadow-emerald-600/20 dark:from-emerald-400 dark:to-sky-400 dark:text-slate-950">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path d="M5 4h7a4 4 0 0 1 0 8H5V4z" />
                <path d="M5 12h8a4 4 0 0 1 0 8H5v-8z" />
                <circle cx="18.5" cy="6.5" r="1.5" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
                  BETA-B
                </span>
                {demoMode && (
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-700 dark:bg-sky-500/15 dark:text-sky-300">
                    Demo CAD
                  </span>
                )}
              </div>
              <p className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">
                Best Expense Tracking and Budgeting App
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Ephemeral Gmail Security Shield Pill */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                gmailConnected
                  ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
              }`}
              title="Gmail OAuth tokens are never stored in the database"
            >
              {gmailConnected ? (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {gmailConnected ? 'Gmail Ephemeral Scan Active' : 'Gmail Disconnected'}
              </span>
              <span className="sm:hidden">{gmailConnected ? 'Scanning' : 'Disconnected'}</span>
            </div>

            {/* Light/Dark Theme Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-600" />}
            </button>

            {onLockApp && (
              <button
                type="button"
                onClick={onLockApp}
                title="Lock BETA-B Vault"
                aria-label="Lock BETA-B Vault"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            )}
          </div>
        </div>

        {/* Household / Member Pill Switcher */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onSelectMember('all')}
            className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedMemberId === 'all'
                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20 dark:bg-emerald-400 dark:text-slate-950'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Whole Household ({members.length}/10)</span>
          </button>

          {members.map((member) => {
            const active = selectedMemberId === member.id;
            return (
              <button
                key={member.id}
                type="button"
                onClick={() => onSelectMember(member.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full py-1 pl-1.5 pr-3 text-xs font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm dark:bg-sky-400 dark:text-slate-950'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: member.avatarColor }}
                >
                  {member.initials}
                </span>
                <span>{member.displayName}</span>
                {member.role === 'dependent' && (
                  <span className="text-[10px] opacity-75">(Dep)</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
