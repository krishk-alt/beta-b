import { useEffect, useMemo, useState } from 'react';
import { LockScreen } from './components/auth/LockScreen';
import { CashFlowChart } from './components/dashboard/CashFlowChart';
import { LoanRepaymentCard } from './components/dashboard/LoanRepaymentCard';
import { SavingsBuckets } from './components/dashboard/SavingsBuckets';
import { HouseholdRoster } from './components/family/HouseholdRoster';
import { ExpenseCutsCard } from './components/forecast/ExpenseCutsCard';
import { ProjectionSim } from './components/forecast/ProjectionSim';
import { GmailSyncCard } from './components/ingest/GmailSyncCard';
import { ReceiptUploader } from './components/ingest/ReceiptUploader';
import { HeaderScopeBar } from './components/layout/HeaderScopeBar';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { ReceiptModal } from './components/ledger/ReceiptModal';
import { SmartLedger } from './components/ledger/SmartLedger';
import { SetupWizard } from './components/onboarding/SetupWizard';
import {
  DEMO_ACCOUNTS,
  DEMO_BUDGETS,
  DEMO_CASHFLOW_12M,
  DEMO_HOUSEHOLD,
  DEMO_MEMBERS,
  DEMO_TRANSACTIONS,
} from './lib/demoData';
import { desktopApi, type BackupStatus, type LlmStatus, type LocalDbState } from './lib/desktopBridge';
import { predictCreditCardDueDates } from './lib/dueDatePredictor';
import { runEphemeralGmailScan, type GmailScanProgress } from './lib/gmailEphemeral';
import { startReceiptInboxListener } from './lib/inboxListener';
import { syncNativeStatusBar } from './lib/statusBarTheme';
import { isSupabaseConfigured } from './lib/supabase';
import { changeWebPassword, getWebAuthMeta, setupWebAdmin, verifyWebAdmin } from './lib/webAuth';
import type {
  AppTab,
  BudgetItem,
  CategoryType,
  CreditCardDueDate,
  FinancialAccount,
  HouseholdMember,
  HouseholdSettings,
  LoanItem,
  MemberRole,
  MerchantRule,
  Transaction,
} from './types';

const STARTER_HOUSEHOLD: HouseholdSettings = {
  id: 'hh-local-001',
  name: 'My Household',
  baseCurrency: 'CAD',
  lastGmailSyncAt: null,
  autoPurgeRawStatements: false,
};

const STARTER_BUDGETS: BudgetItem[] = [
  { id: 'bdg-groceries', category: 'Groceries', monthlyLimit: 800, aiRecommendedLimit: 800, currentSpend: 0, isAiGenerated: false },
  { id: 'bdg-housing', category: 'Housing', monthlyLimit: 2000, aiRecommendedLimit: 2000, currentSpend: 0, isAiGenerated: false },
  { id: 'bdg-utilities', category: 'Utilities', monthlyLimit: 300, aiRecommendedLimit: 300, currentSpend: 0, isAiGenerated: false },
  { id: 'bdg-kids', category: 'Kids & School', monthlyLimit: 300, aiRecommendedLimit: 300, currentSpend: 0, isAiGenerated: false },
  { id: 'bdg-dining', category: 'Dining', monthlyLimit: 300, aiRecommendedLimit: 300, currentSpend: 0, isAiGenerated: false },
  { id: 'bdg-auto', category: 'Auto & Transit', monthlyLimit: 400, aiRecommendedLimit: 400, currentSpend: 0, isAiGenerated: false },
];

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [isDark, setIsDark] = useState<boolean>(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | 'all'>('all');

  const isLocalOrConfigured = Boolean(desktopApi) || isSupabaseConfigured;
  const [household, setHousehold] = useState<HouseholdSettings>(
    isLocalOrConfigured ? STARTER_HOUSEHOLD : DEMO_HOUSEHOLD
  );
  const [members, setMembers] = useState<HouseholdMember[]>(
    isLocalOrConfigured ? [] : DEMO_MEMBERS
  );
  const [accounts, setAccounts] = useState<FinancialAccount[]>(
    isLocalOrConfigured ? [] : DEMO_ACCOUNTS
  );
  const [transactions, setTransactions] = useState<Transaction[]>(
    isLocalOrConfigured ? [] : DEMO_TRANSACTIONS
  );
  const [budgets, setBudgets] = useState<BudgetItem[]>(
    isLocalOrConfigured ? STARTER_BUDGETS : DEMO_BUDGETS
  );
  const [loans, setLoans] = useState<LoanItem[]>([]);
  const [cardDueDates, setCardDueDates] = useState<CreditCardDueDate[]>([]);
  const [merchantRules, setMerchantRules] = useState<MerchantRule[]>([]);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [llmStatus, setLlmStatus] = useState<LlmStatus | null>(null);
  const [inboxNotice, setInboxNotice] = useState<string | null>(null);
  const [showWizard, setShowWizard] = useState<boolean>(false);

  const [authReady, setAuthReady] = useState<boolean>(!desktopApi);
  const [isConfigured, setIsConfigured] = useState<boolean>(() =>
    desktopApi ? false : Boolean(getWebAuthMeta())
  );
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [adminUsername, setAdminUsername] = useState<string | null>(() =>
    desktopApi ? null : getWebAuthMeta()?.username ?? null
  );

  const [gmailProgress, setGmailProgress] = useState<GmailScanProgress>({
    step: 'idle',
    message: 'Gmail is disconnected. Tap Start One-Time Gmail Scan to ingest e-receipts.',
    scannedEmails: 0,
    mergedReceipts: 0,
    newTransactions: 0,
    tokenRevoked: true,
  });

  function applyDesktopState(state: LocalDbState) {
    setHousehold(state.household);
    setMembers(state.members);
    setAccounts(state.accounts);
    setTransactions(state.transactions);
    setBudgets(state.budgets);
    setLoans(state.loans ?? []);
    setCardDueDates(state.cardDueDates ?? []);
    setMerchantRules(state.merchantRules ?? []);
  }

  useEffect(() => {
    if (!desktopApi) return;
    void desktopApi.getAuthStatus().then((status) => {
      setIsConfigured(status.isConfigured);
      setIsUnlocked(status.isUnlocked);
      setAdminUsername(status.adminUsername);
      setAuthReady(true);
      if (status.isUnlocked) {
        void desktopApi?.getState().then((s) => {
          applyDesktopState(s);
          if (s.accounts.length === 0 && s.transactions.length === 0) {
            setShowWizard(true);
          }
        });
        void desktopApi?.getBackupStatus().then(setBackupStatus);
        void desktopApi?.getLlmStatus().then(setLlmStatus);
      }
    });
  }, []);

  useEffect(() => {
    if (!desktopApi || !isUnlocked) return;
    const stopInbox = startReceiptInboxListener(async (tx, row) => {
      if (!desktopApi) return;
      if (row.image_base64) {
        await desktopApi.saveDocument({
          fileName: `android-receipt-${row.id.slice(0, 8)}.webp`,
          docType: 'receipt_photo',
          fileHash: row.file_hash,
          base64Data: row.image_base64,
          uploadedBy: row.member_id || 'mem-alex',
        });
      }
      const next = await desktopApi.addTransaction(tx);
      applyDesktopState(next);
      setBackupStatus(await desktopApi.getBackupStatus());
      setInboxNotice(
        `Processed Android Lite receipt from ${row.member_name}: ${tx.merchantClean} ($${tx.amount.toFixed(2)})`
      );
    });

    return () => stopInbox();
  }, [isUnlocked]);

  // 15-minute inactivity auto-lock
  useEffect(() => {
    if (!isUnlocked) return;
    let timer = window.setTimeout(() => {
      void handleLockApp();
    }, 15 * 60 * 1000);

    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void handleLockApp();
      }, 15 * 60 * 1000);
    };

    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [isUnlocked]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    void syncNativeStatusBar(isDark);
  }, [isDark]);

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId),
    [members, selectedMemberId]
  );

  const scopeLabel = selectedMember ? selectedMember.displayName : `Whole Household (${members.length}/10)`;

  const totalHouseholdIncome = useMemo(
    () => members.reduce((s, m) => s + m.monthlyIncome, 0) || 1,
    [members]
  );

  const scopeScale = useMemo(() => {
    if (!selectedMember) return 1;
    if (selectedMember.monthlyIncome <= 0) return 0.08;
    return Math.max(0.1, selectedMember.monthlyIncome / totalHouseholdIncome);
  }, [selectedMember, totalHouseholdIncome]);

  const scopedAccounts = useMemo(() => {
    if (selectedMemberId === 'all') return accounts;
    return accounts.filter(
      (a) => a.memberId === selectedMemberId || (a.isShared && a.memberId === null)
    );
  }, [accounts, selectedMemberId]);

  const scopedTransactions = useMemo(() => {
    if (selectedMemberId === 'all') return transactions;
    return transactions.filter((t) => t.memberId === selectedMemberId);
  }, [transactions, selectedMemberId]);

  const scopedLoans = useMemo(() => {
    if (selectedMemberId === 'all') return loans;
    return loans.filter((l) => l.memberId === selectedMemberId || l.memberId === null);
  }, [loans, selectedMemberId]);

  const cardPredictions = useMemo(
    () => predictCreditCardDueDates(cardDueDates),
    [cardDueDates]
  );

  const uniqueMerchants = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.merchantClean).filter(Boolean))).sort(),
    [transactions]
  );

  const liveCashFlow12M = useMemo(() => {
    if (!isLocalOrConfigured) return DEMO_CASHFLOW_12M;
    const now = new Date();
    const buckets: Array<{ key: string; month: string; income: number; expenses: number; savings: number }> = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      buckets.push({ key, month: MONTH_NAMES[d.getMonth()], income: 0, expenses: 0, savings: 0 });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const tx of scopedTransactions) {
      const ym = tx.txDate.slice(0, 7);
      const b = map.get(ym);
      if (!b) continue;
      if (tx.txType === 'income') b.income += tx.amount;
      else if (tx.txType === 'expense') b.expenses += tx.amount;
    }
    for (const b of buckets) {
      b.savings = Math.max(0, Math.round(b.income - b.expenses));
    }
    return buckets.map(({ month, income, expenses, savings }) => ({ month, income, expenses, savings }));
  }, [isLocalOrConfigured, scopedTransactions]);

  const reviewCount = useMemo(
    () => transactions.filter((t) => t.needsDuplicateReview).length,
    [transactions]
  );

  const dependentsCount = useMemo(
    () => members.filter((m) => m.role === 'dependent').length,
    [members]
  );

  async function refreshBackupStatus() {
    if (desktopApi) {
      setBackupStatus(await desktopApi.getBackupStatus());
    }
  }

  async function handleIngestTransaction(tx: Transaction) {
    if (desktopApi) {
      const next = await desktopApi.addTransaction(tx);
      applyDesktopState(next);
      await refreshBackupStatus();
    } else {
      setTransactions((prev) => [tx, ...prev]);
    }
  }

  async function handleStartGmailScan() {
    const result = await runEphemeralGmailScan(household.lastGmailSyncAt, setGmailProgress);
    const nowIso = new Date().toISOString();

    if (desktopApi) {
      const next = await desktopApi.setGmailLastSync(nowIso);
      applyDesktopState(next);
    } else {
      setHousehold((prev) => ({ ...prev, lastGmailSyncAt: nowIso }));
    }

    if (result.newTransactions > 0) {
      const emailTx: Transaction = {
        id: `tx-gmail-${Date.now()}`,
        householdId: household.id,
        memberId: selectedMemberId === 'all' ? 'mem-alex' : selectedMemberId,
        accountId: 'acc-chk-joint',
        accountLabel: 'Visa ••4821',
        visibility: 'household',
        txType: 'expense',
        merchantRaw: 'AMAZON.CA*ORDER 702-991',
        merchantClean: 'Amazon.ca',
        category: 'Shopping & Tech',
        savingsBucket: null,
        amount: 58.76,
        taxAmount: 6.76,
        currency: 'CAD',
        txDate: new Date().toISOString().slice(0, 10),
        hasReceipt: true,
        hasStatement: true,
        mergedSourceBadge: 'Gmail + Visa ••4821',
        dedupeConfidence: 0.96,
        dedupeReason: 'Matched Gmail Amazon.ca invoice with cleared Visa ••4821 transaction.',
        lineItems: [{ name: 'USB-C Braided Cable & Surge Strip', price: 52.0 }],
        needsDuplicateReview: false,
      };
      await handleIngestTransaction(emailTx);
    }
  }

  async function handleResolveDuplicate(txId: string, action: 'merge' | 'keep') {
    if (desktopApi) {
      const next = await desktopApi.resolveDuplicate(txId, action);
      applyDesktopState(next);
      await refreshBackupStatus();
    } else {
      setTransactions((prev) =>
        prev.map((tx) => {
          if (tx.id !== txId) return tx;
          if (action === 'merge') {
            return {
              ...tx,
              needsDuplicateReview: false,
              hasStatement: true,
              mergedSourceBadge: `Receipt + ${tx.accountLabel}`,
              dedupeConfidence: 1,
            };
          }
          return { ...tx, needsDuplicateReview: false };
        })
      );
    }
    setSelectedTx(null);
  }

  async function handleAddMember(name: string, role: MemberRole, monthlyIncome = 0) {
    if (members.length >= 10) return;
    const initials = name
      .split(/\s+/)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('')
      .slice(0, 2);
    const palette = ['#059669', '#4F46E5', '#0EA5E9', '#F59E0B', '#EC4899', '#8B5CF6'];
    const newMember: HouseholdMember = {
      id: `mem-${Date.now()}`,
      householdId: household.id,
      displayName: name,
      role,
      avatarColor: palette[members.length % palette.length],
      initials: initials || 'MB',
      monthlyIncome,
    };

    if (desktopApi) {
      const next = await desktopApi.addMember(newMember);
      applyDesktopState(next);
      await refreshBackupStatus();
    } else {
      setMembers((prev) => [...prev, newMember]);
    }
  }

  async function handleRemoveMember(id: string) {
    if (desktopApi) {
      const next = await desktopApi.removeMember(id);
      applyDesktopState(next);
      await refreshBackupStatus();
    } else {
      setMembers((prev) => prev.filter((m) => m.id !== id));
    }
    if (selectedMemberId === id) setSelectedMemberId('all');
  }

  async function handleAddAccount(account: Omit<FinancialAccount, 'id' | 'householdId'>) {
    const newAccount: FinancialAccount = {
      ...account,
      id: `acc-${Date.now()}`,
      householdId: household.id,
    };
    if (desktopApi) {
      const next = await desktopApi.addAccount(newAccount);
      applyDesktopState(next);
      await refreshBackupStatus();
    } else {
      setAccounts((prev) => [...prev, newAccount]);
    }
  }

  async function handleUpdateHouseholdName(name: string) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.updateHouseholdName(name));
      await refreshBackupStatus();
    } else {
      setHousehold((prev) => ({ ...prev, name }));
    }
  }

  async function handleUpdateMember(
    id: string,
    updates: { displayName?: string; role?: MemberRole; monthlyIncome?: number }
  ) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.updateMember(id, updates));
      await refreshBackupStatus();
    } else {
      setMembers((prev) =>
        prev.map((m) => (m.id === id ? { ...m, ...updates } : m))
      );
    }
  }

  async function handleRemoveAccount(id: string) {
    if (desktopApi) {
      const next = await desktopApi.removeAccount(id);
      applyDesktopState(next);
      await refreshBackupStatus();
    } else {
      setAccounts((prev) => prev.filter((a) => a.id !== id));
    }
  }

  async function handleRecordLoanPayment(loanId: string, paymentAmount: number) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.recordLoanPayment(loanId, paymentAmount));
      await refreshBackupStatus();
    } else {
      setLoans((prev) =>
        prev.map((l) => {
          if (l.id !== loanId) return l;
          const amountPaid = l.amountPaid + paymentAmount;
          const remainingBalance = Math.max(0, l.principalAmount - amountPaid);
          return {
            ...l,
            amountPaid,
            remainingBalance,
            status: remainingBalance <= 0.01 ? 'paid_off' : 'active',
          };
        })
      );
    }
  }

  async function handleUpdateLoan(
    loanId: string,
    updates: { amountPaid?: number; promoApr?: number; regularApr?: number; promoEndDate?: string | null }
  ) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.updateLoan(loanId, updates));
      await refreshBackupStatus();
    } else {
      setLoans((prev) =>
        prev.map((l) => {
          if (l.id !== loanId) return l;
          const amountPaid = updates.amountPaid ?? l.amountPaid;
          const remainingBalance = Math.max(0, l.principalAmount - amountPaid);
          return {
            ...l,
            ...updates,
            amountPaid,
            remainingBalance,
            status: remainingBalance <= 0.01 ? 'paid_off' : 'active',
          };
        })
      );
    }
  }

  async function handleRemoveLoan(loanId: string) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.removeLoan(loanId));
      await refreshBackupStatus();
    } else {
      setLoans((prev) => prev.filter((l) => l.id !== loanId));
    }
  }

  async function handleUpdateTransactionCategory(txId: string, category: CategoryType) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.updateTransactionCategory(txId, category, true));
      await refreshBackupStatus();
    } else {
      const target = transactions.find((t) => t.id === txId);
      setTransactions((prev) =>
        prev.map((t) =>
          t.id === txId || (target && t.merchantClean === target.merchantClean)
            ? { ...t, category }
            : t
        )
      );
    }
  }

  async function handleUpsertMerchantRule(pattern: string, category: CategoryType) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.upsertMerchantRule(pattern, category, true));
      await refreshBackupStatus();
    } else {
      const upper = pattern.trim().toUpperCase();
      setMerchantRules((prev) => [
        ...prev.filter((r) => r.merchantPattern !== upper),
        {
          id: `rule-${Date.now()}`,
          householdId: household.id,
          merchantPattern: upper,
          category,
          txType: 'expense',
        },
      ]);
      setTransactions((prev) =>
        prev.map((t) =>
          t.merchantClean.toUpperCase().includes(upper) ? { ...t, category } : t
        )
      );
    }
  }

  async function handleRemoveMerchantRule(ruleId: string) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.removeMerchantRule(ruleId));
      await refreshBackupStatus();
    } else {
      setMerchantRules((prev) => prev.filter((r) => r.id !== ruleId));
    }
  }

  async function handleSetupAdmin(username: string, password: string) {
    if (desktopApi) {
      const res = await desktopApi.setupAdmin(username, password);
      setIsConfigured(res.auth.isConfigured);
      setIsUnlocked(res.auth.isUnlocked);
      setAdminUsername(res.auth.adminUsername);
      applyDesktopState(res.state);
      setBackupStatus(await desktopApi.getBackupStatus());
      setLlmStatus(await desktopApi.getLlmStatus());
      if (res.state.accounts.length === 0 && res.state.transactions.length === 0) {
        setShowWizard(true);
      }
    } else {
      const meta = await setupWebAdmin(username, password);
      setIsConfigured(true);
      setAdminUsername(meta.username);
      setIsUnlocked(true);
    }
  }

  async function handleUnlockAdmin(username: string, password: string) {
    if (desktopApi) {
      const res = await desktopApi.unlockAdmin(username, password);
      setIsConfigured(res.auth.isConfigured);
      setIsUnlocked(res.auth.isUnlocked);
      setAdminUsername(res.auth.adminUsername);
      applyDesktopState(res.state);
      setBackupStatus(await desktopApi.getBackupStatus());
      setLlmStatus(await desktopApi.getLlmStatus());
      if (res.state.accounts.length === 0 && res.state.transactions.length === 0) {
        setShowWizard(true);
      }
    } else {
      await verifyWebAdmin(username, password);
      setIsUnlocked(true);
    }
  }

  async function handleLockApp() {
    if (desktopApi) {
      const status = await desktopApi.lockApp();
      setIsUnlocked(status.isUnlocked);
    } else {
      setIsUnlocked(false);
    }
  }

  async function handleChangePassword(currentPassword: string, newPassword: string) {
    if (desktopApi) {
      await desktopApi.changePassword(currentPassword, newPassword);
      setBackupStatus(await desktopApi.getBackupStatus());
    } else {
      await changeWebPassword(currentPassword, newPassword);
    }
  }

  const gmailActive =
    gmailProgress.step !== 'idle' && gmailProgress.step !== 'complete';

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm text-slate-500 dark:bg-[#0B0F19] dark:text-slate-400">
        Initializing encrypted vault...
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <LockScreen
        isConfigured={isConfigured}
        defaultUsername={adminUsername}
        isDesktop={Boolean(desktopApi)}
        onSetup={handleSetupAdmin}
        onUnlock={handleUnlockAdmin}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-24 text-slate-900 dark:bg-[#0B0F19] dark:text-slate-50">
      <HeaderScopeBar
        members={members}
        selectedMemberId={selectedMemberId}
        onSelectMember={setSelectedMemberId}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        gmailConnected={gmailActive}
        demoMode={!desktopApi && !isSupabaseConfigured}
        onLockApp={() => void handleLockApp()}
        cardPredictions={cardPredictions}
      />

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-5">
        {inboxNotice && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
            <span>{inboxNotice}</span>
            <button
              type="button"
              onClick={() => setInboxNotice(null)}
              className="ml-3 font-bold underline"
            >
              Dismiss
            </button>
          </div>
        )}
        {activeTab === 'overview' && (
          <>
            {accounts.length === 0 && transactions.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                <div>
                  <p className="font-display text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    Welcome to BETA-B — Complete your household setup
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">
                    Add your Canadian accounts, family members, and 12 months of PDF/CSV statements.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWizard(true)}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white dark:bg-emerald-400 dark:text-slate-950"
                >
                  Launch Setup Wizard
                </button>
              </div>
            )}
            <CashFlowChart
              data={liveCashFlow12M}
              scopeLabel={scopeLabel}
              scopeScale={isLocalOrConfigured ? 1 : scopeScale}
              isDark={isDark}
            />
            <SavingsBuckets transactions={scopedTransactions} budgets={budgets} />
            <LoanRepaymentCard
              loans={scopedLoans}
              onRecordPayment={(id, amt) => void handleRecordLoanPayment(id, amt)}
              onUpdateLoan={(id, u) => void handleUpdateLoan(id, u)}
              onRemoveLoan={(id) => void handleRemoveLoan(id)}
            />
            <SmartLedger
              transactions={scopedTransactions}
              members={members}
              onSelectTransaction={setSelectedTx}
              onUpdateCategory={(txId, category) =>
                void handleUpdateTransactionCategory(txId, category)
              }
            />
          </>
        )}

        {activeTab === 'scan' && (
          <>
            <ReceiptUploader
              onIngestTransaction={(tx) => void handleIngestTransaction(tx)}
              onDesktopStateUpdate={(next) => {
                applyDesktopState(next);
                void refreshBackupStatus();
              }}
              llmStatus={llmStatus}
              activeMemberId={selectedMemberId}
              activeMemberName={selectedMember?.displayName ?? 'Alex'}
            />
            <GmailSyncCard
              progress={gmailProgress}
              onStartScan={() => void handleStartGmailScan()}
              lastSyncAt={household.lastGmailSyncAt}
            />
          </>
        )}

        {activeTab === 'forecast' && (
          <>
            <ProjectionSim
              budgets={budgets}
              onUpdateBudgetLimit={(id, newLimit) => {
                if (desktopApi) {
                  void desktopApi.updateBudgetLimit(id, newLimit).then((next) => {
                    applyDesktopState(next);
                    void refreshBackupStatus();
                  });
                } else {
                  setBudgets((prev) =>
                    prev.map((b) =>
                      b.id === id ? { ...b, monthlyLimit: newLimit, isAiGenerated: false } : b
                    )
                  );
                }
              }}
              onAutoGenerateBudgets={async () => {
                if (desktopApi && llmStatus?.mode === 'local' && llmStatus.available) {
                  const res = await desktopApi.generateBudgetsWithLlm(budgets, totalHouseholdIncome);
                  applyDesktopState(res.state);
                  await refreshBackupStatus();
                  return res.summary;
                }
                if (desktopApi) {
                  const next = await desktopApi.resetAiBudgets();
                  applyDesktopState(next);
                  await refreshBackupStatus();
                } else {
                  setBudgets((prev) =>
                    prev.map((b) => ({
                      ...b,
                      monthlyLimit: b.aiRecommendedLimit,
                      isAiGenerated: true,
                    }))
                  );
                }
              }}
              accounts={scopedAccounts}
              scopeLabel={scopeLabel}
              isIndividualScope={selectedMemberId !== 'all'}
              onToggleScopeMode={() =>
                setSelectedMemberId((cur) => (cur === 'all' ? members[0]?.id ?? 'all' : 'all'))
              }
              isDark={isDark}
              dependentsCount={dependentsCount}
            />
            <ExpenseCutsCard
              transactions={scopedTransactions}
              budgets={budgets}
              monthlyIncome={totalHouseholdIncome}
              llmStatus={llmStatus}
              onApplyBudgetCut={(category, monthlySavings) => {
                const target = budgets.find(
                  (b) => b.category.toLowerCase() === category.toLowerCase()
                );
                if (!target) return;
                const nextLimit = Math.max(50, target.monthlyLimit - monthlySavings);
                if (desktopApi) {
                  void desktopApi.updateBudgetLimit(target.id, nextLimit).then((next) => {
                    applyDesktopState(next);
                    void refreshBackupStatus();
                  });
                } else {
                  setBudgets((prev) =>
                    prev.map((b) =>
                      b.id === target.id ? { ...b, monthlyLimit: nextLimit, isAiGenerated: false } : b
                    )
                  );
                }
              }}
            />
          </>
        )}

        {activeTab === 'family' && (
          <HouseholdRoster
            household={household}
            members={members}
            onUpdateHouseholdName={(name) => void handleUpdateHouseholdName(name)}
            onAddMember={(name, role, income) => void handleAddMember(name, role, income)}
            onUpdateMember={(id, updates) => void handleUpdateMember(id, updates)}
            onRemoveMember={(id) => void handleRemoveMember(id)}
            onToggleAutoPurge={() => {
              if (desktopApi) {
                void desktopApi.toggleAutoPurge().then((next) => {
                  applyDesktopState(next);
                  void refreshBackupStatus();
                });
              } else {
                setHousehold((prev) => ({
                  ...prev,
                  autoPurgeRawStatements: !prev.autoPurgeRawStatements,
                }));
              }
            }}
            backupStatus={backupStatus}
            onBackupNow={
              desktopApi
                ? () => void desktopApi?.backupNow(false).then(setBackupStatus)
                : undefined
            }
            onConnectDrive={
              desktopApi
                ? async (clientId, clientSecret) => {
                    if (!desktopApi) return;
                    const status = await desktopApi.connectGoogleDrive(clientId, clientSecret);
                    setBackupStatus(status);
                  }
                : undefined
            }
            onDisconnectDrive={
              desktopApi
                ? () => void desktopApi?.disconnectGoogleDrive().then(setBackupStatus)
                : undefined
            }
            adminUsername={adminUsername}
            onChangePassword={handleChangePassword}
            llmStatus={llmStatus}
            onRefreshLlm={
              desktopApi ? () => void desktopApi?.getLlmStatus().then(setLlmStatus) : undefined
            }
            onUpdateLlmConfig={
              desktopApi
                ? (cfg) => void desktopApi?.setLlmConfig(cfg).then(setLlmStatus)
                : undefined
            }
            onOpenWizard={() => setShowWizard(true)}
            merchantRules={merchantRules}
            uniqueMerchants={uniqueMerchants}
            onUpsertMerchantRule={(pattern, category) =>
              void handleUpsertMerchantRule(pattern, category)
            }
            onRemoveMerchantRule={(id) => void handleRemoveMerchantRule(id)}
          />
        )}
      </main>

      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        reviewCount={reviewCount}
      />

      <ReceiptModal
        transaction={selectedTx}
        member={members.find((m) => m.id === selectedTx?.memberId)}
        onClose={() => setSelectedTx(null)}
        onResolveDuplicate={(id, action) => void handleResolveDuplicate(id, action)}
      />

      {showWizard && (
        <SetupWizard
          household={household}
          members={members}
          accounts={accounts}
          budgets={budgets}
          transactionCount={transactions.length}
          llmStatus={llmStatus}
          backupStatus={backupStatus}
          onUpdateHouseholdName={async (name) => {
            if (desktopApi) {
              applyDesktopState(await desktopApi.updateHouseholdName(name));
            } else {
              setHousehold((prev) => ({ ...prev, name }));
            }
          }}
          onAddMember={handleAddMember}
          onRemoveMember={handleRemoveMember}
          onAddAccount={handleAddAccount}
          onRemoveAccount={handleRemoveAccount}
          onUpdateBudgetLimit={(id, newLimit) => {
            if (desktopApi) {
              void desktopApi.updateBudgetLimit(id, newLimit).then(applyDesktopState);
            } else {
              setBudgets((prev) =>
                prev.map((b) => (b.id === id ? { ...b, monthlyLimit: newLimit } : b))
              );
            }
          }}
          onAutoGenerateBudgets={async () => {
            if (desktopApi && llmStatus?.mode === 'local' && llmStatus.available) {
              const res = await desktopApi.generateBudgetsWithLlm(budgets, totalHouseholdIncome);
              applyDesktopState(res.state);
              return res.summary;
            }
          }}
          onDesktopStateUpdate={(next) => {
            applyDesktopState(next);
            void refreshBackupStatus();
          }}
          onBackupNow={
            desktopApi
              ? () => void desktopApi?.backupNow(false).then(setBackupStatus)
              : undefined
          }
          onClose={() => setShowWizard(false)}
        />
      )}
    </div>
  );
}

export default App;
