import fs from 'node:fs';
import path from 'node:path';
import { extractText } from 'unpdf';
import type {
  BudgetItem,
  CategoryType,
  FinancialAccount,
  HouseholdMember,
  LoanType,
  MerchantRule,
  Transaction,
  TxType,
} from '../src/types';

export interface ExpenseCutSuggestion {
  id: string;
  title: string;
  category: string;
  monthlySavings: number;
  fiveYearImpact: number;
  reason: string;
}

export interface DetectedLoan {
  loanType: LoanType;
  principalAmount: number;
  promoApr: number;
  regularApr: number;
  promoEndDate: string | null;
  notes: string;
}

export interface ParsedStatementResult {
  transactions: Transaction[];
  loans: DetectedLoan[];
  estimatedMonthlyIncome: number | null;
  accountInfo: {
    accountName: string;
    institution: string;
    last4: string;
    bucketType: FinancialAccount['bucketType'];
    ownerMemberId: string | null;
    ownerNameMatched: string | null;
    endingBalance: number | null;
    dueDate: string | null;
    statementDate: string | null;
    minimumPayment: number;
  };
}

export type LlmMode = 'local' | 'cloud';

export interface LlmConfig {
  mode: LlmMode;
  endpoint: string;
  model: string;
}

export interface LlmStatus {
  available: boolean;
  mode: LlmMode;
  endpoint: string;
  model: string;
  installedModels: string[];
  error?: string;
}

const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434';
const DEFAULT_MODEL = 'qwen2.5:14b';

const VALID_CATEGORIES = new Set<CategoryType>([
  'Groceries',
  'Kids & School',
  'Utilities',
  'Housing',
  'Dining',
  'Auto & Transit',
  'Healthcare',
  'Shopping & Tech',
  'Income',
  'Internal Transfer',
  'Savings Contribution',
  'Uncategorized',
]);

const CANADIAN_MERCHANT_RULES: Array<{
  keywords: string[];
  category: CategoryType;
  txType: TxType;
}> = [
  {
    keywords: [
      'COSTCO', 'LOBLAWS', 'NO FRILLS', 'NOFRILLS', 'METRO ', 'SOBEYS', 'FRESHCO',
      'FARM BOY', 'FOOD BASICS', 'FORTINOS', 'ZEHRS', 'SUPERSTORE', 'T&T', 'LONGO',
    ],
    category: 'Groceries',
    txType: 'expense',
  },
  {
    keywords: [
      'TIM HORTONS', 'STARBUCKS', 'MCDONALD', 'WENDY', 'BURGER KING', 'A&W', 'SUBWAY',
      'SWISS CHALET', 'UBER EATS', 'UBEREATS', 'SKIPTHEDISHES', 'SKIP THE DISHES',
      'DOORDASH', 'PIZZA', 'RESTAURANT', 'BISTRO', 'CAFE', 'SUSHI', 'SHAWARMA',
    ],
    category: 'Dining',
    txType: 'expense',
  },
  {
    keywords: [
      'SHELL', 'ESSO', 'PETRO-CANADA', 'PETROCAN', 'ULTRAMAR', 'PRESTO', 'TTC',
      'GO TRANSIT', 'METROLINX', '407 ETR', 'UBER ', 'LYFT', 'GREEN P', 'IMPARK', 'CAA ',
    ],
    category: 'Auto & Transit',
    txType: 'expense',
  },
  {
    keywords: [
      'HYDRO ONE', 'TORONTO HYDRO', 'BC HYDRO', 'HYDRO-QUEBEC', 'ENBRIDGE', 'FORTIS',
      'ROGERS', 'BELL ', 'TELUS', 'FIDO', 'KOODO', 'VIRGIN PLUS', 'FREEDOM MOBILE', 'TEKSAVVY',
    ],
    category: 'Utilities',
    txType: 'expense',
  },
  {
    keywords: [
      'SHOPPERS DRUG', 'REXALL', 'PHARMAPRIX', 'JEAN COUTU', 'DENTAL', 'DENTIST',
      'OPTOMETRIST', 'PHYSIO', 'PHARMACY', 'CLINIC',
    ],
    category: 'Healthcare',
    txType: 'expense',
  },
  {
    keywords: ['MORTGAGE', 'RENT ', 'PROPERTY TAX', 'CONDO FEE', 'STRATA'],
    category: 'Housing',
    txType: 'expense',
  },
  {
    keywords: ['DAYCARE', 'MONTESSORI', 'KUMON', 'TUITION', 'SCHOOL', 'SCHOLASTIC'],
    category: 'Kids & School',
    txType: 'expense',
  },
  {
    keywords: [
      'PAYMENT - THANK YOU', 'PAYMENT THANK YOU', 'PAIEMENT', 'CC PAYMENT', 'CREDIT CARD PAYMENT',
    ],
    category: 'Internal Transfer',
    txType: 'transfer',
  },
  {
    keywords: [
      'PAYROLL', 'SALARY', 'DIRECT DEPOSIT', 'WAGES', 'PAYCHEQUE', 'PAYROLL DEP',
    ],
    category: 'Income',
    txType: 'income',
  },
  {
    keywords: [
      'AMAZON', 'BEST BUY', 'APPLE.COM', 'APPLE STORE', 'CANADIAN TIRE', 'HOME DEPOT',
      'IKEA', 'WINNERS', 'MARSHALLS', 'DOLLARAMA', 'STAPLES',
    ],
    category: 'Shopping & Tech',
    txType: 'expense',
  },
];

export class LocalLlmService {
  private readonly configPath: string;
  private config: LlmConfig;

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.configPath = path.join(userDataDir, 'llm-config.json');
    this.config = this.loadConfig();
  }

  private loadConfig(): LlmConfig {
    if (fs.existsSync(this.configPath)) {
      try {
        return JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as LlmConfig;
      } catch {
        // Fall through to default
      }
    }
    return {
      mode: 'local',
      endpoint: DEFAULT_ENDPOINT,
      model: DEFAULT_MODEL,
    };
  }

  public setConfig(next: Partial<LlmConfig>): LlmConfig {
    this.config = {
      mode: next.mode ?? this.config.mode,
      endpoint: (next.endpoint ?? this.config.endpoint).replace(/\/+$/, ''),
      model: next.model ?? this.config.model,
    };
    fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2));
    return this.config;
  }

  public async getStatus(): Promise<LlmStatus> {
    try {
      const res = await fetch(`${this.config.endpoint}/api/tags`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      const installedModels = (data.models ?? []).map((m) => m.name);
      const selectedModel =
        installedModels.includes(this.config.model) || installedModels.length === 0
          ? this.config.model
          : installedModels[0];

      if (selectedModel !== this.config.model) {
        this.setConfig({ model: selectedModel });
      }

      return {
        available: true,
        mode: this.config.mode,
        endpoint: this.config.endpoint,
        model: selectedModel,
        installedModels,
      };
    } catch (err) {
      return {
        available: false,
        mode: this.config.mode,
        endpoint: this.config.endpoint,
        model: this.config.model,
        installedModels: [],
        error: `Ollama not reachable at ${this.config.endpoint} (${String(err)})`,
      };
    }
  }

  private async chatJson<T>(prompt: string, images?: string[]): Promise<T> {
    const message: Record<string, unknown> = {
      role: 'user',
      content: prompt,
    };
    if (images && images.length > 0) {
      message.images = images;
    }

    const res = await fetch(`${this.config.endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config.model,
        messages: [message],
        format: 'json',
        stream: false,
        keep_alive: '30m',
        options: { temperature: 0.1, num_ctx: 8192 },
      }),
      signal: AbortSignal.timeout(600_000), // 10 minutes per chunk for local 14B inference
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Ollama error (${res.status}): ${text}`);
    }

    const payload = (await res.json()) as { message?: { content?: string } };
    const content = payload.message?.content ?? '{}';
    return JSON.parse(content) as T;
  }

  public async extractTextFromFile(
    fileName: string,
    base64Data: string,
    mimeType?: string
  ): Promise<string> {
    const buf = Buffer.from(base64Data, 'base64');
    const isPdf =
      fileName.toLowerCase().endsWith('.pdf') || mimeType?.toLowerCase().includes('pdf');

    if (isPdf) {
      const { text } = await extractText(new Uint8Array(buf));
      const joined = Array.isArray(text) ? text.join('\n') : String(text ?? '');
      if (joined.trim().length < 20) {
        throw new Error(
          `PDF "${fileName}" appears to be a scanned image with no selectable text. Export a digital PDF or CSV from your bank, or use a vision model.`
        );
      }
      return joined;
    }

    return buf.toString('utf8');
  }

  public async parseStatementFile(
    fileName: string,
    base64Data: string,
    mimeType: string,
    members: HouseholdMember[],
    fallbackMemberId: string,
    accountLabel?: string,
    learnedRules: MerchantRule[] = [],
    onChunkProgress?: (chunkIndex: number, totalChunks: number) => void
  ): Promise<ParsedStatementResult> {
    const fullText = await this.extractTextFromFile(fileName, base64Data, mimeType);
    return this.parseStatementText(
      fullText,
      members,
      fallbackMemberId,
      accountLabel ?? fileName,
      learnedRules,
      onChunkProgress,
      fileName
    );
  }

  private classifyMerchant(
    merchantRaw: string,
    merchantClean: string,
    llmCategory: CategoryType | undefined,
    llmTxType: TxType | undefined,
    learnedRules: MerchantRule[]
  ): { category: CategoryType; txType: TxType } {
    const haystack = `${merchantRaw} ${merchantClean}`.toUpperCase();

    // Tier 1: User's learned merchant rules
    for (const rule of learnedRules) {
      if (rule.merchantPattern && haystack.includes(rule.merchantPattern.toUpperCase())) {
        return { category: rule.category, txType: rule.txType };
      }
    }

    // Tier 2: Deterministic Canadian merchant rules
    for (const rule of CANADIAN_MERCHANT_RULES) {
      if (rule.keywords.some((kw) => haystack.includes(kw))) {
        return { category: rule.category, txType: rule.txType };
      }
    }

    // Tier 3: LLM classification, or 'Uncategorized' when unsure (never dump into Shopping & Tech)
    if (llmCategory && VALID_CATEGORIES.has(llmCategory)) {
      return { category: llmCategory, txType: llmTxType ?? 'expense' };
    }
    return { category: 'Uncategorized', txType: llmTxType ?? 'expense' };
  }

  private matchMemberByName(ownerName: string | undefined, members: HouseholdMember[]): HouseholdMember | null {
    if (!ownerName) return null;
    const target = ownerName.trim().toLowerCase();
    if (!target) return null;
    for (const m of members) {
      const mName = m.displayName.trim().toLowerCase();
      if (!mName) continue;
      if (target === mName || target.includes(mName) || mName.includes(target)) {
        return m;
      }
    }
    return null;
  }

  public async parseStatementText(
    rawText: string,
    members: HouseholdMember[],
    fallbackMemberId: string,
    accountLabel = 'Uploaded Statement',
    learnedRules: MerchantRule[] = [],
    onChunkProgress?: (chunkIndex: number, totalChunks: number) => void,
    sourceFileName?: string
  ): Promise<ParsedStatementResult> {
    // Split on line boundaries (~2,500 chars/chunk) so transactions aren't cut mid-line
    // and each 14B inference completes quickly without timing out.
    const chunkSize = 2500;
    const chunks: string[] = [];
    const lines = rawText.split(/\r?\n/);
    let current = '';
    for (const line of lines) {
      if (current.length + line.length + 1 > chunkSize && current.length > 0) {
        chunks.push(current);
        current = '';
        if (chunks.length >= 100) break;
      }
      current += (current ? '\n' : '') + line;
    }
    if (current && chunks.length < 100) {
      chunks.push(current);
    }

    const allTxs: Transaction[] = [];
    const allLoans: DetectedLoan[] = [];
    const today = new Date().toISOString().slice(0, 10);
    const validBuckets = new Set<FinancialAccount['bucketType']>([
      'TFSA',
      'RRSP',
      'RESP',
      'Investments',
      'Checking',
      'Savings',
      'Credit Card',
    ]);
    const validLoanTypes = new Set<LoanType>([
      'cash_advance',
      'promo_apr_balance',
      'balance_transfer',
    ]);

    let llmEstimatedMonthlyIncome: number | null = null;
    let accountInfo: ParsedStatementResult['accountInfo'] = {
      accountName: accountLabel,
      institution: 'Bank',
      last4: '',
      bucketType: 'Checking',
      ownerMemberId: null,
      ownerNameMatched: null,
      endingBalance: null,
      dueDate: null,
      statementDate: null,
      minimumPayment: 0,
    };

    for (let c = 0; c < chunks.length; c++) {
      onChunkProgress?.(c, chunks.length);
      const isFirst = c === 0;
      const hasLoanKeywords = /apr|promo|advance|balance transfer|interest rate|cash adv/i.test(
        chunks[c]
      );
      const loanInstruction =
        isFirst || hasLoanKeywords
          ? `Also inspect for any credit card cash advances, promotional APR balances, or balance transfers. If found, include them in "loans": [ { "loan_type": "cash_advance|promo_apr_balance|balance_transfer", "principal_amount": number, "promo_apr": number, "regular_apr": number, "promo_end_date": "YYYY-MM-DD" or null, "notes": "string" } ].`
          : '';

      const prompt = isFirst
        ? `You are BETA-B's Canadian financial statement validator and parser.
First, determine if this document is a genuine bank, credit card, investment, or registered account (TFSA/RRSP/RESP) statement. If it is NOT a financial statement (e.g. a resume, article, manual, random text, or unrelated document), set "is_statement": false and explain why in "rejection_reason".
If it IS a statement, also extract "account_info" (account_name, institution, last4, bucket_type from ["TFSA","RRSP","RESP","Investments","Checking","Savings","Credit Card"], owner_name as printed on the statement, ending_balance as number or null, estimated_monthly_income as number or null based ONLY on employer payroll/salary direct-deposit inflows), "transactions", and any "loans" (cash advances / promo APR balances with APRs and promo end dates).
IMPORTANT:
- Classify as tx_type="income" and category="Income" ONLY when the credit is a direct deposit / payroll / salary from an employer. Do NOT classify interest, refunds, cash back, government credits, or personal Interac e-transfers as employer income (use "Internal Transfer" for e-transfers/refunds).
- ONLY extract individual dated line-item transactions from the Transaction Details / Account Activity section.
- STRICTLY IGNORE summary sections such as Personal Spending Summary, Year-to-Date / Annual Spending Summary, Spending by Category, Account Summary, Previous Balance, New Balance, Total Purchases, Total Payments, Rewards/Points Summary, and Interest Rate tables. Do NOT turn summary totals into transactions.
Category guide:
- Groceries: supermarkets, Costco, Loblaws, No Frills, Metro, Sobeys, FreshCo
- Dining: restaurants, coffee shops (Tim Hortons, Starbucks), Uber Eats, DoorDash
- Auto & Transit: gas stations (Shell, Esso, Petro-Canada), Presto, transit, parking, 407 ETR
- Utilities: hydro, gas, water, internet, cell phone (Rogers, Bell, Telus, Hydro One, Enbridge)
- Housing: rent, mortgage, property tax, condo fees
- Kids & School: daycare, tuition, school fees, kids activities
- Healthcare: pharmacies (Shoppers Drug Mart, Rexall), dental, clinic, optical
- Shopping & Tech: retail stores, Amazon, electronics, hardware, clothing
- Internal Transfer: credit card bill payments ("Payment - Thank You"), transfers between own accounts
- Uncategorized: USE THIS whenever you are unsure what the merchant is! Do NOT guess "Shopping & Tech" if unsure.
${loanInstruction}
Return JSON:
{
  "is_statement": boolean,
  "rejection_reason": "string",
  "account_info": { "account_name": "string", "institution": "string", "last4": "string", "bucket_type": "Checking", "owner_name": "string", "ending_balance": number | null, "estimated_monthly_income": number | null, "due_date": "YYYY-MM-DD" | null, "statement_date": "YYYY-MM-DD" | null, "minimum_payment": number },
  "loans": [ { "loan_type": "cash_advance|promo_apr_balance|balance_transfer", "principal_amount": number, "promo_apr": number, "regular_apr": number, "promo_end_date": "YYYY-MM-DD" | null, "notes": "string" } ],
  "transactions": [ { "tx_date": "YYYY-MM-DD", "merchant_raw": "string", "merchant_clean": "string", "tx_type": "income|expense|transfer|savings_contribution", "category": "Groceries|Kids & School|Utilities|Housing|Dining|Auto & Transit|Healthcare|Shopping & Tech|Income|Internal Transfer|Savings Contribution|Uncategorized", "amount": number, "tax_amount": number } ]
}
Classify credit card bill payments or internal transfers as tx_type="transfer" and category="Internal Transfer". Use positive numbers for amount.
Document text (part 1/${chunks.length}):\n${chunks[c]}`
        : `Extract ONLY individual dated line-item transactions from the Transaction Details / Account Activity section${hasLoanKeywords ? ' (and any cash advances / promo APR loans)' : ''}. STRICTLY IGNORE Personal Spending Summary, Year-to-Date Summary, Account Summary, Total Purchases, Total Payments, or Rewards Summary tables.
Return JSON:
{ ${hasLoanKeywords ? '"loans": [ { "loan_type": "cash_advance|promo_apr_balance|balance_transfer", "principal_amount": number, "promo_apr": number, "regular_apr": number, "promo_end_date": "YYYY-MM-DD" | null, "notes": "string" } ], ' : ''}"transactions": [ { "tx_date": "YYYY-MM-DD", "merchant_raw": "string", "merchant_clean": "string", "tx_type": "income|expense|transfer|savings_contribution", "category": "Groceries|Kids & School|Utilities|Housing|Dining|Auto & Transit|Healthcare|Shopping & Tech|Income|Internal Transfer|Savings Contribution|Uncategorized", "amount": number, "tax_amount": number } ] }.
Statement text (part ${c + 1}/${chunks.length}):\n${chunks[c]}`;

      const parsed = await this.chatJson<{
        is_statement?: boolean;
        rejection_reason?: string;
        account_info?: {
          account_name?: string;
          institution?: string;
          last4?: string;
          bucket_type?: FinancialAccount['bucketType'];
          owner_name?: string;
          ending_balance?: number | null;
          estimated_monthly_income?: number | null;
          due_date?: string | null;
          statement_date?: string | null;
          minimum_payment?: number;
        };
        loans?: Array<{
          loan_type?: LoanType;
          principal_amount?: number;
          promo_apr?: number;
          regular_apr?: number;
          promo_end_date?: string | null;
          notes?: string;
        }>;
        transactions?: Array<{
          tx_date?: string;
          merchant_raw?: string;
          merchant_clean?: string;
          tx_type?: TxType;
          category?: CategoryType;
          amount?: number;
          tax_amount?: number;
        }>;
      }>(prompt);

      if (isFirst) {
        if (parsed.is_statement === false) {
          throw new Error(
            `Rejected: ${parsed.rejection_reason || 'This file does not appear to be a financial statement.'}`
          );
        }
        const info = parsed.account_info;
        const matchedMember = this.matchMemberByName(info?.owner_name, members);
        const bucket =
          info?.bucket_type && validBuckets.has(info.bucket_type) ? info.bucket_type : 'Checking';
        const last4 = (info?.last4 ?? '').replace(/\D/g, '').slice(-4);
        const inst = info?.institution?.trim() || 'Bank';
        const accName = info?.account_name?.trim() || `${inst} ${bucket}${last4 ? ` ••${last4}` : ''}`;

        accountInfo = {
          accountName: accName,
          institution: inst,
          last4,
          bucketType: bucket,
          ownerMemberId: matchedMember ? matchedMember.id : null,
          ownerNameMatched: matchedMember ? matchedMember.displayName : null,
          endingBalance:
            info?.ending_balance != null && !Number.isNaN(Number(info.ending_balance))
              ? Number(info.ending_balance)
              : null,
          dueDate:
            info?.due_date && /^\d{4}-\d{2}-\d{2}$/.test(info.due_date) ? info.due_date : null,
          statementDate:
            info?.statement_date && /^\d{4}-\d{2}-\d{2}$/.test(info.statement_date)
              ? info.statement_date
              : null,
          minimumPayment: Math.abs(Number(info?.minimum_payment ?? 0)),
        };
        llmEstimatedMonthlyIncome =
          info?.estimated_monthly_income != null && Number(info.estimated_monthly_income) > 0
            ? Number(info.estimated_monthly_income)
            : null;
      }

      const assignedMemberId = accountInfo.ownerMemberId ?? fallbackMemberId;
      const formattedAccountLabel = accountInfo.last4
        ? `${accountInfo.institution} ••${accountInfo.last4}`
        : accountInfo.accountName;

      const summaryLineRe =
        /^(total purchases|total payments|total credits|total debits|previous balance|new balance|ending balance|opening balance|closing balance|minimum payment|credit limit|available credit|personal spending summary|spending summary|year[- ]to[- ]date|ytd total|annual summary)/i;

      for (const [idx, t] of (parsed.transactions ?? []).entries()) {
        const mRaw = t.merchant_raw ?? t.merchant_clean ?? 'Statement Entry';
        const mClean = t.merchant_clean ?? 'Statement Entry';
        if (summaryLineRe.test(mClean.trim()) || summaryLineRe.test(mRaw.trim())) {
          continue;
        }
        const classified = this.classifyMerchant(
          mRaw,
          mClean,
          t.category,
          t.tx_type,
          learnedRules
        );
        allTxs.push({
          id: `tx-llm-${Date.now()}-${c}-${idx}`,
          householdId: 'hh-local-001',
          memberId: assignedMemberId,
          accountId: 'acc-chk-joint',
          accountLabel: formattedAccountLabel,
          visibility: 'household',
          txType: classified.txType,
          merchantRaw: mRaw,
          merchantClean: mClean,
          category: classified.category,
          savingsBucket: null,
          amount: Math.abs(Number(t.amount ?? 0)),
          taxAmount: Math.abs(Number(t.tax_amount ?? 0)),
          currency: 'CAD',
          txDate: t.tx_date && /^\d{4}-\d{2}-\d{2}$/.test(t.tx_date) ? t.tx_date : today,
          hasReceipt: false,
          hasStatement: true,
          sourceFileName: sourceFileName ?? accountLabel,
          mergedSourceBadge: `Local LLM (${this.config.model})`,
          lineItems: [],
          needsDuplicateReview: false,
        });
      }

      for (const l of parsed.loans ?? []) {
        const principal = Math.abs(Number(l.principal_amount ?? 0));
        if (principal <= 0) continue;
        const loanType = l.loan_type && validLoanTypes.has(l.loan_type) ? l.loan_type : 'cash_advance';
        allLoans.push({
          loanType,
          principalAmount: principal,
          promoApr: Number(l.promo_apr ?? 0),
          regularApr: Number(l.regular_apr ?? 20.99),
          promoEndDate:
            l.promo_end_date && /^\d{4}-\d{2}-\d{2}$/.test(l.promo_end_date)
              ? l.promo_end_date
              : null,
          notes: l.notes?.trim() || 'Detected on uploaded statement',
        });
      }
    }

    if (allTxs.length === 0 && allLoans.length === 0) {
      throw new Error('Rejected: No valid financial transactions were found in this file.');
    }

    // Compute average monthly income from extracted income transactions if present
    const incomeByMonth = new Map<string, number>();
    for (const tx of allTxs) {
      if (tx.txType === 'income' && tx.amount > 0) {
        const ym = tx.txDate.slice(0, 7);
        incomeByMonth.set(ym, (incomeByMonth.get(ym) ?? 0) + tx.amount);
      }
    }
    const avgTxMonthlyIncome =
      incomeByMonth.size > 0
        ? Math.round(
            Array.from(incomeByMonth.values()).reduce((s, v) => s + v, 0) / incomeByMonth.size
          )
        : null;

    const estimatedMonthlyIncome = avgTxMonthlyIncome ?? llmEstimatedMonthlyIncome;

    return { transactions: allTxs, loans: allLoans, estimatedMonthlyIncome, accountInfo };
  }

  public async parseReceiptImage(
    base64Image: string,
    memberId: string
  ): Promise<Transaction> {
    const prompt = `Extract this Canadian receipt into JSON:
{ "tx_date": "YYYY-MM-DD", "merchant_clean": "string", "category": "Groceries|Kids & School|Utilities|Housing|Dining|Auto & Transit|Healthcare|Shopping & Tech", "amount": number, "tax_amount": number, "line_items": [ { "name": "string", "price": number } ] }.`;

    const parsed = await this.chatJson<{
      tx_date?: string;
      merchant_clean?: string;
      category?: CategoryType;
      amount?: number;
      tax_amount?: number;
      line_items?: Array<{ name: string; price: number }>;
    }>(prompt, [base64Image]);

    const cat =
      parsed.category && VALID_CATEGORIES.has(parsed.category) ? parsed.category : 'Groceries';
    return {
      id: `tx-llm-rcpt-${Date.now()}`,
      householdId: 'hh-local-001',
      memberId,
      accountId: 'acc-chk-joint',
      accountLabel: 'Local Receipt Scan',
      visibility: 'household',
      txType: 'expense',
      merchantRaw: parsed.merchant_clean ?? 'Receipt',
      merchantClean: parsed.merchant_clean ?? 'Scanned Receipt',
      category: cat,
      savingsBucket: null,
      amount: Math.abs(Number(parsed.amount ?? 0)),
      taxAmount: Math.abs(Number(parsed.tax_amount ?? 0)),
      currency: 'CAD',
      txDate:
        parsed.tx_date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.tx_date)
          ? parsed.tx_date
          : new Date().toISOString().slice(0, 10),
      hasReceipt: true,
      hasStatement: false,
      mergedSourceBadge: `Local LLM (${this.config.model})`,
      lineItems: parsed.line_items ?? [],
      needsDuplicateReview: false,
    };
  }

  public async generateBudgetRecommendations(
    currentBudgets: BudgetItem[],
    monthlyIncome: number
  ): Promise<{ budgets: Array<{ id: string; monthlyLimit: number }>; summary: string }> {
    const prompt = `You are BETA-B's Canadian household budget advisor. Monthly net household income is $${monthlyIncome} CAD.
Given these current category spends and limits:
${JSON.stringify(
  currentBudgets.map((b) => ({
    id: b.id,
    category: b.category,
    currentSpend: b.currentSpend,
    currentLimit: b.monthlyLimit,
  }))
)}
Return JSON: { "budgets": [ { "id": "string", "monthlyLimit": number } ], "summary": "one short sentence explaining the recommended CAD caps" }.`;

    const result = await this.chatJson<{
      budgets?: Array<{ id: string; monthlyLimit: number }>;
      summary?: string;
    }>(prompt);

    return {
      budgets: result.budgets ?? [],
      summary:
        result.summary ??
        `Local LLM (${this.config.model}) generated CAD budget caps from your household spending.`,
    };
  }

  public async generateExpenseCutSuggestions(
    transactions: Transaction[],
    budgets: BudgetItem[],
    monthlyIncome: number
  ): Promise<ExpenseCutSuggestion[]> {
    const expenses = transactions.filter((t) => t.txType === 'expense');
    const byCategory = new Map<string, number>();
    const byMerchant = new Map<string, number>();

    for (const tx of expenses) {
      byCategory.set(tx.category, (byCategory.get(tx.category) ?? 0) + tx.amount);
      byMerchant.set(tx.merchantClean, (byMerchant.get(tx.merchantClean) ?? 0) + tx.amount);
    }

    const topMerchants = Array.from(byMerchant.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([merchant, total]) => ({ merchant, total: Math.round(total * 100) / 100 }));

    const categoryTotals = Array.from(byCategory.entries()).map(([category, total]) => ({
      category,
      total: Math.round(total * 100) / 100,
    }));

    const prompt = `You are BETA-B's Canadian personal finance coach.
Household monthly income: $${monthlyIncome} CAD.
Expense totals by category: ${JSON.stringify(categoryTotals)}
Top merchants: ${JSON.stringify(topMerchants)}
Current monthly budget caps: ${JSON.stringify(budgets.map((b) => ({ category: b.category, limit: b.monthlyLimit })))}

Suggest 3 to 5 concrete, realistic ways to cut down on expenses based on this income and spending data.
Return JSON: { "suggestions": [ { "title": "string", "category": "string", "monthlySavings": number, "reason": "string" } ] }.`;

    const result = await this.chatJson<{
      suggestions?: Array<{
        title?: string;
        category?: string;
        monthlySavings?: number;
        reason?: string;
      }>;
    }>(prompt);

    return (result.suggestions ?? [])
      .filter((s) => s.title && Number(s.monthlySavings) > 0)
      .map((s, idx) => {
        const monthly = Math.round(Number(s.monthlySavings));
        return {
          id: `cut-${Date.now()}-${idx}`,
          title: String(s.title),
          category: String(s.category || 'Dining'),
          monthlySavings: monthly,
          fiveYearImpact: monthly * 60,
          reason: String(s.reason || 'Based on your recent spending patterns.'),
        };
      });
  }
}
