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
  updateMember: (id: string, updates: unknown) =>
    ipcRenderer.invoke('betaB:updateMember', id, updates),
  removeMember: (id: string) => ipcRenderer.invoke('betaB:removeMember', id),
  addAccount: (account: unknown) => ipcRenderer.invoke('betaB:addAccount', account),
  updateAccount: (id: string, updates: unknown) =>
    ipcRenderer.invoke('betaB:updateAccount', id, updates),
  removeAccount: (id: string) => ipcRenderer.invoke('betaB:removeAccount', id),
  updateBudgetLimit: (id: string, newLimit: number) =>
    ipcRenderer.invoke('betaB:updateBudgetLimit', id, newLimit),
  resetAiBudgets: () => ipcRenderer.invoke('betaB:resetAiBudgets'),
  toggleAutoPurge: () => ipcRenderer.invoke('betaB:toggleAutoPurge'),
  setGmailLastSync: (iso: string) => ipcRenderer.invoke('betaB:setGmailLastSync', iso),
  recordLoanPayment: (loanId: string, paymentAmount: number) =>
    ipcRenderer.invoke('betaB:recordLoanPayment', loanId, paymentAmount),
  updateLoan: (loanId: string, updates: unknown) =>
    ipcRenderer.invoke('betaB:updateLoan', loanId, updates),
  removeLoan: (loanId: string) => ipcRenderer.invoke('betaB:removeLoan', loanId),
  updateTransactionCategory: (txId: string, category: string, learnRule = true) =>
    ipcRenderer.invoke('betaB:updateTransactionCategory', txId, category, learnRule),
  upsertMerchantRule: (pattern: string, category: string, applyToExisting = true) =>
    ipcRenderer.invoke('betaB:upsertMerchantRule', pattern, category, applyToExisting),
  removeMerchantRule: (ruleId: string) => ipcRenderer.invoke('betaB:removeMerchantRule', ruleId),
  addFixedCost: (input: unknown) => ipcRenderer.invoke('betaB:addFixedCost', input),
  updateFixedCost: (id: string, updates: unknown) =>
    ipcRenderer.invoke('betaB:updateFixedCost', id, updates),
  removeFixedCost: (id: string) => ipcRenderer.invoke('betaB:removeFixedCost', id),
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
  suggestExpenseCuts: (monthlyIncome: number) =>
    ipcRenderer.invoke('betaB:suggestExpenseCuts', monthlyIncome),
  onStatementProgress: (
    cb: (data: { fileName: string; chunkIndex: number; totalChunks: number }) => void
  ) => {
    const listener = (
      _e: unknown,
      data: { fileName: string; chunkIndex: number; totalChunks: number }
    ) => cb(data);
    ipcRenderer.on('betaB:statementProgress', listener);
    return () => ipcRenderer.removeListener('betaB:statementProgress', listener);
  },
});
