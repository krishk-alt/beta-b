import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('betaBDesktop', {
  isDesktop: true,
  getAuthStatus: () => ipcRenderer.invoke('betaB:getAuthStatus'),
  setupAdmin: (username: string, password: string) =>
    ipcRenderer.invoke('betaB:setupAdmin', username, password),
  unlockAdmin: (username: string, password: string) =>
    ipcRenderer.invoke('betaB:unlockAdmin', username, password),
  lockApp: () => ipcRenderer.invoke('betaB:lockApp'),
  changePassword: (currentPassword: string, newPassword: string) =>
    ipcRenderer.invoke('betaB:changePassword', currentPassword, newPassword),
  getState: () => ipcRenderer.invoke('betaB:getState'),
  addTransaction: (tx: unknown) => ipcRenderer.invoke('betaB:addTransaction', tx),
  resolveDuplicate: (txId: string, action: 'merge' | 'keep') =>
    ipcRenderer.invoke('betaB:resolveDuplicate', txId, action),
  updateHouseholdName: (name: string) => ipcRenderer.invoke('betaB:updateHouseholdName', name),
  addMember: (member: unknown) => ipcRenderer.invoke('betaB:addMember', member),
  removeMember: (id: string) => ipcRenderer.invoke('betaB:removeMember', id),
  addAccount: (account: unknown) => ipcRenderer.invoke('betaB:addAccount', account),
  removeAccount: (id: string) => ipcRenderer.invoke('betaB:removeAccount', id),
  updateBudgetLimit: (id: string, newLimit: number) =>
    ipcRenderer.invoke('betaB:updateBudgetLimit', id, newLimit),
  resetAiBudgets: () => ipcRenderer.invoke('betaB:resetAiBudgets'),
  toggleAutoPurge: () => ipcRenderer.invoke('betaB:toggleAutoPurge'),
  setGmailLastSync: (iso: string) => ipcRenderer.invoke('betaB:setGmailLastSync', iso),
  saveDocument: (input: unknown) => ipcRenderer.invoke('betaB:saveDocument', input),
  getBackupStatus: () => ipcRenderer.invoke('betaB:getBackupStatus'),
  backupNow: (force?: boolean) => ipcRenderer.invoke('betaB:backupNow', force),
  connectGoogleDrive: (clientId: string, clientSecret?: string) =>
    ipcRenderer.invoke('betaB:connectGoogleDrive', clientId, clientSecret),
  disconnectGoogleDrive: () => ipcRenderer.invoke('betaB:disconnectGoogleDrive'),
  getLlmStatus: () => ipcRenderer.invoke('betaB:getLlmStatus'),
  setLlmConfig: (cfg: unknown) => ipcRenderer.invoke('betaB:setLlmConfig', cfg),
  parseStatementWithLlm: (input: unknown) =>
    ipcRenderer.invoke('betaB:parseStatementWithLlm', input),
  parseReceiptWithLlm: (base64Image: string, memberId: string) =>
    ipcRenderer.invoke('betaB:parseReceiptWithLlm', base64Image, memberId),
  generateBudgetsWithLlm: (currentBudgets: unknown, monthlyIncome: number) =>
    ipcRenderer.invoke('betaB:generateBudgetsWithLlm', currentBudgets, monthlyIncome),
});
