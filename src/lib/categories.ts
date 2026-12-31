import type { CategoryType } from '../types';

export const ASSIGNABLE_CATEGORIES: Exclude<CategoryType, 'Uncategorized'>[] = [
  'Groceries',
  'Dining',
  'Auto & Transit',
  'Utilities',
  'Housing',
  'Kids & School',
  'Healthcare',
  'Shopping & Tech',
  'Income',
  'Internal Transfer',
  'Savings Contribution',
];
