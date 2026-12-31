import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { decryptBuffer, encryptBuffer } from './cryptoVault';
import type {
  BudgetItem,
  CategoryType,
  CreditCardDueDate,
  FinancialAccount,
  FixedCost,
  HouseholdMember,
  HouseholdSettings,
  LoanItem,
  LoanType,
  MemberRole,
  MerchantRule,
  Transaction,
  TxType,
} from '../src/types';

export interface LocalDbState {
  household: HouseholdSettings;
  members: HouseholdMember[];
  accounts: FinancialAccount[];
  transactions: Transaction[];
  budgets: BudgetItem[];
  loans: LoanItem[];
  cardDueDates: CreditCardDueDate[];
  merchantRules: MerchantRule[];
  fixedCosts: FixedCost[];
  dbPath: string;
  dbHash: string;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS beta_b_households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'CAD',
  last_gmail_sync_at TEXT,
  auto_purge_raw_statements INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS beta_b_members (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'adult', 'dependent')),
  avatar_color TEXT NOT NULL DEFAULT '#059669',
  initials TEXT NOT NULL DEFAULT 'MB',
  monthly_income REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TRIGGER IF NOT EXISTS trg_max_beta_b_members
BEFORE INSERT ON beta_b_members
FOR EACH ROW
WHEN (SELECT COUNT(*) FROM beta_b_members WHERE household_id = NEW.household_id) >= 10
BEGIN
  SELECT RAISE(ABORT, 'BETA-B Error: A household cannot exceed 10 members.');
END;

CREATE TABLE IF NOT EXISTS beta_b_accounts (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  member_id TEXT REFERENCES beta_b_members(id) ON DELETE SET NULL,
  is_shared INTEGER NOT NULL DEFAULT 1,
  account_name TEXT NOT NULL,
  institution TEXT NOT NULL,
  last4 TEXT NOT NULL,
  bucket_type TEXT NOT NULL,
  current_balance REAL NOT NULL DEFAULT 0,
  annual_limit REAL,
  ytd_contribution REAL,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS beta_b_documents (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL REFERENCES beta_b_members(id),
  doc_type TEXT NOT NULL,
  storage_key TEXT,
  file_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processed',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(household_id, file_hash)
);

CREATE TABLE IF NOT EXISTS beta_b_transactions (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  account_label TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'household',
  tx_type TEXT NOT NULL,
  merchant_raw TEXT NOT NULL,
  merchant_clean TEXT NOT NULL,
  category TEXT NOT NULL,
  savings_bucket TEXT,
  amount REAL NOT NULL,
  tax_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  tx_date TEXT NOT NULL,
  has_receipt INTEGER NOT NULL DEFAULT 0,
  has_statement INTEGER NOT NULL DEFAULT 0,
  source_file_name TEXT,
  merged_source_badge TEXT,
  line_items TEXT NOT NULL DEFAULT '[]',
  needs_duplicate_review INTEGER NOT NULL DEFAULT 0,
  dedupe_confidence REAL,
  dedupe_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_beta_b_tx_dedupe ON beta_b_transactions (household_id, tx_date, amount);

CREATE TABLE IF NOT EXISTS beta_b_budgets (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  monthly_limit REAL NOT NULL,
  ai_recommended_limit REAL NOT NULL,
  current_spend REAL NOT NULL DEFAULT 0,
  is_ai_generated INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS beta_b_loans (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  member_id TEXT REFERENCES beta_b_members(id) ON DELETE SET NULL,
  account_id TEXT REFERENCES beta_b_accounts(id) ON DELETE SET NULL,
  account_label TEXT NOT NULL,
  loan_type TEXT NOT NULL DEFAULT 'cash_advance',
  principal_amount REAL NOT NULL,
  amount_paid REAL NOT NULL DEFAULT 0,
  remaining_balance REAL NOT NULL,
  promo_apr REAL NOT NULL DEFAULT 0,
  regular_apr REAL NOT NULL DEFAULT 20.99,
  promo_end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS beta_b_card_due_dates (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  account_id TEXT REFERENCES beta_b_accounts(id) ON DELETE SET NULL,
  account_label TEXT NOT NULL,
  statement_date TEXT,
  due_date TEXT NOT NULL,
  minimum_payment REAL NOT NULL DEFAULT 0,
  statement_balance REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(household_id, account_label, due_date)
);

CREATE TABLE IF NOT EXISTS beta_b_merchant_rules (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  merchant_pattern TEXT NOT NULL,
  category TEXT NOT NULL,
  tx_type TEXT NOT NULL DEFAULT 'expense',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(household_id, merchant_pattern)
);

CREATE TABLE IF NOT EXISTS beta_b_fixed_costs (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES beta_b_households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  monthly_amount REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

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

export class LocalDatabase {
  private db: Database | null = null;
  private masterKey: Buffer | null = null;
  public readonly dbPath: string;
  public readonly legacyPlainDbPath: string;
  public readonly vaultDir: string;

  constructor() {
    const userDataDir = app.getPath('userData');
    fs.mkdirSync(userDataDir, { recursive: true });
    this.dbPath = path.join(userDataDir, 'beta-b.db.enc');
    this.legacyPlainDbPath = path.join(userDataDir, 'beta-b.db');
    this.vaultDir = path.join(userDataDir, 'vault');
    fs.mkdirSync(this.vaultDir, { recursive: true });
  }

  public isUnlocked(): boolean {
    return this.db !== null && this.masterKey !== null;
  }

  public lock(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    if (this.masterKey) {
      this.masterKey.fill(0);
      this.masterKey = null;
    }
  }

  private resolveWasmPath(): string {
    const candidates = [
      path.join(process.resourcesPath ?? '', 'sql-wasm.wasm'),
      path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
      path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    ];
    for (const p of candidates) {
      if (p && fs.existsSync(p)) return p;
    }
    throw new Error('Could not locate sql-wasm.wasm');
  }

  public async unlockWithKey(masterKey: Buffer): Promise<void> {
    this.masterKey = masterKey;
    const wasmBinary = fs.readFileSync(this.resolveWasmPath());
    const SQL = await initSqlJs({ wasmBinary: wasmBinary.buffer as ArrayBuffer });

    if (fs.existsSync(this.dbPath)) {
      const encrypted = fs.readFileSync(this.dbPath);
      const plainBytes = decryptBuffer(encrypted, masterKey);
      this.db = new SQL.Database(plainBytes);
    } else if (fs.existsSync(this.legacyPlainDbPath)) {
      // Migrate legacy unencrypted beta-b.db to AES-256-GCM encrypted beta-b.db.enc
      const plainBytes = fs.readFileSync(this.legacyPlainDbPath);
      this.db = new SQL.Database(plainBytes);
      fs.unlinkSync(this.legacyPlainDbPath);
    } else {
      this.db = new SQL.Database();
    }

    this.requireDb().run(SCHEMA_SQL);
    try {
      this.requireDb().run('ALTER TABLE beta_b_documents ADD COLUMN storage_key TEXT');
    } catch {
      // Column already exists
    }
    try {
      this.requireDb().run('ALTER TABLE beta_b_accounts ADD COLUMN updated_at TEXT');
    } catch {
      // Column already exists
    }
    try {
      this.requireDb().run('ALTER TABLE beta_b_transactions ADD COLUMN source_file_name TEXT');
    } catch {
      // Column already exists
    }
    this.seedIfEmpty();
    this.persist();
  }

  public rekey(newMasterKey: Buffer): void {
    if (!this.db || !this.masterKey) throw new Error('Database is locked.');
    const oldKey = this.masterKey;

    // Re-encrypt all vault/*.enc files with the new key
    if (fs.existsSync(this.vaultDir)) {
      for (const file of fs.readdirSync(this.vaultDir)) {
        if (!file.endsWith('.enc')) continue;
        const fullPath = path.join(this.vaultDir, file);
        const plain = decryptBuffer(fs.readFileSync(fullPath), oldKey);
        fs.writeFileSync(fullPath, encryptBuffer(plain, newMasterKey), { mode: 0o600 });
      }
    }

    this.masterKey = newMasterKey;
    oldKey.fill(0);
    this.persist();
  }

  private requireDb(): Database {
    if (!this.db || !this.masterKey) {
      throw new Error('BETA-B database is locked. Unlock with admin password.');
    }
    return this.db;
  }

  private persist(): void {
    const db = this.requireDb();
    if (!this.masterKey) return;
    const plain = Buffer.from(db.export());
    const encrypted = encryptBuffer(plain, this.masterKey);
    fs.writeFileSync(this.dbPath, encrypted, { mode: 0o600 });
  }

  public getDatabaseBytes(): Buffer {
    if (fs.existsSync(this.dbPath)) {
      return fs.readFileSync(this.dbPath);
    }
    return Buffer.alloc(0);
  }

  public getDatabaseHash(): string {
    return crypto.createHash('sha256').update(this.getDatabaseBytes()).digest('hex');
  }

  private queryAll<T>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.requireDb().prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private seedIfEmpty(): void {
    const existing = this.queryAll<{ cnt: number }>('SELECT COUNT(*) as cnt FROM beta_b_households');
    if ((existing[0]?.cnt ?? 0) > 0) return;

    this.requireDb().run(
      `INSERT INTO beta_b_households (id, name, base_currency, last_gmail_sync_at, auto_purge_raw_statements)
       VALUES (?, ?, 'CAD', NULL, 0)`,
      ['hh-local-001', 'My Household']
    );

    this.requireDb().run(
      `INSERT INTO beta_b_members (id, household_id, display_name, role, avatar_color, initials, monthly_income)
       VALUES ('mem-admin', 'hh-local-001', 'Admin', 'admin', '#059669', 'AD', 0)`
    );

    const starterBudgets: Array<[string, string, string, number, number, number]> = [
      ['bdg-groceries', 'hh-local-001', 'Groceries', 800, 800, 0],
      ['bdg-housing', 'hh-local-001', 'Housing', 2000, 2000, 0],
      ['bdg-utilities', 'hh-local-001', 'Utilities', 300, 300, 0],
      ['bdg-kids', 'hh-local-001', 'Kids & School', 300, 300, 0],
      ['bdg-dining', 'hh-local-001', 'Dining', 300, 300, 0],
      ['bdg-auto', 'hh-local-001', 'Auto & Transit', 400, 400, 0],
    ];
    for (const b of starterBudgets) {
      this.requireDb().run(
        `INSERT INTO beta_b_budgets (id, household_id, category, monthly_limit, ai_recommended_limit, current_spend, is_ai_generated)
         VALUES (?, ?, ?, ?, ?, ?, 0)`,
        b
      );
    }
  }

  public getFullState(): LocalDbState {
    const hhRow = this.queryAll<Record<string, unknown>>('SELECT * FROM beta_b_households LIMIT 1')[0];
    const household: HouseholdSettings = {
      id: String(hhRow.id),
      name: String(hhRow.name),
      baseCurrency: 'CAD',
      lastGmailSyncAt: hhRow.last_gmail_sync_at ? String(hhRow.last_gmail_sync_at) : null,
      autoPurgeRawStatements: Boolean(hhRow.auto_purge_raw_statements),
    };

    const members = this.queryAll<Record<string, unknown>>('SELECT * FROM beta_b_members ORDER BY created_at ASC').map(
      (r) => ({
        id: String(r.id),
        householdId: String(r.household_id),
        displayName: String(r.display_name),
        role: r.role as MemberRole,
        avatarColor: String(r.avatar_color),
        initials: String(r.initials),
        monthlyIncome: Number(r.monthly_income),
      })
    );

    const accounts = this.queryAll<Record<string, unknown>>('SELECT * FROM beta_b_accounts').map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      memberId: r.member_id ? String(r.member_id) : null,
      isShared: Boolean(r.is_shared),
      accountName: String(r.account_name),
      institution: String(r.institution),
      last4: String(r.last4),
      bucketType: r.bucket_type as FinancialAccount['bucketType'],
      currentBalance: Number(r.current_balance),
      annualLimit: r.annual_limit != null ? Number(r.annual_limit) : undefined,
      ytdContribution: r.ytd_contribution != null ? Number(r.ytd_contribution) : undefined,
    }));

    const transactions = this.queryAll<Record<string, unknown>>(
      'SELECT * FROM beta_b_transactions ORDER BY tx_date DESC, created_at DESC'
    ).map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      memberId: String(r.member_id),
      accountId: String(r.account_id),
      accountLabel: String(r.account_label),
      visibility: (r.visibility as 'household' | 'private') ?? 'household',
      txType: r.tx_type as Transaction['txType'],
      merchantRaw: String(r.merchant_raw),
      merchantClean: String(r.merchant_clean),
      category: r.category as Transaction['category'],
      savingsBucket: (r.savings_bucket as Transaction['savingsBucket']) ?? null,
      amount: Number(r.amount),
      taxAmount: Number(r.tax_amount),
      currency: 'CAD' as const,
      txDate: String(r.tx_date),
      hasReceipt: Boolean(r.has_receipt),
      hasStatement: Boolean(r.has_statement),
      sourceFileName: r.source_file_name ? String(r.source_file_name) : undefined,
      mergedSourceBadge: r.merged_source_badge ? String(r.merged_source_badge) : undefined,
      lineItems: JSON.parse(String(r.line_items || '[]')),
      needsDuplicateReview: Boolean(r.needs_duplicate_review),
      dedupeConfidence: r.dedupe_confidence != null ? Number(r.dedupe_confidence) : undefined,
      dedupeReason: r.dedupe_reason ? String(r.dedupe_reason) : undefined,
    }));

    const budgets = this.queryAll<Record<string, unknown>>('SELECT * FROM beta_b_budgets').map((r) => ({
      id: String(r.id),
      category: r.category as BudgetItem['category'],
      monthlyLimit: Number(r.monthly_limit),
      aiRecommendedLimit: Number(r.ai_recommended_limit),
      currentSpend: Number(r.current_spend),
      isAiGenerated: Boolean(r.is_ai_generated),
    }));

    const loans = this.queryAll<Record<string, unknown>>(
      'SELECT * FROM beta_b_loans ORDER BY status ASC, promo_end_date ASC'
    ).map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      memberId: r.member_id ? String(r.member_id) : null,
      accountId: r.account_id ? String(r.account_id) : null,
      accountLabel: String(r.account_label),
      loanType: r.loan_type as LoanType,
      principalAmount: Number(r.principal_amount),
      amountPaid: Number(r.amount_paid),
      remainingBalance: Number(r.remaining_balance),
      promoApr: Number(r.promo_apr),
      regularApr: Number(r.regular_apr),
      promoEndDate: r.promo_end_date ? String(r.promo_end_date) : null,
      status: (r.status as 'active' | 'paid_off') ?? 'active',
      notes: String(r.notes ?? ''),
    }));

    const cardDueDates = this.queryAll<Record<string, unknown>>(
      'SELECT * FROM beta_b_card_due_dates ORDER BY due_date DESC'
    ).map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      accountId: r.account_id ? String(r.account_id) : null,
      accountLabel: String(r.account_label),
      statementDate: r.statement_date ? String(r.statement_date) : null,
      dueDate: String(r.due_date),
      minimumPayment: Number(r.minimum_payment),
      statementBalance: Number(r.statement_balance),
    }));

    const merchantRules = this.queryAll<Record<string, unknown>>(
      'SELECT * FROM beta_b_merchant_rules ORDER BY merchant_pattern ASC'
    ).map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      merchantPattern: String(r.merchant_pattern),
      category: r.category as CategoryType,
      txType: r.tx_type as TxType,
    }));

    const fixedCosts = this.queryAll<Record<string, unknown>>(
      'SELECT * FROM beta_b_fixed_costs ORDER BY created_at ASC'
    ).map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      category: r.category as CategoryType,
      monthlyAmount: Number(r.monthly_amount),
    }));

    return {
      household,
      members,
      accounts,
      transactions,
      budgets,
      loans,
      cardDueDates,
      merchantRules,
      fixedCosts,
      dbPath: this.dbPath,
      dbHash: this.getDatabaseHash(),
    };
  }

  public addTransaction(tx: Transaction): void {
    this.requireDb().run(
      `INSERT INTO beta_b_transactions (
        id, household_id, member_id, account_id, account_label, visibility, tx_type,
        merchant_raw, merchant_clean, category, savings_bucket, amount, tax_amount, tx_date,
        has_receipt, has_statement, source_file_name, merged_source_badge, line_items, needs_duplicate_review,
        dedupe_confidence, dedupe_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tx.id,
        'hh-local-001',
        tx.memberId,
        tx.accountId,
        tx.accountLabel,
        tx.visibility,
        tx.txType,
        tx.merchantRaw,
        tx.merchantClean,
        tx.category,
        tx.savingsBucket,
        tx.amount,
        tx.taxAmount,
        tx.txDate,
        tx.hasReceipt ? 1 : 0,
        tx.hasStatement ? 1 : 0,
        tx.sourceFileName ?? null,
        tx.mergedSourceBadge ?? null,
        JSON.stringify(tx.lineItems ?? []),
        tx.needsDuplicateReview ? 1 : 0,
        tx.dedupeConfidence ?? null,
        tx.dedupeReason ?? null,
      ]
    );
    this.persist();
  }

  public resolveDuplicate(txId: string, action: 'merge' | 'keep'): void {
    if (action === 'merge') {
      this.requireDb().run(
        `UPDATE beta_b_transactions
         SET needs_duplicate_review = 0, has_statement = 1,
             merged_source_badge = 'Receipt + ' || account_label,
             dedupe_confidence = 1.0
         WHERE id = ?`,
        [txId]
      );
    } else {
      this.requireDb().run(`UPDATE beta_b_transactions SET needs_duplicate_review = 0 WHERE id = ?`, [txId]);
    }
    this.persist();
  }

  public addMember(member: HouseholdMember): void {
    this.requireDb().run(
      `INSERT INTO beta_b_members (id, household_id, display_name, role, avatar_color, initials, monthly_income)
       VALUES (?, 'hh-local-001', ?, ?, ?, ?, ?)`,
      [member.id, member.displayName, member.role, member.avatarColor, member.initials, member.monthlyIncome]
    );
    this.persist();
  }

  public updateHouseholdName(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.requireDb().run(`UPDATE beta_b_households SET name = ? WHERE id = 'hh-local-001'`, [clean]);
    this.persist();
  }

  public setAdminDisplayName(name: string): void {
    const clean = name.trim() || 'Admin';
    const initials =
      clean
        .split(/\s+/)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('')
        .slice(0, 2) || 'AD';
    this.requireDb().run(
      `UPDATE beta_b_members SET display_name = ?, initials = ? WHERE id = 'mem-admin'`,
      [clean, initials]
    );
    this.persist();
  }

  public updateMember(id: string, updates: { displayName?: string; role?: MemberRole; monthlyIncome?: number }): void {
    const existing = this.queryAll<Record<string, unknown>>(
      `SELECT * FROM beta_b_members WHERE id = ? LIMIT 1`,
      [id]
    )[0];
    if (!existing) return;

    const displayName = updates.displayName?.trim() || String(existing.display_name);
    const initials =
      displayName
        .split(/\s+/)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('')
        .slice(0, 2) || String(existing.initials);
    const role = existing.role === 'admin' ? 'admin' : updates.role ?? (existing.role as MemberRole);
    const monthlyIncome =
      updates.monthlyIncome !== undefined ? Number(updates.monthlyIncome) : Number(existing.monthly_income);

    this.requireDb().run(
      `UPDATE beta_b_members SET display_name = ?, initials = ?, role = ?, monthly_income = ? WHERE id = ?`,
      [displayName, initials, role, monthlyIncome, id]
    );
    this.persist();
  }

  public removeMember(id: string): void {
    this.requireDb().run(`DELETE FROM beta_b_members WHERE id = ? AND role != 'admin'`, [id]);
    this.persist();
  }

  public addAccount(account: FinancialAccount): void {
    this.requireDb().run(
      `INSERT INTO beta_b_accounts (id, household_id, member_id, is_shared, account_name, institution, last4, bucket_type, current_balance, annual_limit, ytd_contribution)
       VALUES (?, 'hh-local-001', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        account.id,
        account.memberId,
        account.isShared ? 1 : 0,
        account.accountName,
        account.institution,
        account.last4,
        account.bucketType,
        account.currentBalance,
        account.annualLimit ?? null,
        account.ytdContribution ?? null,
      ]
    );
    this.persist();
  }

  public removeAccount(id: string): void {
    this.requireDb().run(`DELETE FROM beta_b_accounts WHERE id = ?`, [id]);
    this.persist();
  }

  public updateAccount(
    id: string,
    updates: {
      accountName?: string;
      institution?: string;
      last4?: string;
      bucketType?: FinancialAccount['bucketType'];
      currentBalance?: number;
      memberId?: string | null;
    }
  ): void {
    const existing = this.queryAll<Record<string, unknown>>(
      `SELECT * FROM beta_b_accounts WHERE id = ? LIMIT 1`,
      [id]
    )[0];
    if (!existing) return;

    const accountName = updates.accountName?.trim() || String(existing.account_name);
    const institution = updates.institution?.trim() || String(existing.institution);
    const last4 = updates.last4 !== undefined ? updates.last4.trim().slice(0, 4) : String(existing.last4);
    const bucketType = updates.bucketType ?? (existing.bucket_type as FinancialAccount['bucketType']);
    const currentBalance =
      updates.currentBalance !== undefined ? Number(updates.currentBalance) : Number(existing.current_balance);
    const memberId = updates.memberId !== undefined ? updates.memberId : (existing.member_id ? String(existing.member_id) : null);
    const isShared = memberId === null ? 1 : 0;

    this.requireDb().run(
      `UPDATE beta_b_accounts
       SET account_name = ?, institution = ?, last4 = ?, bucket_type = ?, current_balance = ?, member_id = ?, is_shared = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [accountName, institution, last4, bucketType, currentBalance, memberId, isShared, id]
    );
    this.persist();
  }

  public upsertAccountFromStatement(info: {
    accountName: string;
    institution: string;
    last4: string;
    bucketType: FinancialAccount['bucketType'];
    memberId: string | null;
    endingBalance?: number | null;
  }): FinancialAccount {
    const cleanLast4 = info.last4.replace(/\D/g, '').slice(-4);
    const existingRows = cleanLast4
      ? this.queryAll<Record<string, unknown>>(
          `SELECT * FROM beta_b_accounts WHERE last4 = ? AND bucket_type = ? LIMIT 1`,
          [cleanLast4, info.bucketType]
        )
      : this.queryAll<Record<string, unknown>>(
          `SELECT * FROM beta_b_accounts WHERE LOWER(account_name) = LOWER(?) LIMIT 1`,
          [info.accountName]
        );

    if (existingRows.length > 0) {
      const row = existingRows[0];
      const id = String(row.id);
      if (info.endingBalance != null && !Number.isNaN(info.endingBalance)) {
        this.requireDb().run(
          `UPDATE beta_b_accounts SET current_balance = ?, updated_at = datetime('now') WHERE id = ?`,
          [info.endingBalance, id]
        );
        this.persist();
      }
      return {
        id,
        householdId: String(row.household_id),
        memberId: row.member_id ? String(row.member_id) : info.memberId,
        isShared: row.member_id ? false : info.memberId === null,
        accountName: String(row.account_name),
        institution: String(row.institution),
        last4: String(row.last4),
        bucketType: row.bucket_type as FinancialAccount['bucketType'],
        currentBalance:
          info.endingBalance != null && !Number.isNaN(info.endingBalance)
            ? info.endingBalance
            : Number(row.current_balance),
      };
    }

    const created: FinancialAccount = {
      id: `acc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      householdId: 'hh-local-001',
      memberId: info.memberId,
      isShared: info.memberId === null,
      accountName: info.accountName,
      institution: info.institution,
      last4: cleanLast4,
      bucketType: info.bucketType,
      currentBalance: info.endingBalance != null && !Number.isNaN(info.endingBalance) ? info.endingBalance : 0,
    };
    this.addAccount(created);
    return created;
  }

  public updateBudgetLimit(id: string, newLimit: number): void {
    const budget = this.queryAll<{ category: string }>(
      `SELECT category FROM beta_b_budgets WHERE id = ? LIMIT 1`,
      [id]
    )[0];
    let clamped = Math.max(0, newLimit);
    if (budget) {
      const fixedRow = this.queryAll<{ total: number }>(
        `SELECT SUM(monthly_amount) as total FROM beta_b_fixed_costs WHERE category = ?`,
        [budget.category]
      )[0];
      const fixedFloor = Number(fixedRow?.total ?? 0);
      clamped = Math.max(fixedFloor, clamped);
    }
    this.requireDb().run(`UPDATE beta_b_budgets SET monthly_limit = ?, is_ai_generated = 0 WHERE id = ?`, [
      clamped,
      id,
    ]);
    this.persist();
  }

  public resetAiBudgets(): void {
    this.requireDb().run(`UPDATE beta_b_budgets SET monthly_limit = ai_recommended_limit, is_ai_generated = 1`);
    this.persist();
  }

  public toggleAutoPurge(): void {
    this.requireDb().run(
      `UPDATE beta_b_households SET auto_purge_raw_statements = CASE WHEN auto_purge_raw_statements = 1 THEN 0 ELSE 1 END`
    );
    this.persist();
  }

  public setGmailLastSync(iso: string): void {
    this.requireDb().run(`UPDATE beta_b_households SET last_gmail_sync_at = ?`, [iso]);
    this.persist();
  }

  public upsertLoanFromStatement(input: {
    memberId: string | null;
    accountId: string | null;
    accountLabel: string;
    loanType: LoanType;
    principalAmount: number;
    promoApr: number;
    regularApr: number;
    promoEndDate: string | null;
    notes: string;
  }): void {
    if (input.principalAmount <= 0) return;
    const existing = this.queryAll<Record<string, unknown>>(
      `SELECT * FROM beta_b_loans WHERE account_label = ? AND loan_type = ? AND status = 'active' LIMIT 1`,
      [input.accountLabel, input.loanType]
    )[0];

    if (existing) {
      const paid = Number(existing.amount_paid);
      const remaining = Math.max(0, input.principalAmount - paid);
      this.requireDb().run(
        `UPDATE beta_b_loans
         SET principal_amount = ?, remaining_balance = ?, promo_apr = ?, regular_apr = ?,
             promo_end_date = COALESCE(?, promo_end_date), notes = ?,
             status = CASE WHEN ? <= 0 THEN 'paid_off' ELSE 'active' END
         WHERE id = ?`,
        [
          input.principalAmount,
          remaining,
          input.promoApr,
          input.regularApr,
          input.promoEndDate,
          input.notes,
          remaining,
          String(existing.id),
        ]
      );
      this.persist();
      return;
    }

    this.requireDb().run(
      `INSERT INTO beta_b_loans (
        id, household_id, member_id, account_id, account_label, loan_type,
        principal_amount, amount_paid, remaining_balance, promo_apr, regular_apr,
        promo_end_date, status, notes
      ) VALUES (?, 'hh-local-001', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'active', ?)`,
      [
        `loan-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        input.memberId,
        input.accountId,
        input.accountLabel,
        input.loanType,
        input.principalAmount,
        input.principalAmount,
        input.promoApr,
        input.regularApr,
        input.promoEndDate,
        input.notes,
      ]
    );
    this.persist();
  }

  public recordLoanPayment(loanId: string, paymentAmount: number): void {
    const existing = this.queryAll<Record<string, unknown>>(
      `SELECT * FROM beta_b_loans WHERE id = ? LIMIT 1`,
      [loanId]
    )[0];
    if (!existing) return;
    const principal = Number(existing.principal_amount);
    const nextPaid = Math.max(0, Number(existing.amount_paid) + paymentAmount);
    const remaining = Math.max(0, principal - nextPaid);
    const status = remaining <= 0.01 ? 'paid_off' : 'active';

    this.requireDb().run(
      `UPDATE beta_b_loans SET amount_paid = ?, remaining_balance = ?, status = ? WHERE id = ?`,
      [nextPaid, remaining, status, loanId]
    );
    this.persist();
  }

  public updateLoan(
    loanId: string,
    updates: { amountPaid?: number; promoApr?: number; regularApr?: number; promoEndDate?: string | null }
  ): void {
    const existing = this.queryAll<Record<string, unknown>>(
      `SELECT * FROM beta_b_loans WHERE id = ? LIMIT 1`,
      [loanId]
    )[0];
    if (!existing) return;

    const principal = Number(existing.principal_amount);
    const amountPaid =
      updates.amountPaid !== undefined ? Math.max(0, updates.amountPaid) : Number(existing.amount_paid);
    const remaining = Math.max(0, principal - amountPaid);
    const promoApr = updates.promoApr !== undefined ? updates.promoApr : Number(existing.promo_apr);
    const regularApr =
      updates.regularApr !== undefined ? updates.regularApr : Number(existing.regular_apr);
    const promoEndDate =
      updates.promoEndDate !== undefined
        ? updates.promoEndDate
        : existing.promo_end_date
        ? String(existing.promo_end_date)
        : null;
    const status = remaining <= 0.01 ? 'paid_off' : 'active';

    this.requireDb().run(
      `UPDATE beta_b_loans
       SET amount_paid = ?, remaining_balance = ?, promo_apr = ?, regular_apr = ?, promo_end_date = ?, status = ?
       WHERE id = ?`,
      [amountPaid, remaining, promoApr, regularApr, promoEndDate, status, loanId]
    );
    this.persist();
  }

  public removeLoan(loanId: string): void {
    this.requireDb().run(`DELETE FROM beta_b_loans WHERE id = ?`, [loanId]);
    this.persist();
  }

  public recordCardDueDate(input: {
    accountId: string | null;
    accountLabel: string;
    statementDate: string | null;
    dueDate: string;
    minimumPayment: number;
    statementBalance: number;
  }): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return;
    this.requireDb().run(
      `INSERT INTO beta_b_card_due_dates (
        id, household_id, account_id, account_label, statement_date, due_date, minimum_payment, statement_balance
      ) VALUES (?, 'hh-local-001', ?, ?, ?, ?, ?, ?)
      ON CONFLICT(household_id, account_label, due_date) DO UPDATE SET
        minimum_payment = excluded.minimum_payment,
        statement_balance = excluded.statement_balance,
        statement_date = COALESCE(excluded.statement_date, beta_b_card_due_dates.statement_date)`,
      [
        `due-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        input.accountId,
        input.accountLabel,
        input.statementDate,
        input.dueDate,
        input.minimumPayment,
        input.statementBalance,
      ]
    );
    this.persist();
  }

  public getMerchantRules(): MerchantRule[] {
    return this.queryAll<Record<string, unknown>>(
      'SELECT * FROM beta_b_merchant_rules ORDER BY merchant_pattern ASC'
    ).map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      merchantPattern: String(r.merchant_pattern),
      category: r.category as CategoryType,
      txType: r.tx_type as TxType,
    }));
  }

  private inferTxTypeForCategory(category: CategoryType, fallback: TxType = 'expense'): TxType {
    if (category === 'Income') return 'income';
    if (category === 'Internal Transfer') return 'transfer';
    if (category === 'Savings Contribution') return 'savings_contribution';
    if (category === 'Uncategorized') return fallback;
    return 'expense';
  }

  public upsertMerchantRule(
    pattern: string,
    category: CategoryType,
    applyToExisting = true
  ): void {
    const cleanPattern = pattern.trim().toUpperCase();
    if (!cleanPattern) return;
    const txType = this.inferTxTypeForCategory(category);

    this.requireDb().run(
      `INSERT INTO beta_b_merchant_rules (id, household_id, merchant_pattern, category, tx_type)
       VALUES (?, 'hh-local-001', ?, ?, ?)
       ON CONFLICT(household_id, merchant_pattern) DO UPDATE SET
         category = excluded.category,
         tx_type = excluded.tx_type`,
      [`rule-${Date.now()}-${Math.floor(Math.random() * 1000)}`, cleanPattern, category, txType]
    );

    if (applyToExisting) {
      const likePattern = `%${cleanPattern}%`;
      this.requireDb().run(
        `UPDATE beta_b_transactions
         SET category = ?, tx_type = ?
         WHERE UPPER(merchant_clean) LIKE ? OR UPPER(merchant_raw) LIKE ?`,
        [category, txType, likePattern, likePattern]
      );
    }
    this.persist();
  }

  public removeMerchantRule(ruleId: string): void {
    this.requireDb().run(`DELETE FROM beta_b_merchant_rules WHERE id = ?`, [ruleId]);
    this.persist();
  }

  public updateTransactionCategory(
    txId: string,
    category: CategoryType,
    learnRule = true
  ): void {
    const row = this.queryAll<Record<string, unknown>>(
      `SELECT merchant_clean, tx_type FROM beta_b_transactions WHERE id = ? LIMIT 1`,
      [txId]
    )[0];
    if (!row) return;

    const txType = this.inferTxTypeForCategory(category, row.tx_type as TxType);
    this.requireDb().run(
      `UPDATE beta_b_transactions SET category = ?, tx_type = ? WHERE id = ?`,
      [category, txType, txId]
    );

    if (learnRule) {
      this.upsertMerchantRule(String(row.merchant_clean), category, true);
    } else {
      this.persist();
    }
  }

  private syncBudgetFloorForCategory(category: CategoryType): void {
    const fixedRow = this.queryAll<{ total: number }>(
      `SELECT SUM(monthly_amount) as total FROM beta_b_fixed_costs WHERE category = ?`,
      [category]
    )[0];
    const fixedFloor = Number(fixedRow?.total ?? 0);

    const existingBudget = this.queryAll<{ id: string; monthly_limit: number }>(
      `SELECT id, monthly_limit FROM beta_b_budgets WHERE category = ? LIMIT 1`,
      [category]
    )[0];

    if (existingBudget) {
      if (Number(existingBudget.monthly_limit) < fixedFloor) {
        this.requireDb().run(
          `UPDATE beta_b_budgets SET monthly_limit = ? WHERE id = ?`,
          [fixedFloor, existingBudget.id]
        );
      }
    } else if (fixedFloor > 0) {
      this.requireDb().run(
        `INSERT INTO beta_b_budgets (id, household_id, category, monthly_limit, ai_recommended_limit, current_spend, is_ai_generated)
         VALUES (?, 'hh-local-001', ?, ?, ?, 0, 0)`,
        [`bdg-${category.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`, category, fixedFloor, fixedFloor]
      );
    }
  }

  public addFixedCost(input: { name: string; category: CategoryType; monthlyAmount: number }): void {
    const cleanName = input.name.trim();
    if (!cleanName) return;
    this.requireDb().run(
      `INSERT INTO beta_b_fixed_costs (id, household_id, name, category, monthly_amount)
       VALUES (?, 'hh-local-001', ?, ?, ?)`,
      [
        `fc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        cleanName,
        input.category,
        Math.max(0, Number(input.monthlyAmount) || 0),
      ]
    );
    this.syncBudgetFloorForCategory(input.category);
    this.persist();
  }

  public updateFixedCost(
    id: string,
    updates: { name?: string; category?: CategoryType; monthlyAmount?: number }
  ): void {
    const existing = this.queryAll<Record<string, unknown>>(
      `SELECT * FROM beta_b_fixed_costs WHERE id = ? LIMIT 1`,
      [id]
    )[0];
    if (!existing) return;

    const name = updates.name?.trim() || String(existing.name);
    const category = updates.category ?? (existing.category as CategoryType);
    const monthlyAmount =
      updates.monthlyAmount !== undefined
        ? Math.max(0, Number(updates.monthlyAmount) || 0)
        : Number(existing.monthly_amount);

    this.requireDb().run(
      `UPDATE beta_b_fixed_costs SET name = ?, category = ?, monthly_amount = ? WHERE id = ?`,
      [name, category, monthlyAmount, id]
    );
    this.syncBudgetFloorForCategory(category);
    this.persist();
  }

  public removeFixedCost(id: string): void {
    this.requireDb().run(`DELETE FROM beta_b_fixed_costs WHERE id = ?`, [id]);
    this.persist();
  }

  public recalculateMemberMonthlyIncome(memberId: string, fallbackEstimate: number | null): number | null {
    // Only count direct deposits from an employer (exclude interest, refunds, e-transfers, government credits)
    const rows = this.queryAll<{ ym: string; total: number }>(
      `SELECT substr(tx_date, 1, 7) as ym, SUM(amount) as total
       FROM beta_b_transactions
       WHERE member_id = ?
         AND tx_type = 'income'
         AND amount > 0
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%INTEREST%'
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%REFUND%'
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%CASHBACK%'
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%E-TRANSFER%'
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%INTERAC%'
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%GST%'
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%HST%'
         AND UPPER(merchant_clean || ' ' || merchant_raw) NOT LIKE '%CCB%'
       GROUP BY substr(tx_date, 1, 7)`,
      [memberId]
    );

    const avg =
      rows.length > 0
        ? Math.round(rows.reduce((s, r) => s + Number(r.total), 0) / rows.length)
        : fallbackEstimate;

    if (avg != null && avg > 0) {
      this.requireDb().run(`UPDATE beta_b_members SET monthly_income = ? WHERE id = ?`, [
        avg,
        memberId,
      ]);

      // Automatically set total monthly budget equal to total household employer income
      const hhIncomeRow = this.queryAll<{ total: number }>(
        `SELECT SUM(monthly_income) as total FROM beta_b_members`
      )[0];
      const totalHouseholdIncome = Math.round(Number(hhIncomeRow?.total ?? avg));
      this.rebalanceBudgetsToIncome(totalHouseholdIncome);
      return avg;
    }
    return null;
  }

  public rebalanceBudgetsToIncome(totalMonthlyIncome: number): void {
    if (totalMonthlyIncome <= 0) return;

    const fixedRows = this.queryAll<{ category: string; total: number }>(
      `SELECT category, SUM(monthly_amount) as total FROM beta_b_fixed_costs GROUP BY category`
    );
    const fixedByCat = new Map(fixedRows.map((r) => [r.category, Math.round(Number(r.total))]));
    const totalFixed = Array.from(fixedByCat.values()).reduce((s, v) => s + v, 0);
    const availableVariable = Math.max(0, totalMonthlyIncome - totalFixed);

    const budgets = this.queryAll<{ id: string; category: string; monthly_limit: number }>(
      `SELECT id, category, monthly_limit FROM beta_b_budgets ORDER BY monthly_limit DESC`
    );
    if (budgets.length === 0) return;

    const currentVarSum = budgets.reduce((s, b) => {
      const floor = fixedByCat.get(b.category) ?? 0;
      return s + Math.max(1, Number(b.monthly_limit) - floor);
    }, 0);

    let allocatedVar = 0;
    budgets.forEach((b, idx) => {
      const floor = fixedByCat.get(b.category) ?? 0;
      let varShare: number;
      if (idx === budgets.length - 1) {
        varShare = Math.max(0, availableVariable - allocatedVar);
      } else {
        const weight = Math.max(1, Number(b.monthly_limit) - floor) / currentVarSum;
        varShare = Math.round(availableVariable * weight);
        allocatedVar += varShare;
      }
      const nextLimit = floor + varShare;
      this.requireDb().run(
        `UPDATE beta_b_budgets SET monthly_limit = ?, ai_recommended_limit = ?, is_ai_generated = 1 WHERE id = ?`,
        [nextLimit, nextLimit, b.id]
      );
    });
    this.persist();
  }

  public saveDocumentToVault(input: VaultSaveInput): VaultSaveResult {
    const existing = this.queryAll<{ id: string }>(
      `SELECT id FROM beta_b_documents WHERE household_id = 'hh-local-001' AND file_hash = ? LIMIT 1`,
      [input.fileHash]
    );
    if (existing.length > 0) {
      return {
        duplicate: true,
        purged: false,
        storageKey: null,
        vaultDir: this.vaultDir,
      };
    }

    const hh = this.queryAll<{ auto_purge_raw_statements: number }>(
      `SELECT auto_purge_raw_statements FROM beta_b_households LIMIT 1`
    )[0];
    const shouldPurge =
      Boolean(hh?.auto_purge_raw_statements) &&
      (input.docType === 'bank_statement' || input.docType === 'cc_statement');

    let storageKey: string | null = null;
    if (!shouldPurge && input.base64Data && this.masterKey) {
      const safeName = path.basename(input.fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
      const targetPath = path.join(this.vaultDir, `${input.fileHash.slice(0, 12)}-${safeName}.enc`);
      const encrypted = encryptBuffer(Buffer.from(input.base64Data, 'base64'), this.masterKey);
      fs.writeFileSync(targetPath, encrypted, { mode: 0o600 });
      storageKey = targetPath;
    }

    this.requireDb().run(
      `INSERT INTO beta_b_documents (id, household_id, uploaded_by, doc_type, storage_key, file_hash, status)
       VALUES (?, 'hh-local-001', ?, ?, ?, ?, 'processed')`,
      [`doc-${Date.now()}`, input.uploadedBy, input.docType, storageKey, input.fileHash]
    );
    this.persist();

    return {
      duplicate: false,
      purged: shouldPurge,
      storageKey,
      vaultDir: this.vaultDir,
    };
  }
}
