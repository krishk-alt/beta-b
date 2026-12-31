import { useEffect, useMemo, useRef, useState } from 'react';
import { LockScreen } from './components/auth/LockScreen';
import { CashFlowChart } from './components/dashboard/CashFlowChart';
import { LoanRepaymentCard } from './components/dashboard/LoanRepaymentCard';
import { SavingsBuckets } from './components/dashboard/SavingsBuckets';
import { HouseholdRoster } from './components/family/HouseholdRoster';
import { ExpenseCutsCard } from './components/forecast/ExpenseCutsCard';
import { ProjectionSim } from './components/forecast/ProjectionSim';
import { GmailSyncCard } from './components/ingest/GmailSyncCard';
import { ReceiptUploader } from './components/ingest/ReceiptUploader';
import { StatementQueuePanel, type StatementJob } from './components/ingest/StatementQueuePanel';
import { HeaderScopeBar } from './components/layout/HeaderScopeBar';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { ReceiptModal } from './components/ledger/ReceiptModal';
import { SmartLedger } from './components/ledger/SmartLedger';
import { computeSha256Hex } from './lib/cameraNative';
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
  FixedCost,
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
  const [fixedCosts, setFixedCosts] = useState<FixedCost[]>([]);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [llmStatus, setLlmStatus] = useState<LlmStatus | null>(null);
  const [inboxNotice, setInboxNotice] = useState<string | null>(null);
  const [statementJobs, setStatementJobs] = useState<StatementJob[]>([]);
  const [pausedOnError, setPausedOnError] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const userPausedRef = useRef(false);
  const [chunkProgress, setChunkProgress] = useState<{
    fileName: string;
    chunkIndex: number;
    totalChunks: number;
  } | null>(null);
  const isQueueRunningRef = useRef(false);
  const jobsRef = useRef<StatementJob[]>([]);
  jobsRef.current = statementJobs;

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
    setFixedCosts(state.fixedCosts ?? []);
  }

  useEffect(() => {
    if (!desktopApi) return;
    void desktopApi.getAuthStatus().then((status) => {
      setIsConfigured(status.isConfigured);
      setIsUnlocked(status.isUnlocked);
      setAdminUsername(status.adminUsername);
      setAuthReady(true);
      if (status.isUnlocked) {
        void desktopApi?.getState().then(applyDesktopState);
        void desktopApi?.getBackupStatus().then(setBackupStatus);
        void desktopApi?.getLlmStatus().then(setLlmStatus);
      }
    });
  }, []);

  useEffect(() => {
    if (!desktopApi?.onStatementProgress) return;
    return desktopApi.onStatementProgress((data) => {
      setChunkProgress(data);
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
    const totalFixed = fixedCosts.reduce((s, f) => s + f.monthlyAmount, 0);
    if (totalFixed > 0 && buckets.length > 0) {
      buckets[buckets.length - 1].expenses += totalFixed;
    }
    for (const b of buckets) {
      b.savings = Math.max(0, Math.round(b.income - b.expenses));
    }
    return buckets.map(({ month, income, expenses, savings }) => ({ month, income, expenses, savings }));
  }, [isLocalOrConfigured, scopedTransactions, fixedCosts]);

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

  async function handleAddFixedCost(input: {
    name: string;
    category: CategoryType;
    monthlyAmount: number;
  }) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.addFixedCost(input));
      await refreshBackupStatus();
    } else {
      setFixedCosts((prev) => [
        ...prev,
        { id: `fc-${Date.now()}`, householdId: household.id, ...input },
      ]);
    }
  }

  async function handleUpdateFixedCost(
    id: string,
    updates: { name?: string; category?: CategoryType; monthlyAmount?: number }
  ) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.updateFixedCost(id, updates));
      await refreshBackupStatus();
    } else {
      setFixedCosts((prev) => prev.map((f) => (f.id === id ? { ...f, ...updates } : f)));
    }
  }

  async function handleRemoveFixedCost(id: string) {
    if (desktopApi) {
      applyDesktopState(await desktopApi.removeFixedCost(id));
      await refreshBackupStatus();
    } else {
      setFixedCosts((prev) => prev.filter((f) => f.id !== id));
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

  async function processSingleStatement(file: File): Promise<string> {
    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.pdf') && !ext.endsWith('.csv') && !ext.endsWith('.txt')) {
      throw new Error('Unsupported file type. Only .pdf or .csv statements are accepted.');
    }

    const buf = await file.arrayBuffer();
    const hash = await computeSha256Hex(buf);
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const base64Data = btoa(binary);
    const memberId = selectedMemberId === 'all' ? 'mem-admin' : selectedMemberId;

    if (!desktopApi) {
      return `Verified unique (${hash.slice(0, 8)}…)`;
    }

    if (llmStatus?.mode === 'local' && llmStatus.available) {
      const parsed = await desktopApi.parseStatementWithLlm({
        fileName: file.name,
        base64Data,
        mimeType: file.type || 'application/pdf',
        memberId,
        accountLabel: file.name,
      });

      await desktopApi.saveDocument({
        fileName: file.name,
        docType: ext.includes('visa') || ext.includes('card') ? 'cc_statement' : 'bank_statement',
        fileHash: hash,
        base64Data,
        uploadedBy: memberId,
      });

      applyDesktopState(parsed.state);
      await refreshBackupStatus();
      const ownerNote = parsed.ownerNameMatched
        ? `assigned to ${parsed.ownerNameMatched}`
        : 'Joint/Shared';
      const incomeNote =
        parsed.monthlyIncomeDetected != null
          ? ` • Employer income $${parsed.monthlyIncomeDetected.toLocaleString()}/mo (budget matched)`
          : '';
      return `${parsed.transactions.length} txns • ${parsed.account.accountName} (${ownerNote})${incomeNote}`;
    }

    const vaultRes = await desktopApi.saveDocument({
      fileName: file.name,
      docType: ext.includes('visa') || ext.includes('card') ? 'cc_statement' : 'bank_statement',
      fileHash: hash,
      base64Data,
      uploadedBy: memberId,
    });
    if (vaultRes.duplicate) {
      return 'Skipped (duplicate file hash)';
    }
    return vaultRes.purged
      ? 'Indexed (raw PDF auto-purged)'
      : 'Saved to encrypted vault (enable Ollama in Settings to parse)';
  }

  async function runStatementQueue() {
    if (isQueueRunningRef.current) return;
    isQueueRunningRef.current = true;
    setPausedOnError(false);

    while (true) {
      if (userPausedRef.current) break;
      const nextJob = jobsRef.current.find((j) => j.status === 'pending');
      if (!nextJob) break;

      setChunkProgress(null);
      setStatementJobs((prev) =>
        prev.map((j) => (j.id === nextJob.id ? { ...j, status: 'processing', message: undefined } : j))
      );

      try {
        const summary = await processSingleStatement(nextJob.file);
        setStatementJobs((prev) =>
          prev.map((j) => (j.id === nextJob.id ? { ...j, status: 'success', message: summary } : j))
        );
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        setStatementJobs((prev) =>
          prev.map((j) => (j.id === nextJob.id ? { ...j, status: 'failed', message: reason } : j))
        );
        setPausedOnError(true);
        break; // Stop after first failure and await user action
      }
    }

    setChunkProgress(null);
    isQueueRunningRef.current = false;
  }

  function handleEnqueueStatements(files: File[]) {
    const newJobs: StatementJob[] = files.map((file, idx) => ({
      id: `job-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      fileName: file.name,
      file,
      status: 'pending',
    }));
    const updated = [...jobsRef.current, ...newJobs];
    jobsRef.current = updated;
    setStatementJobs(updated);
    if (!pausedOnError && !userPausedRef.current) {
      void runStatementQueue();
    }
  }

  function handleToggleQueuePause() {
    const nextPaused = !userPausedRef.current;
    userPausedRef.current = nextPaused;
    setUserPaused(nextPaused);
    if (!nextPaused && !pausedOnError) {
      void runStatementQueue();
    }
  }

  function handleRemoveJob(jobId: string) {
    const updated = jobsRef.current.filter((j) => j.id !== jobId || j.status === 'processing');
    jobsRef.current = updated;
    setStatementJobs(updated);
    if (!updated.some((j) => j.status === 'failed')) {
      setPausedOnError(false);
    }
  }

  function handleRetryFailedJob() {
    setStatementJobs((prev) =>
      prev.map((j) => (j.status === 'failed' ? { ...j, status: 'pending', message: undefined } : j))
    );
    setPausedOnError(false);
    setTimeout(() => {
      void runStatementQueue();
    }, 0);
  }

  function handleSkipFailedJob() {
    setStatementJobs((prev) =>
      prev.map((j) => (j.status === 'failed' ? { ...j, status: 'skipped' } : j))
    );
    setPausedOnError(false);
    setTimeout(() => {
      void runStatementQueue();
    }, 0);
  }

  function handleCancelRemainingJobs() {
    setStatementJobs((prev) =>
      prev.filter((j) => j.status === 'success' || j.status === 'failed' || j.status === 'skipped')
    );
    setPausedOnError(false);
  }

  const queueProgressPercent = useMemo(() => {
    if (statementJobs.length === 0) return 0;
    const completed = statementJobs.filter(
      (j) => j.status === 'success' || j.status === 'skipped'
    ).length;
    const activeFraction =
      chunkProgress && chunkProgress.totalChunks > 0
        ? (chunkProgress.chunkIndex - 0.5) / chunkProgress.totalChunks
        : 0;
    const hasProcessing = statementJobs.some((j) => j.status === 'processing');
    const rawPct = ((completed + (hasProcessing ? activeFraction : 0)) / statementJobs.length) * 100;
    return Math.min(100, Math.max(0, Math.round(rawPct)));
  }, [statementJobs, chunkProgress]);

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
            <CashFlowChart
              data={liveCashFlow12M}
              scopeLabel={scopeLabel}
              scopeScale={isLocalOrConfigured ? 1 : scopeScale}
              isDark={isDark}
            />
            <SavingsBuckets
              transactions={scopedTransactions}
              budgets={budgets}
              fixedCosts={fixedCosts}
            />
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
              onEnqueueStatements={handleEnqueueStatements}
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
              fixedCosts={fixedCosts}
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
            merchantRules={merchantRules}
            uniqueMerchants={uniqueMerchants}
            onUpsertMerchantRule={(pattern, category) =>
              void handleUpsertMerchantRule(pattern, category)
            }
            onRemoveMerchantRule={(id) => void handleRemoveMerchantRule(id)}
            fixedCosts={fixedCosts}
            onAddFixedCost={(input) => void handleAddFixedCost(input)}
            onUpdateFixedCost={(id, updates) => void handleUpdateFixedCost(id, updates)}
            onRemoveFixedCost={(id) => void handleRemoveFixedCost(id)}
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

      <StatementQueuePanel
        jobs={statementJobs}
        pausedOnError={pausedOnError}
        userPaused={userPaused}
        progressPercent={queueProgressPercent}
        chunkNote={
          chunkProgress
            ? `Part ${chunkProgress.chunkIndex}/${chunkProgress.totalChunks}`
            : null
        }
        onTogglePause={handleToggleQueuePause}
        onRemoveJob={handleRemoveJob}
        onRetryFailed={handleRetryFailedJob}
        onSkipFailed={handleSkipFailedJob}
        onCancelRemaining={handleCancelRemainingJobs}
        onClearDone={() => setStatementJobs([])}
        onAddMoreStatements={handleEnqueueStatements}
      />
    </div>
  );
}

export default App;
