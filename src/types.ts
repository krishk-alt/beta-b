export type MemberRole = 'admin' | 'adult' | 'dependent';

export type BucketType =
  | 'TFSA'
  | 'RRSP'
  | 'RESP'
  | 'Investments'
  | 'Checking'
  | 'Savings'
  | 'Credit Card';

export type SavingsBucket = Exclude<BucketType, 'Credit Card'>;

export type TxType = 'income' | 'expense' | 'transfer' | 'savings_contribution';

export type CategoryType =
  | 'Groceries'
  | 'Kids & School'
  | 'Utilities'
  | 'Housing'
  | 'Dining'
  | 'Auto & Transit'
  | 'Healthcare'
  | 'Shopping & Tech'
  | 'Income'
  | 'Internal Transfer'
  | 'Savings Contribution'
  | 'Uncategorized';

export type AppTab = 'overview' | 'scan' | 'forecast' | 'family';

export interface HouseholdMember {
  id: string;
  householdId: string;
  displayName: string;
  role: MemberRole;
  avatarColor: string;
  initials: string;
  monthlyIncome: number;
}

export interface FinancialAccount {
  id: string;
  householdId: string;
  memberId: string | null; // null = joint account
  isShared: boolean;
  accountName: string;
  institution: string;
  last4: string;
  bucketType: BucketType;
  currentBalance: number;
  annualLimit?: number;
  ytdContribution?: number;
}

export interface LineItem {
  name: string;
  price: number;
}

export interface Transaction {
  id: string;
  householdId: string;
  memberId: string;
  accountId: string;
  accountLabel: string;
  visibility: 'household' | 'private';
  txType: TxType;
  merchantRaw: string;
  merchantClean: string;
  category: CategoryType;
  savingsBucket: SavingsBucket | null;
  amount: number;
  taxAmount: number;
  currency: 'CAD';
  txDate: string; // YYYY-MM-DD
  hasReceipt: boolean;
  hasStatement: boolean;
  sourceFileName?: string;
  mergedSourceBadge?: string;
  lineItems: LineItem[];
  needsDuplicateReview: boolean;
  dedupeConfidence?: number;
  dedupeReason?: string;
}

export interface BudgetItem {
  id: string;
  category: Exclude<CategoryType, 'Income' | 'Internal Transfer' | 'Savings Contribution'>;
  monthlyLimit: number;
  aiRecommendedLimit: number;
  currentSpend: number;
  isAiGenerated: boolean;
}

export interface MonthlyCashFlowPoint {
  month: string;
  income: number;
  expenses: number;
  savings: number;
}

export interface HouseholdSettings {
  id: string;
  name: string;
  baseCurrency: 'CAD';
  lastGmailSyncAt: string | null;
  autoPurgeRawStatements: boolean;
}

export type LoanType = 'cash_advance' | 'promo_apr_balance' | 'balance_transfer';

export interface LoanItem {
  id: string;
  householdId: string;
  memberId: string | null;
  accountId: string | null;
  accountLabel: string;
  loanType: LoanType;
  principalAmount: number;
  amountPaid: number;
  remainingBalance: number;
  promoApr: number;
  regularApr: number;
  promoEndDate: string | null; // YYYY-MM-DD
  status: 'active' | 'paid_off';
  notes: string;
}

export interface CreditCardDueDate {
  id: string;
  householdId: string;
  accountId: string | null;
  accountLabel: string;
  statementDate: string | null;
  dueDate: string; // YYYY-MM-DD
  minimumPayment: number;
  statementBalance: number;
}

export interface MerchantRule {
  id: string;
  householdId: string;
  merchantPattern: string;
  category: CategoryType;
  txType: TxType;
}

export interface FixedCost {
  id: string;
  householdId: string;
  name: string;
  category: CategoryType;
  monthlyAmount: number;
}
