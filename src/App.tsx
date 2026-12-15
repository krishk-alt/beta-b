import { useEffect, useMemo, useState } from 'react';
import { CashFlowChart } from './components/dashboard/CashFlowChart';
import { SavingsBuckets } from './components/dashboard/SavingsBuckets';
import { HouseholdRoster } from './components/family/HouseholdRoster';
import { ProjectionSim } from './components/forecast/ProjectionSim';
import { GmailSyncCard } from './components/ingest/GmailSyncCard';
import { ReceiptUploader } from './components/ingest/ReceiptUploader';
import { HeaderScopeBar } from './components/layout/HeaderScopeBar';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { ReceiptModal } from './components/ledger/ReceiptModal';
import { SmartLedger } from './components/ledger/SmartLedger';
import {
  DEMO_ACCOUNTS,
  DEMO_BUDGETS,
  DEMO_CASHFLOW_12M,
  DEMO_HOUSEHOLD,
  DEMO_MEMBERS,
  DEMO_TRANSACTIONS,
} from './lib/demoData';
import { desktopApi, type BackupStatus, type LocalDbState } from './lib/desktopBridge';
import { runEphemeralGmailScan, type GmailScanProgress } from './lib/gmailEphemeral';
import { startReceiptInboxListener } from './lib/inboxListener';
import { syncNativeStatusBar } from './lib/statusBarTheme';
import { isSupabaseConfigured } from './lib/supabase';
import type {
  AppTab,
  BudgetItem,
  FinancialAccount,
  HouseholdMember,
  HouseholdSettings,
  MemberRole,
  Transaction,
} from './types';

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [isDark, setIsDark] = useState<boolean>(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | 'all'>('all');

  const [household, setHousehold] = useState<HouseholdSettings>(DEMO_HOUSEHOLD);
  const [members, setMembers] = useState<HouseholdMember[]>(DEMO_MEMBERS);
  const [accounts, setAccounts] = useState<FinancialAccount[]>(DEMO_ACCOUNTS);
  const [transactions, setTransactions] = useState<Transaction[]>(DEMO_TRANSACTIONS);
  const [budgets, setBudgets] = useState<BudgetItem[]>(DEMO_BUDGETS);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [inboxNotice, setInboxNotice] = useState<string | null>(null);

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
  }

  useEffect(() => {
    if (!desktopApi) return;
    void desktopApi.getState().then(applyDesktopState);
    void desktopApi.getBackupStatus().then(setBackupStatus);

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
  }, []);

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

  async function handleAddMember(name: string, role: MemberRole) {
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
      monthlyIncome: role === 'dependent' ? 0 : 4200,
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

  const gmailActive =
    gmailProgress.step !== 'idle' && gmailProgress.step !== 'complete';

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
              data={DEMO_CASHFLOW_12M}
              scopeLabel={scopeLabel}
              scopeScale={scopeScale}
              isDark={isDark}
            />
            <SavingsBuckets accounts={scopedAccounts} />
            <SmartLedger
              transactions={scopedTransactions}
              members={members}
              onSelectTransaction={setSelectedTx}
            />
          </>
        )}

        {activeTab === 'scan' && (
          <>
            <ReceiptUploader
              onIngestTransaction={(tx) => void handleIngestTransaction(tx)}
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
            onAutoGenerateBudgets={() => {
              if (desktopApi) {
                void desktopApi.resetAiBudgets().then((next) => {
                  applyDesktopState(next);
                  void refreshBackupStatus();
                });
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
        )}

        {activeTab === 'family' && (
          <HouseholdRoster
            household={household}
            members={members}
            onAddMember={(name, role) => void handleAddMember(name, role)}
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
    </div>
  );
}

export default App;
