import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { decryptBuffer, encryptBuffer } from './cryptoVault';
import type {
  BudgetItem,
  FinancialAccount,
  HouseholdMember,
  HouseholdSettings,
  MemberRole,
  Transaction,
} from '../src/types';

export interface LocalDbState {
  household: HouseholdSettings;
  members: HouseholdMember[];
  accounts: FinancialAccount[];
  transactions: Transaction[];
  budgets: BudgetItem[];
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
  ytd_contribution REAL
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
      ['hh-local-001', 'Maple Ridge Family']
    );

    const members: Array<[string, string, string, MemberRole, string, string, number]> = [
      ['mem-alex', 'hh-local-001', 'Alex', 'admin', '#059669', 'AL', 6850],
      ['mem-maya', 'hh-local-001', 'Maya', 'adult', '#4F46E5', 'MY', 5900],
      ['mem-jiya', 'hh-local-001', 'Jiya', 'dependent', '#0EA5E9', 'JY', 240],
      ['mem-leo', 'hh-local-001', 'Leo', 'dependent', '#F59E0B', 'LE', 0],
    ];
    for (const m of members) {
      this.requireDb().run(
        `INSERT INTO beta_b_members (id, household_id, display_name, role, avatar_color, initials, monthly_income)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        m
      );
    }

    const accounts: Array<[string, string, string | null, number, string, string, string, string, number, number | null, number | null]> = [
      ['acc-tfsa-alex', 'hh-local-001', 'mem-alex', 0, 'Questrade TFSA', 'Questrade', '9012', 'TFSA', 42800, 7000, 5400],
      ['acc-tfsa-maya', 'hh-local-001', 'mem-maya', 0, 'Wealthsimple TFSA', 'Wealthsimple', '3310', 'TFSA', 38450, 7000, 4800],
      ['acc-rrsp-joint', 'hh-local-001', 'mem-alex', 1, 'RBC Direct RRSP', 'RBC', '7741', 'RRSP', 94200, 24500, 14400],
      ['acc-resp-kids', 'hh-local-001', 'mem-jiya', 1, 'Family RESP (Jiya & Leo)', 'TD Waterhouse', '5519', 'RESP', 28600, 5000, 4200],
      ['acc-inv-maya', 'hh-local-001', 'mem-maya', 1, 'Non-Reg ETF Portfolio', 'Wealthsimple', '1104', 'Investments', 31900, null, null],
      ['acc-chk-joint', 'hh-local-001', null, 1, 'EQ Joint Checking', 'EQ Bank', '2290', 'Checking', 11420, null, null],
      ['acc-sav-hisa', 'hh-local-001', null, 1, 'High-Interest Emergency Fund', 'EQ Bank', '8834', 'Savings', 24500, null, null],
    ];
    for (const a of accounts) {
      this.requireDb().run(
        `INSERT INTO beta_b_accounts (id, household_id, member_id, is_shared, account_name, institution, last4, bucket_type, current_balance, annual_limit, ytd_contribution)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        a
      );
    }

    const budgets: Array<[string, string, string, number, number, number]> = [
      ['bdg-groceries', 'hh-local-001', 'Groceries', 1350, 1320, 1128.45],
      ['bdg-housing', 'hh-local-001', 'Housing', 2850, 2850, 2850.0],
      ['bdg-utilities', 'hh-local-001', 'Utilities', 420, 410, 364.8],
      ['bdg-kids', 'hh-local-001', 'Kids & School', 680, 650, 542.0],
      ['bdg-dining', 'hh-local-001', 'Dining', 520, 480, 468.9],
      ['bdg-auto', 'hh-local-001', 'Auto & Transit', 640, 620, 519.35],
    ];
    for (const b of budgets) {
      this.requireDb().run(
        `INSERT INTO beta_b_budgets (id, household_id, category, monthly_limit, ai_recommended_limit, current_spend, is_ai_generated)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        b
      );
    }

    const txs: Array<SqlValue[]> = [
      [
        'tx-101', 'hh-local-001', 'mem-alex', 'acc-chk-joint', 'Visa ••4821', 'household', 'expense',
        'COSTCO WHOLESALE W514', 'Costco Wholesale', 'Groceries', null, 142.8, 16.43, '2026-12-13',
        1, 1, 'Receipt + Visa ••4821',
        JSON.stringify([
          { name: 'Kirkland Organic Milk 4L (x2)', price: 21.98 },
          { name: 'Atlantic Salmon Fillets', price: 34.5 },
          { name: 'Honeycrisp Apples 3kg', price: 14.99 },
          { name: 'Paper Towels 12-Pack', price: 24.99 },
          { name: 'Olive Oil & Pantry Staples', price: 29.91 },
        ]),
        0, 0.98, 'Matched cleared Visa ••4821 charge ($142.80) with uploaded Costco receipt.',
      ],
      [
        'tx-102', 'hh-local-001', 'mem-maya', 'acc-chk-joint', 'Mastercard ••1904', 'household', 'expense',
        'HYDRO ONE NETWORKS', 'Hydro One', 'Utilities', null, 184.5, 21.23, '2026-12-12',
        1, 1, 'Gmail + Statement',
        JSON.stringify([
          { name: 'Electricity Delivery & Usage (Nov–Dec)', price: 163.27 },
          { name: 'Ontario HST (13%)', price: 21.23 },
        ]),
        0, 0.95, 'E-bill from Hydro One matched bank debit on 2026-12-12.',
      ],
      [
        'tx-103', 'hh-local-001', 'mem-jiya', 'acc-chk-joint', 'Visa ••4821', 'household', 'expense',
        'TORONTO DISTRICT SCH BRD', 'School Robotics & Field Trip', 'Kids & School', null, 95.0, 0, '2026-12-11',
        1, 1, 'Receipt + Visa ••4821',
        JSON.stringify([
          { name: 'STEM Robotics Club Registration', price: 65.0 },
          { name: 'Science Centre Field Trip', price: 30.0 },
        ]),
        0, 0.94, 'School Cash Online email receipt merged with Visa ••4821.',
      ],
      [
        'tx-104', 'hh-local-001', 'mem-alex', 'acc-tfsa-alex', 'EQ Checking ••2290', 'household', 'savings_contribution',
        'QUESTRADE TFSA CONTRIB', 'Questrade TFSA Auto-Deposit', 'Savings Contribution', 'TFSA', 600.0, 0, '2026-12-10',
        0, 1, null, '[]', 0, null, null,
      ],
      [
        'tx-105', 'hh-local-001', 'mem-maya', 'acc-chk-joint', 'Visa ••4821', 'household', 'expense',
        'FARM BOY #042', 'Farm Boy Fresh Market', 'Groceries', null, 78.4, 4.12, '2026-12-09',
        1, 0, null,
        JSON.stringify([
          { name: 'Fresh Produce & Bakery', price: 48.28 },
          { name: 'Prepared Dinner Items', price: 26.0 },
        ]),
        1, 0.72, 'Possible match with pending Farm Boy debit ($78.40) from Dec 10.',
      ],
      [
        'tx-106', 'hh-local-001', 'mem-leo', 'acc-resp-kids', 'EQ Checking ••2290', 'household', 'savings_contribution',
        'TD RESP CONTRIBUTION', 'Family RESP Contribution', 'Savings Contribution', 'RESP', 350.0, 0, '2026-12-08',
        0, 1, null, '[]', 0, null, null,
      ],
      [
        'tx-107', 'hh-local-001', 'mem-alex', 'acc-chk-joint', 'EQ Checking ••2290', 'household', 'income',
        'NORTHERN TECH PAYROLL', 'Bi-Weekly Payroll Deposit', 'Income', 'Checking', 3425.0, 0, '2026-12-06',
        0, 1, null, '[]', 0, null, null,
      ],
    ];

    for (const t of txs) {
      this.requireDb().run(
        `INSERT INTO beta_b_transactions (
          id, household_id, member_id, account_id, account_label, visibility, tx_type,
          merchant_raw, merchant_clean, category, savings_bucket, amount, tax_amount, tx_date,
          has_receipt, has_statement, merged_source_badge, line_items, needs_duplicate_review,
          dedupe_confidence, dedupe_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        t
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

    return {
      household,
      members,
      accounts,
      transactions,
      budgets,
      dbPath: this.dbPath,
      dbHash: this.getDatabaseHash(),
    };
  }

  public addTransaction(tx: Transaction): void {
    this.requireDb().run(
      `INSERT INTO beta_b_transactions (
        id, household_id, member_id, account_id, account_label, visibility, tx_type,
        merchant_raw, merchant_clean, category, savings_bucket, amount, tax_amount, tx_date,
        has_receipt, has_statement, merged_source_badge, line_items, needs_duplicate_review,
        dedupe_confidence, dedupe_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

  public removeMember(id: string): void {
    this.requireDb().run(`DELETE FROM beta_b_members WHERE id = ? AND role != 'admin'`, [id]);
    this.persist();
  }

  public updateBudgetLimit(id: string, newLimit: number): void {
    this.requireDb().run(`UPDATE beta_b_budgets SET monthly_limit = ?, is_ai_generated = 0 WHERE id = ?`, [
      newLimit,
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
