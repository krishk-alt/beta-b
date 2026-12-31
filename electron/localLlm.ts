import fs from 'node:fs';
import path from 'node:path';
import { extractText } from 'unpdf';
import type { BudgetItem, CategoryType, Transaction, TxType } from '../src/types';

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
]);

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
        keep_alive: '15m',
        options: { temperature: 0.1, num_ctx: 8192 },
      }),
      signal: AbortSignal.timeout(300_000), // 5 minutes per chunk for local 14B inference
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
    memberId: string,
    accountLabel?: string
  ): Promise<Transaction[]> {
    const fullText = await this.extractTextFromFile(fileName, base64Data, mimeType);
    return this.parseStatementText(fullText, memberId, accountLabel ?? fileName);
  }

  public async parseStatementText(
    rawText: string,
    memberId: string,
    accountLabel = 'Uploaded Statement'
  ): Promise<Transaction[]> {
    // Split on line boundaries (~3,500 chars/chunk) so transactions aren't cut mid-line
    // and each 14B inference completes well within timeout.
    const chunkSize = 3500;
    const chunks: string[] = [];
    const lines = rawText.split(/\r?\n/);
    let current = '';
    for (const line of lines) {
      if (current.length + line.length + 1 > chunkSize && current.length > 0) {
        chunks.push(current);
        current = '';
        if (chunks.length >= 20) break;
      }
      current += (current ? '\n' : '') + line;
    }
    if (current && chunks.length < 20) {
      chunks.push(current);
    }

    const allTxs: Transaction[] = [];
    const today = new Date().toISOString().slice(0, 10);

    for (let c = 0; c < chunks.length; c++) {
      const prompt = `You are BETA-B's Canadian financial parser. Extract transactions from this bank/credit card statement into JSON.
Return an object: { "transactions": [ { "tx_date": "YYYY-MM-DD", "merchant_raw": "string", "merchant_clean": "string", "tx_type": "income|expense|transfer|savings_contribution", "category": "Groceries|Kids & School|Utilities|Housing|Dining|Auto & Transit|Healthcare|Shopping & Tech|Income|Internal Transfer|Savings Contribution", "amount": number, "tax_amount": number } ] }.
Classify credit card bill payments or internal transfers as tx_type="transfer" and category="Internal Transfer". Use positive numbers for amount.
Statement text (part ${c + 1}/${chunks.length}):\n${chunks[c]}`;

      const parsed = await this.chatJson<{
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

      for (const [idx, t] of (parsed.transactions ?? []).entries()) {
        const cat = t.category && VALID_CATEGORIES.has(t.category) ? t.category : 'Shopping & Tech';
        allTxs.push({
          id: `tx-llm-${Date.now()}-${c}-${idx}`,
          householdId: 'hh-local-001',
          memberId,
          accountId: 'acc-chk-joint',
          accountLabel,
          visibility: 'household',
          txType: t.tx_type ?? 'expense',
          merchantRaw: t.merchant_raw ?? t.merchant_clean ?? 'Statement Entry',
          merchantClean: t.merchant_clean ?? 'Statement Entry',
          category: cat,
          savingsBucket: null,
          amount: Math.abs(Number(t.amount ?? 0)),
          taxAmount: Math.abs(Number(t.tax_amount ?? 0)),
          currency: 'CAD',
          txDate: t.tx_date && /^\d{4}-\d{2}-\d{2}$/.test(t.tx_date) ? t.tx_date : today,
          hasReceipt: false,
          hasStatement: true,
          mergedSourceBadge: `Local LLM (${this.config.model})`,
          lineItems: [],
          needsDuplicateReview: false,
        });
      }
    }

    return allTxs;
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
}
