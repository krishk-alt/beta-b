import { LayoutDashboard, ScanLine, Settings, TrendingUp } from 'lucide-react';
import type { AppTab } from '../../types';

interface MobileBottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  reviewCount: number;
}

const TABS: Array<{ id: AppTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'scan', label: 'Scan & Sync', icon: ScanLine },
  { id: 'forecast', label: '5-Yr Forecast', icon: TrendingUp },
  { id: 'family', label: 'Settings', icon: Settings },
];

export function MobileBottomNav({ activeTab, onSelectTab, reviewCount }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-slate-800/90 dark:bg-[#111827]/95"
    >
      <div className="mx-auto grid max-w-3xl grid-cols-4">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition ${
                active
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {active && (
                <span className="absolute top-0 h-0.5 w-10 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              )}
              <div className="relative">
                <Icon className="h-5 w-5" />
                {tab.id === 'overview' && reviewCount > 0 && (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
                    {reviewCount}
                  </span>
                )}
              </div>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
