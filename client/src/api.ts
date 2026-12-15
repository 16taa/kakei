import type {
  BootstrapResponse,
  Category,
  CsvPreviewItem,
  CsvPreviewResponse,
  GeminiSettings,
  PaymentMethodId,
  ReceiptScanResult,
  RecurringTemplate,
  SessionConfig,
  SessionInfo,
  Transaction,
  TxType,
  UserInfo
} from './types';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

const SKIP_UNAUTHORIZED_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/setup',
  '/api/auth/status',
  '/api/auth/logout'
]);

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    },
    ...init
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 && !SKIP_UNAUTHORIZED_PATHS.has(url)) {
      unauthorizedHandler?.();
    }
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `エラーが発生しました (${res.status})`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export const api = {
  authStatus() {
    return request<{
      initialized: boolean;
      authenticated: boolean;
      user?: UserInfo;
      sessionConfig?: SessionConfig;
    }>('/api/auth/status');
  },
  register(payload: { email: string; accountName: string; password: string }) {
    return request<{ user: UserInfo }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  login(payload: { email: string; password: string }) {
    return request<{ user: UserInfo }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  keepalive() {
    return request<{ ok: boolean; lastSeenAt: string; sessionConfig: SessionConfig }>('/api/auth/keepalive', {
      method: 'POST'
    });
  },
  logout() {
    return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },
  listSessions() {
    return request<{ sessions: SessionInfo[] }>('/api/auth/sessions');
  },
  revokeSession(id: string) {
    return request<{ ok: boolean; revokedCurrent: boolean }>(`/api/auth/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },
  changePassword(payload: { currentPassword: string; newPassword: string }) {
    return request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  bootstrap() {
    return request<BootstrapResponse>('/api/bootstrap');
  },
  createTransaction(payload: {
    date: string;
    type: TxType;
    categoryId: string;
    amount: number;
    paymentMethod: PaymentMethodId;
    memo: string;
    source?: 'manual' | 'receipt' | 'csv_import' | 'rakuten_csv' | 'recurring';
  }) {
    return request<{ transaction: Transaction }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  updateTransaction(
    id: string,
    payload: {
      date: string;
      type: TxType;
      categoryId: string;
      amount: number;
      paymentMethod: PaymentMethodId;
      memo: string;
    }
  ) {
    return request<{ transaction: Transaction }>(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },
  deleteTransaction(id: string) {
    return request<{ ok: boolean }>(`/api/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  updateBudget(categoryId: string, monthlyBudget: number) {
    return request<{ ok: boolean; monthlyBudget: number }>(`/api/categories/${encodeURIComponent(categoryId)}/budget`, {
      method: 'PUT',
      body: JSON.stringify({ monthlyBudget })
    });
  },
  createCategory(payload: { type: TxType; name: string; colorToken?: string; icon?: string; monthlyBudget?: number }) {
    return request<{ category: Category }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  createRecurring(payload: {
    type: TxType;
    categoryId: string;
    amount: number;
    paymentMethod: PaymentMethodId;
    memo: string;
    dayOfMonth: number;
  }) {
    return request<{ recurringTemplate: RecurringTemplate }>('/api/recurring', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  updateRecurring(
    id: string,
    payload: {
      type: TxType;
      categoryId: string;
      amount: number;
      paymentMethod: PaymentMethodId;
      memo: string;
      dayOfMonth: number;
    }
  ) {
    return request<{ recurringTemplate: RecurringTemplate }>(`/api/recurring/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },
  deleteRecurring(id: string) {
    return request<{ ok: boolean }>(`/api/recurring/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  bookRecurring(id: string, month: string) {
    return request<{ transaction: Transaction }>(`/api/recurring/${encodeURIComponent(id)}/book`, {
      method: 'POST',
      body: JSON.stringify({ month })
    });
  },
  updateGeminiSettings(payload: { apiKey?: string | null; model?: string }) {
    return request<{ settings: GeminiSettings }>('/api/settings/gemini', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },
  previewCsv(payload: { filename: string; contentBase64: string }) {
    return request<CsvPreviewResponse>('/api/import/csv/preview', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  commitCsv(items: CsvPreviewItem[]) {
    return request<{ insertedCount: number; skippedCount: number; transactions: Transaction[] }>(
      '/api/import/csv/commit',
      {
        method: 'POST',
        body: JSON.stringify({ items })
      }
    );
  },
  scanReceipt(payload: { mimeType: string; imageBase64: string }) {
    return request<{ receipt: ReceiptScanResult; model: string }>('/api/receipts/scan', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }
};
