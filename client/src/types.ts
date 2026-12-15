export type TxType = 'expense' | 'income';
export type PaymentMethodId = 'card' | 'paypay' | 'ic' | 'bank' | 'cash';
export type ThemePreference = 'system' | 'light' | 'dark';
export type AppTab = 'home' | 'history' | 'analytics' | 'settings';

export interface UserInfo {
  id: number;
  email: string;
  displayName: string;
}

export interface Category {
  id: string;
  userId: number;
  type: TxType;
  name: string;
  colorToken: string;
  icon: string;
  sortOrder: number;
  monthlyBudget: number;
}

export interface Transaction {
  id: string;
  userId: number;
  date: string;
  type: TxType;
  categoryId: string;
  amount: number;
  paymentMethod: PaymentMethodId;
  memo: string;
  source: 'manual' | 'receipt' | 'csv_import' | 'rakuten_csv' | 'recurring' | string;
  recurringId: string | null;
  importHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringTemplate {
  id: string;
  userId: number;
  type: TxType;
  categoryId: string;
  amount: number;
  paymentMethod: PaymentMethodId;
  memo: string;
  dayOfMonth: number;
  active: number;
}

export interface GeminiSettings {
  geminiConfigured: boolean;
  geminiSource: 'db' | 'env' | 'none';
  geminiModel: string;
}

export interface SessionConfig {
  idleTimeoutMs: number;
  idleWarningMs: number;
}

export interface BootstrapResponse {
  user: UserInfo;
  categories: Category[];
  transactions: Transaction[];
  recurringTemplates: RecurringTemplate[];
  settings: GeminiSettings;
  syncedAt: string;
  sessionConfig?: SessionConfig;
}

export interface SessionInfo {
  id: string;
  deviceLabel: string;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface ReceiptScanResult {
  date: string;
  storeName: string;
  totalAmount: number;
  categoryId: string;
  paymentMethod: PaymentMethodId;
  items: Array<{ name: string; price: number }>;
  notes: string;
}

export interface CsvPreviewItem {
  rowIndex: number;
  date: string;
  originalDate: string;
  type: TxType;
  categoryId: string;
  amount: number;
  paymentMethod: PaymentMethodId;
  memo: string;
  rawMerchant: string;
  importHash: string;
  isDuplicate: boolean;
}

export interface CsvPreviewResponse {
  encoding: 'utf-8' | 'shift_jis';
  totalRows: number;
  duplicateCount: number;
  items: CsvPreviewItem[];
}
