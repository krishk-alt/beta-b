import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import { LocalDatabase, type VaultSaveInput } from './db';
import { GoogleDriveBackupManager } from './gdriveBackup';
import type { HouseholdMember, Transaction } from '../src/types';

let mainWindow: BrowserWindow | null = null;
let db: LocalDatabase;
let backupManager: GoogleDriveBackupManager;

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

app.whenReady().then(async () => {
  db = new LocalDatabase();
  await db.init();

  backupManager = new GoogleDriveBackupManager(db);
  backupManager.startScheduler();

  ipcMain.handle('betaB:getState', () => db.getFullState());
  ipcMain.handle('betaB:addTransaction', (_e, tx: Transaction) => {
    db.addTransaction(tx);
    return db.getFullState();
  });
  ipcMain.handle('betaB:resolveDuplicate', (_e, txId: string, action: 'merge' | 'keep') => {
    db.resolveDuplicate(txId, action);
    return db.getFullState();
  });
  ipcMain.handle('betaB:addMember', (_e, member: HouseholdMember) => {
    db.addMember(member);
    return db.getFullState();
  });
  ipcMain.handle('betaB:removeMember', (_e, id: string) => {
    db.removeMember(id);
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
  ipcMain.handle('betaB:saveDocument', (_e, input: VaultSaveInput) =>
    db.saveDocumentToVault(input)
  );

  ipcMain.handle('betaB:getBackupStatus', () => backupManager.getStatus());
  ipcMain.handle('betaB:backupNow', (_e, force?: boolean) =>
    backupManager.performBackup(Boolean(force))
  );
  ipcMain.handle('betaB:connectGoogleDrive', (_e, clientId: string, clientSecret?: string) =>
    backupManager.connectGoogleDrive(clientId, clientSecret)
  );
  ipcMain.handle('betaB:disconnectGoogleDrive', () => backupManager.disconnectGoogleDrive());

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  backupManager?.stopScheduler();
  if (process.platform !== 'darwin') app.quit();
});
