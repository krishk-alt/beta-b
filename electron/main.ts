import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import { AuthStore } from './cryptoVault';
import { LocalDatabase, type VaultSaveInput } from './db';
import { GoogleDriveBackupManager } from './gdriveBackup';
import { LocalLlmService, type LlmConfig } from './localLlm';
import type { BudgetItem, CategoryType, FinancialAccount, HouseholdMember, Transaction } from '../src/types';

let mainWindow: BrowserWindow | null = null;
let db: LocalDatabase;
let authStore: AuthStore;
let backupManager: GoogleDriveBackupManager;
let localLlm: LocalLlmService;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 420,
    minHeight: 640,
    titleBarStyle: 'hiddenInset',
    title: 'BETA-B — Best Expense Tracking and Budgeting App',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  authStore = new AuthStore(userDataDir);
  db = new LocalDatabase();
  backupManager = new GoogleDriveBackupManager(db);
  backupManager.startScheduler();
  localLlm = new LocalLlmService(userDataDir);

  // Auth & Encryption-at-Rest IPC
  ipcMain.handle('betaB:getAuthStatus', () => ({
    isConfigured: authStore.isConfigured(),
    isUnlocked: db.isUnlocked(),
    adminUsername: authStore.getAdminUsername(),
  }));

  ipcMain.handle('betaB:setupAdmin', async (_e, username: string, password: string) => {
    const key = authStore.setupAdmin(username, password);
    await db.unlockWithKey(key);
    db.setAdminDisplayName(username);
    return {
      auth: {
        isConfigured: true,
        isUnlocked: true,
        adminUsername: authStore.getAdminUsername(),
      },
      state: db.getFullState(),
    };
  });

  ipcMain.handle('betaB:unlockAdmin', async (_e, username: string, password: string) => {
    const key = authStore.verifyAdmin(username, password);
    await db.unlockWithKey(key);
    return {
      auth: {
        isConfigured: true,
        isUnlocked: true,
        adminUsername: authStore.getAdminUsername(),
      },
      state: db.getFullState(),
    };
  });

  ipcMain.handle('betaB:lockApp', () => {
    db.lock();
    return {
      isConfigured: authStore.isConfigured(),
      isUnlocked: false,
      adminUsername: authStore.getAdminUsername(),
    };
  });

  ipcMain.handle('betaB:changePassword', (_e, currentPassword: string, newPassword: string) => {
    const { oldKey, newKey } = authStore.rotatePassword(currentPassword, newPassword);
    oldKey.fill(0);
    db.rekey(newKey);
    return { ok: true };
  });

  // Encrypted Database IPC
  ipcMain.handle('betaB:getState', () => db.getFullState());
  ipcMain.handle('betaB:addTransaction', (_e, tx: Transaction) => {
    db.addTransaction(tx);
    return db.getFullState();
  });
  ipcMain.handle('betaB:resolveDuplicate', (_e, txId: string, action: 'merge' | 'keep') => {
    db.resolveDuplicate(txId, action);
    return db.getFullState();
  });
  ipcMain.handle('betaB:updateHouseholdName', (_e, name: string) => {
    db.updateHouseholdName(name);
    return db.getFullState();
  });
  ipcMain.handle('betaB:addMember', (_e, member: HouseholdMember) => {
    db.addMember(member);
    return db.getFullState();
  });
  ipcMain.handle(
    'betaB:updateMember',
    (_e, id: string, updates: { displayName?: string; role?: HouseholdMember['role']; monthlyIncome?: number }) => {
      db.updateMember(id, updates);
      return db.getFullState();
    }
  );
  ipcMain.handle('betaB:removeMember', (_e, id: string) => {
    db.removeMember(id);
    return db.getFullState();
  });
  ipcMain.handle('betaB:addAccount', (_e, account: FinancialAccount) => {
    db.addAccount(account);
    return db.getFullState();
  });
  ipcMain.handle(
    'betaB:updateAccount',
    (
      _e,
      id: string,
      updates: {
        accountName?: string;
        institution?: string;
        last4?: string;
        bucketType?: FinancialAccount['bucketType'];
        currentBalance?: number;
        memberId?: string | null;
      }
    ) => {
      db.updateAccount(id, updates);
      return db.getFullState();
    }
  );
  ipcMain.handle('betaB:removeAccount', (_e, id: string) => {
    db.removeAccount(id);
    return db.getFullState();
  });
  ipcMain.handle('betaB:updateBudgetLimit', (_e, id: string, newLimit: number) => {
    db.updateBudgetLimit(id, newLimit);
    return db.getFullState();
  });
  ipcMain.handle('betaB:resetAiBudgets', () => {
    db.resetAiBudgets();
    return db.getFullState();
  });
  ipcMain.handle('betaB:toggleAutoPurge', () => {
    db.toggleAutoPurge();
    return db.getFullState();
  });
  ipcMain.handle('betaB:setGmailLastSync', (_e, iso: string) => {
    db.setGmailLastSync(iso);
    return db.getFullState();
  });
  ipcMain.handle('betaB:recordLoanPayment', (_e, loanId: string, paymentAmount: number) => {
    db.recordLoanPayment(loanId, paymentAmount);
    return db.getFullState();
  });
  ipcMain.handle(
    'betaB:updateLoan',
    (
      _e,
      loanId: string,
      updates: {
        amountPaid?: number;
        promoApr?: number;
        regularApr?: number;
        promoEndDate?: string | null;
      }
    ) => {
      db.updateLoan(loanId, updates);
      return db.getFullState();
    }
  );
  ipcMain.handle(
    'betaB:updateTransactionCategory',
    (_e, txId: string, category: CategoryType, learnRule = true) => {
      db.updateTransactionCategory(txId, category, learnRule);
      return db.getFullState();
    }
  );
  ipcMain.handle(
    'betaB:upsertMerchantRule',
    (_e, pattern: string, category: CategoryType, applyToExisting = true) => {
      db.upsertMerchantRule(pattern, category, applyToExisting);
      return db.getFullState();
    }
  );
  ipcMain.handle('betaB:removeMerchantRule', (_e, ruleId: string) => {
    db.removeMerchantRule(ruleId);
    return db.getFullState();
  });
  ipcMain.handle(
    'betaB:addFixedCost',
    (_e, input: { name: string; category: CategoryType; monthlyAmount: number }) => {
      db.addFixedCost(input);
      return db.getFullState();
    }
  );
  ipcMain.handle(
    'betaB:updateFixedCost',
    (_e, id: string, updates: { name?: string; category?: CategoryType; monthlyAmount?: number }) => {
      db.updateFixedCost(id, updates);
      return db.getFullState();
    }
  );
  ipcMain.handle('betaB:removeFixedCost', (_e, id: string) => {
    db.removeFixedCost(id);
    return db.getFullState();
  });
  ipcMain.handle('betaB:removeLoan', (_e, loanId: string) => {
    db.removeLoan(loanId);
    return db.getFullState();
  });
  ipcMain.handle('betaB:saveDocument', (_e, input: VaultSaveInput) =>
    db.saveDocumentToVault(input)
  );

  // 24h Backup IPC
  ipcMain.handle('betaB:getBackupStatus', () => backupManager.getStatus());
  ipcMain.handle('betaB:backupNow', (_e, force?: boolean) =>
    backupManager.performBackup(Boolean(force))
  );
  ipcMain.handle('betaB:connectGoogleDrive', (_e, clientId: string, clientSecret?: string) =>
    backupManager.connectGoogleDrive(clientId, clientSecret)
  );
  ipcMain.handle('betaB:disconnectGoogleDrive', () => backupManager.disconnectGoogleDrive());

  // Local LLM (Ollama) IPC
  ipcMain.handle('betaB:getLlmStatus', () => localLlm.getStatus());
  ipcMain.handle('betaB:setLlmConfig', async (_e, cfg: Partial<LlmConfig>) => {
    localLlm.setConfig(cfg);
    return localLlm.getStatus();
  });
  ipcMain.handle(
    'betaB:parseStatementWithLlm',
    async (
      _e,
      input: {
        fileName: string;
        base64Data: string;
        mimeType: string;
        memberId: string;
        accountLabel?: string;
      }
    ) => {
      const fullState = db.getFullState();
      const parsed = await localLlm.parseStatementFile(
        input.fileName,
        input.base64Data,
        input.mimeType,
        fullState.members,
        input.memberId,
        input.accountLabel,
        fullState.merchantRules,
        (chunkIndex, totalChunks) => {
          mainWindow?.webContents.send('betaB:statementProgress', {
            fileName: input.fileName,
            chunkIndex: chunkIndex + 1,
            totalChunks,
          });
        }
      );

      const account = db.upsertAccountFromStatement({
        accountName: parsed.accountInfo.accountName,
        institution: parsed.accountInfo.institution,
        last4: parsed.accountInfo.last4,
        bucketType: parsed.accountInfo.bucketType,
        memberId: parsed.accountInfo.ownerMemberId,
        endingBalance: parsed.accountInfo.endingBalance,
      });

      for (const tx of parsed.transactions) {
        tx.accountId = account.id;
        db.addTransaction(tx);
      }

      const accountLabel = account.last4
        ? `${account.institution} ••${account.last4}`
        : account.accountName;

      if (parsed.accountInfo.dueDate) {
        db.recordCardDueDate({
          accountId: account.id,
          accountLabel,
          statementDate: parsed.accountInfo.statementDate,
          dueDate: parsed.accountInfo.dueDate,
          minimumPayment: parsed.accountInfo.minimumPayment,
          statementBalance: parsed.accountInfo.endingBalance ?? 0,
        });
      }

      for (const loan of parsed.loans) {
        db.upsertLoanFromStatement({
          memberId: parsed.accountInfo.ownerMemberId,
          accountId: account.id,
          accountLabel,
          loanType: loan.loanType,
          principalAmount: loan.principalAmount,
          promoApr: loan.promoApr,
          regularApr: loan.regularApr,
          promoEndDate: loan.promoEndDate,
          notes: loan.notes,
        });
      }

      const targetMemberId = parsed.accountInfo.ownerMemberId ?? input.memberId;
      const updatedMonthlyIncome = db.recalculateMemberMonthlyIncome(
        targetMemberId,
        parsed.estimatedMonthlyIncome
      );

      return {
        transactions: parsed.transactions,
        loansCount: parsed.loans.length,
        monthlyIncomeDetected: updatedMonthlyIncome,
        account,
        ownerNameMatched: parsed.accountInfo.ownerNameMatched,
        state: db.getFullState(),
      };
    }
  );
  ipcMain.handle(
    'betaB:parseReceiptWithLlm',
    async (_e, base64Image: string, memberId: string) => {
      const tx = await localLlm.parseReceiptImage(base64Image, memberId);
      db.addTransaction(tx);
      return { transaction: tx, state: db.getFullState() };
    }
  );
  ipcMain.handle(
    'betaB:generateBudgetsWithLlm',
    async (_e, currentBudgets: BudgetItem[], monthlyIncome: number) => {
      const res = await localLlm.generateBudgetRecommendations(currentBudgets, monthlyIncome);
      for (const b of res.budgets) {
        if (b.id && typeof b.monthlyLimit === 'number' && b.monthlyLimit > 0) {
          db.updateBudgetLimit(b.id, Math.round(b.monthlyLimit));
        }
      }
      return { summary: res.summary, state: db.getFullState() };
    }
  );
  ipcMain.handle('betaB:suggestExpenseCuts', async (_e, monthlyIncome: number) => {
    const state = db.getFullState();
    return localLlm.generateExpenseCutSuggestions(state.transactions, state.budgets, monthlyIncome);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  backupManager?.stopScheduler();
  db?.lock();
  if (process.platform !== 'darwin') app.quit();
});
