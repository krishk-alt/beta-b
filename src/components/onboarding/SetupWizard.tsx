import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileSpreadsheet,
  Landmark,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { computeSha256Hex } from '../../lib/cameraNative';
import { desktopApi, type BackupStatus, type LlmStatus, type LocalDbState } from '../../lib/desktopBridge';
import { formatCAD } from '../../lib/format';
import type {
  BucketType,
  BudgetItem,
  FinancialAccount,
  HouseholdMember,
  HouseholdSettings,
  MemberRole,
} from '../../types';

interface SetupWizardProps {
  household: HouseholdSettings;
  members: HouseholdMember[];
  accounts: FinancialAccount[];
  budgets: BudgetItem[];
  transactionCount: number;
  llmStatus: LlmStatus | null;
  backupStatus: BackupStatus | null;
  onUpdateHouseholdName: (name: string) => Promise<void>;
  onAddMember: (name: string, role: MemberRole, monthlyIncome: number) => Promise<void>;
  onRemoveMember: (id: string) => Promise<void>;
  onAddAccount: (account: Omit<FinancialAccount, 'id' | 'householdId'>) => Promise<void>;
  onRemoveAccount: (id: string) => Promise<void>;
  onUpdateBudgetLimit: (id: string, limit: number) => void;
  onAutoGenerateBudgets: () => Promise<string | void> | void;
  onDesktopStateUpdate: (state: LocalDbState) => void;
  onBackupNow?: () => void;
  onClose: () => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const STEPS = [
  { id: 1, title: 'Household', icon: Users },
  { id: 2, title: 'Accounts', icon: Landmark },
  { id: 3, title: '12-Mo Statements', icon: FileSpreadsheet },
  { id: 4, title: 'AI Budgets', icon: Sparkles },
  { id: 5, title: 'Vault & Finish', icon: ShieldCheck },
];

export function SetupWizard({
  household,
  members,
  accounts,
  budgets,
  transactionCount,
  llmStatus,
  backupStatus,
  onUpdateHouseholdName,
  onAddMember,
  onRemoveMember,
  onAddAccount,
  onRemoveAccount,
  onUpdateBudgetLimit,
  onAutoGenerateBudgets,
  onDesktopStateUpdate,
  onBackupNow,
  onClose,
}: SetupWizardProps) {
  const [step, setStep] = useState(1);
  const [hhName, setHhName] = useState(household.name);

  // Step 1: Members
  const [memName, setMemName] = useState('');
  const [memRole, setMemRole] = useState<MemberRole>('adult');
  const [memIncome, setMemIncome] = useState('');

  // Step 2: Accounts
  const [accName, setAccName] = useState('');
  const [accInst, setAccInst] = useState('');
  const [accLast4, setAccLast4] = useState('');
  const [accBucket, setAccBucket] = useState<BucketType>('TFSA');
  const [accBalance, setAccBalance] = useState('');
  const [accYtd, setAccYtd] = useState('');

  // Step 3: 12-Mo Statements
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadLogs, setUploadLogs] = useState<Array<{ file: string; status: string; ok: boolean }>>([]);
  const [isParsing, setIsParsing] = useState(false);

  // Step 4: Budgets
  const [budgetMsg, setBudgetMsg] = useState<string | null>(null);
  const [budgetBusy, setBudgetBusy] = useState(false);

  async function handleNextFromStep1() {
    if (hhName.trim() && hhName.trim() !== household.name) {
      await onUpdateHouseholdName(hhName.trim());
    }
    setStep(2);
  }

  async function handleStatementFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setIsParsing(true);
    const memberId = members[0]?.id ?? 'mem-admin';

    for (const file of Array.from(files)) {
      const ext = file.name.toLowerCase();
      if (!ext.endsWith('.pdf') && !ext.endsWith('.csv') && !ext.endsWith('.txt')) {
        setUploadLogs((prev) => [
          ...prev,
          { file: file.name, status: 'Rejected: Not a .pdf or .csv statement', ok: false },
        ]);
        continue;
      }

      try {
        const buf = await file.arrayBuffer();
        const hash = await computeSha256Hex(buf);
        const base64Data = arrayBufferToBase64(buf);

        if (desktopApi) {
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
              docType:
                ext.includes('visa') || ext.includes('card') ? 'cc_statement' : 'bank_statement',
              fileHash: hash,
              base64Data,
              uploadedBy: memberId,
            });
            onDesktopStateUpdate(parsed.state);
            const ownerNote = parsed.ownerNameMatched
              ? `assigned to ${parsed.ownerNameMatched}`
              : 'Joint/Shared';
            const loanNote =
              parsed.loansCount > 0 ? ` • ${parsed.loansCount} loan(s) detected` : '';
            const incomeNote =
              parsed.monthlyIncomeDetected != null
                ? ` • $${parsed.monthlyIncomeDetected.toLocaleString()}/mo income`
                : '';
            setUploadLogs((prev) => [
              ...prev,
              {
                file: file.name,
                status: `${parsed.transactions.length} txns • ${parsed.account.accountName} (${ownerNote})${incomeNote}${loanNote}`,
                ok: true,
              },
            ]);
          } else {
            const vaultRes = await desktopApi.saveDocument({
              fileName: file.name,
              docType:
                ext.includes('visa') || ext.includes('card') ? 'cc_statement' : 'bank_statement',
              fileHash: hash,
              base64Data,
              uploadedBy: memberId,
            });
            setUploadLogs((prev) => [
              ...prev,
              {
                file: file.name,
                status: vaultRes.duplicate
                  ? 'Skipped (duplicate file hash)'
                  : 'Saved to encrypted vault (enable Ollama in Settings to auto-parse)',
                ok: true,
              },
            ]);
          }
        }
      } catch (err) {
        setUploadLogs((prev) => [
          ...prev,
          { file: file.name, status: err instanceof Error ? err.message : String(err), ok: false },
        ]);
      }
    }
    setIsParsing(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="BETA-B Setup Wizard"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#111827]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-slate-50">
              BETA-B Setup Wizard
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gather your household, Canadian accounts, and 12 months of statements for accurate forecasting.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            title="Skip for now"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-5 gap-1.5 border-b border-slate-100 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/40">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const done = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-400 dark:text-slate-950'
                    : done
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{s.title}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Household Name
                </label>
                <input
                  type="text"
                  value={hhName}
                  onChange={(e) => setHhName(e.target.value)}
                  placeholder="e.g. Smith Family"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Household Members ({members.length}/10)
                </h3>
                <div className="mt-2 space-y-2">
                  {members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      <div>
                        <span className="font-bold text-slate-900 dark:text-slate-50">{m.displayName}</span>{' '}
                        <span className="capitalize text-slate-500">({m.role})</span>
                        {m.monthlyIncome > 0 && (
                          <span className="font-mono-num ml-2 text-emerald-600 dark:text-emerald-400">
                            {formatCAD(m.monthlyIncome)}/mo
                          </span>
                        )}
                      </div>
                      {m.role !== 'admin' && (
                        <button
                          type="button"
                          onClick={() => void onRemoveMember(m.id)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!memName.trim() || members.length >= 10) return;
                    void onAddMember(memName.trim(), memRole, Number(memIncome) || 0);
                    setMemName('');
                    setMemIncome('');
                  }}
                  className="mt-3 flex flex-wrap gap-2"
                >
                  <input
                    type="text"
                    value={memName}
                    onChange={(e) => setMemName(e.target.value)}
                    placeholder="Member name"
                    className="min-w-36 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={memRole}
                    onChange={(e) => setMemRole(e.target.value as MemberRole)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="adult">Adult</option>
                    <option value="dependent">Dependent (RESP)</option>
                  </select>
                  <input
                    type="number"
                    value={memIncome}
                    onChange={(e) => setMemIncome(e.target.value)}
                    placeholder="Monthly income (CAD)"
                    className="w-40 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white dark:bg-emerald-400 dark:text-slate-950"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </form>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Add your Canadian accounts and current balances so BETA-B can model TFSA, RRSP, RESP (20% CESG), and net cash flow.
              </p>

              {accounts.length > 0 && (
                <div className="space-y-2">
                  {accounts.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      <div>
                        <span className="font-bold text-slate-900 dark:text-slate-50">{a.accountName}</span>{' '}
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold dark:bg-slate-800">
                          {a.bucketType}
                        </span>
                        <span className="font-mono-num ml-2 text-emerald-600 dark:text-emerald-400">
                          {formatCAD(a.currentBalance)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onRemoveAccount(a.id)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!accName.trim()) return;
                  void onAddAccount({
                    memberId: null,
                    isShared: true,
                    accountName: accName.trim(),
                    institution: accInst.trim() || 'Bank',
                    last4: accLast4.trim().slice(0, 4),
                    bucketType: accBucket,
                    currentBalance: Number(accBalance) || 0,
                    ytdContribution: accYtd ? Number(accYtd) : undefined,
                  });
                  setAccName('');
                  setAccInst('');
                  setAccLast4('');
                  setAccBalance('');
                  setAccYtd('');
                }}
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
              >
                <input
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="Account name (e.g. Wealthsimple TFSA)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <select
                  value={accBucket}
                  onChange={(e) => setAccBucket(e.target.value as BucketType)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="TFSA">TFSA</option>
                  <option value="RRSP">RRSP</option>
                  <option value="RESP">RESP</option>
                  <option value="Investments">Investments</option>
                  <option value="Checking">Checking</option>
                  <option value="Savings">High-Interest Savings</option>
                  <option value="Credit Card">Credit Card</option>
                </select>
                <input
                  type="text"
                  value={accInst}
                  onChange={(e) => setAccInst(e.target.value)}
                  placeholder="Institution (e.g. TD, RBC, EQ Bank)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  maxLength={4}
                  value={accLast4}
                  onChange={(e) => setAccLast4(e.target.value)}
                  placeholder="Last 4 digits (optional)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  step="0.01"
                  value={accBalance}
                  onChange={(e) => setAccBalance(e.target.value)}
                  placeholder="Current balance (CAD)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  step="0.01"
                  value={accYtd}
                  onChange={(e) => setAccYtd(e.target.value)}
                  placeholder="YTD contribution (optional)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white dark:bg-emerald-400 dark:text-slate-950"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Account
                </button>
              </form>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 shrink-0" />
                  <span>
                    {llmStatus?.available
                      ? `Local Ollama (${llmStatus.model}) is ready to read PDF & CSV statements 100% locally.`
                      : 'Ollama is offline. Start Ollama on your Mac to auto-parse PDF & CSV statements locally.'}
                  </span>
                </div>
                <span className="font-mono-num font-bold">{transactionCount} txns</span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.csv,.txt,application/pdf,text/csv"
                className="hidden"
                onChange={(e) => void handleStatementFiles(e.target.files)}
              />

              <button
                type="button"
                disabled={isParsing}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center transition hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-900/50"
              >
                <Upload className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
                <span className="text-sm font-bold text-slate-900 dark:text-slate-50">
                  {isParsing
                    ? 'Extracting PDF text & parsing with Local LLM...'
                    : 'Select up to 12 Months of Bank / Credit Card Statements (PDF or CSV)'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  You can select multiple files at once. All files are encrypted in your local vault.
                </span>
              </button>

              {uploadLogs.length > 0 && (
                <ul className="space-y-1.5 text-xs">
                  {uploadLogs.map((l, i) => (
                    <li
                      key={i}
                      className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                        l.ok
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300'
                          : 'bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300'
                      }`}
                    >
                      <span className="font-semibold">{l.file}</span>
                      <span>{l.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Set your monthly CAD category caps or let {llmStatus?.model ?? 'AI'} calculate them from your statements.
                </p>
                <button
                  type="button"
                  disabled={budgetBusy}
                  onClick={() => {
                    setBudgetBusy(true);
                    void Promise.resolve(onAutoGenerateBudgets())
                      .then((msg) => setBudgetMsg(typeof msg === 'string' ? msg : 'Budgets calibrated.'))
                      .finally(() => setBudgetBusy(false));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white dark:bg-emerald-400 dark:text-slate-950"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {budgetBusy ? 'Calculating...' : 'Auto-Generate from Statements'}
                </button>
              </div>

              {budgetMsg && (
                <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                  {budgetMsg}
                </p>
              )}

              <div className="space-y-3">
                {budgets.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-4">
                    <span className="w-32 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {b.category}
                    </span>
                    <input
                      type="range"
                      min={100}
                      max={5000}
                      step={50}
                      value={b.monthlyLimit}
                      onChange={(e) => onUpdateBudgetLimit(b.id, Number(e.target.value))}
                      className="flex-1 accent-emerald-600"
                    />
                    <span className="font-mono-num w-24 text-right text-xs font-bold">
                      {formatCAD(b.monthlyLimit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>Ready for Prime Time</span>
                </div>
                <ul className="mt-2 space-y-1 text-xs text-emerald-700 dark:text-emerald-200">
                  <li>• Household: {hhName} ({members.length} members)</li>
                  <li>• Accounts tracked: {accounts.length}</li>
                  <li>• Transactions ingested: {transactionCount}</li>
                  <li>• Encryption at rest: AES-256-GCM (`beta-b.db.enc` & `vault/*.enc`)</li>
                  <li>• 24-hour Google Drive backup: {backupStatus?.connected ? 'Connected' : 'Local snapshots active (connect Drive in Family tab)'}</li>
                </ul>
              </div>

              {onBackupNow && (
                <button
                  type="button"
                  onClick={onBackupNow}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  Create Initial Encrypted Snapshot Now
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
          >
            <ChevronLeft className="h-4 w-4" /> Back
          </button>

          {step < 5 ? (
            <button
              type="button"
              onClick={() => (step === 1 ? void handleNextFromStep1() : setStep((s) => s + 1))}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white dark:bg-emerald-400 dark:text-slate-950"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white dark:bg-emerald-400 dark:text-slate-950"
            >
              <CheckCircle2 className="h-4 w-4" /> Finish & Open Dashboard
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
