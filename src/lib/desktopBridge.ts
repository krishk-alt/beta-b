import type {
  BudgetItem,
  FinancialAccount,
  HouseholdMember,
  HouseholdSettings,
  Transaction,
} from '../types';

export interface LocalDbState {
  household: HouseholdSettings;
  members: HouseholdMember[];
  accounts: FinancialAccount[];
  transactions: Transaction[];
  budgets: BudgetItem[];
  dbPath: string;
  dbHash: string;
}

export interface BackupStatus {
  connected: boolean;
  googleClientIdConfigured: boolean;
  dbPath: string;
  currentHash: string;
  lastBackedUpHash: string | null;
  hasUnsyncedChanges: boolean;
  lastBackupAt: string | null;
  nextScheduledCheckAt: string;
  lastStatusMessage: string;
  localSnapshotDir: string;
}

export interface VaultSaveInput {
  fileName: string;
  docType: 'receipt_photo' | 'gmail_receipt' | 'bank_statement' | 'cc_statement';
  fileHash: string;
  base64Data: string;
  uploadedBy: string;
}

export interface VaultSaveResult {
  duplicate: boolean;
  purged: boolean;
  storageKey: string | null;
  vaultDir: string;
}

export type LlmMode = 'local' | 'cloud';

export interface LlmStatus {
  available: boolean;
  mode: LlmMode;
  endpoint: string;
  model: string;
  installedModels: string[];
  error?: string;
}

export interface AuthStatus {
  isConfigured: boolean;
  isUnlocked: boolean;
  adminUsername: string | null;
}

export interface AuthUnlockResponse {
  auth: AuthStatus;
  state: LocalDbState;
}

export interface BetaBDesktopApi {
  isDesktop: boolean;
  getAuthStatus: () => Promise<AuthStatus>;
  setupAdmin: (username: string, password: string) => Promise<AuthUnlockResponse>;
  unlockAdmin: (username: string, password: string) => Promise<AuthUnlockResponse>;
  lockApp: () => Promise<AuthStatus>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean }>;
  getState: () => Promise<LocalDbState>;
  addTransaction: (tx: Transaction) => Promise<LocalDbState>;
  resolveDuplicate: (txId: string, action: 'merge' | 'keep') => Promise<LocalDbState>;
  updateHouseholdName: (name: string) => Promise<LocalDbState>;
  addMember: (member: HouseholdMember) => Promise<LocalDbState>;
  removeMember: (id: string) => Promise<LocalDbState>;
  addAccount: (account: FinancialAccount) => Promise<LocalDbState>;
  removeAccount: (id: string) => Promise<LocalDbState>;
  updateBudgetLimit: (id: string, newLimit: number) => Promise<LocalDbState>;
  resetAiBudgets: () => Promise<LocalDbState>;
  toggleAutoPurge: () => Promise<LocalDbState>;
  setGmailLastSync: (iso: string) => Promise<LocalDbState>;
  saveDocument: (input: VaultSaveInput) => Promise<VaultSaveResult>;
  getBackupStatus: () => Promise<BackupStatus>;
  backupNow: (force?: boolean) => Promise<BackupStatus>;
  connectGoogleDrive: (clientId: string, clientSecret?: string) => Promise<BackupStatus>;
  disconnectGoogleDrive: () => Promise<BackupStatus>;
  getLlmStatus: () => Promise<LlmStatus>;
  setLlmConfig: (cfg: { mode?: LlmMode; endpoint?: string; model?: string }) => Promise<LlmStatus>;
  parseStatementWithLlm: (input: {
    fileName: string;
    base64Data: string;
    mimeType: string;
    memberId: string;
    accountLabel?: string;
  }) => Promise<{ transactions: Transaction[]; state: LocalDbState }>;
  parseReceiptWithLlm: (
    base64Image: string,
    memberId: string
  ) => Promise<{ transaction: Transaction; state: LocalDbState }>;
  generateBudgetsWithLlm: (
    currentBudgets: BudgetItem[],
    monthlyIncome: number
  ) => Promise<{ summary: string; state: LocalDbState }>;
}

declare global {
  interface Window {
    betaBDesktop?: BetaBDesktopApi;
  }
}

export const desktopApi: BetaBDesktopApi | null =
  typeof window !== 'undefined' && window.betaBDesktop ? window.betaBDesktop : null;
