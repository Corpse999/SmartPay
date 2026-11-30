import type {
  BlePayInput,
  Card,
  CardInput,
  Category,
  Merchant,
  NearbyInvoice,
  PaymentInput,
  PaymentResult,
  Recommendation,
  RecommendInput,
  Stats,
  Transaction,
} from "./types";

/** One entry of a FastAPI 422 validation error list. */
export interface ValidationIssue {
  loc: (string | number)[];
  msg: string;
  type?: string;
}

/** Error thrown by every API call. `status` is 0 for network failures/aborts. */
export class ApiError extends Error {
  readonly status: number;
  readonly issues: ValidationIssue[];

  constructor(status: number, message: string, issues: ValidationIssue[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.issues = issues;
  }
}

const FIELD_LABELS: Record<string, string> = {
  name: "Название",
  bank: "Банк",
  last4: "Последние 4 цифры",
  payment_system: "Платёжная система",
  color: "Цвет",
  reward_type: "Тип вознаграждения",
  point_value: "Стоимость балла",
  base_rate: "Базовая ставка",
  category_rates: "Ставки по категориям",
  monthly_cap: "Лимит в месяц",
  is_active: "Активность",
  amount: "Сумма",
  category: "Категория",
  merchant: "Магазин",
  card_id: "Карта",
  invoice_id: "Счёт",
};

function isIssue(value: unknown): value is ValidationIssue {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as ValidationIssue).loc) &&
    typeof (value as ValidationIssue).msg === "string"
  );
}

function describeIssue(issue: ValidationIssue): string {
  // loc looks like ["body", "category_rates", 0, "rate"]
  const path = issue.loc.filter((p) => p !== "body");
  const field = path.find((p): p is string => typeof p === "string" && p in FIELD_LABELS);
  const msg = translateIssue(issue);
  return field ? `${FIELD_LABELS[field]}: ${msg}` : msg;
}

/** Russian text for common pydantic error types; falls back to the server message. */
function translateIssue(issue: ValidationIssue): string {
  const ctx = (issue as ValidationIssue & { ctx?: Record<string, unknown> }).ctx ?? {};
  switch (issue.type) {
    case "missing":
      return "обязательное поле";
    case "string_too_short":
      return ctx.min_length === 1 ? "не может быть пустым" : `минимум ${ctx.min_length} симв.`;
    case "string_too_long":
      return `максимум ${ctx.max_length} симв.`;
    case "string_pattern_mismatch":
      return "неверный формат";
    case "greater_than":
      return `должно быть больше ${ctx.gt}`;
    case "greater_than_equal":
      return `должно быть не меньше ${ctx.ge}`;
    case "less_than_equal":
      return `должно быть не больше ${ctx.le}`;
    case "float_parsing":
    case "float_type":
    case "int_parsing":
    case "int_type":
      return "должно быть числом";
    case "literal_error":
    case "enum":
      return "недопустимое значение";
    case "value_error":
      return issue.msg.replace(/^Value error,\s*/, "");
    default:
      return issue.msg;
  }
}

function fallbackMessage(status: number): string {
  if (status === 404) return "Не найдено";
  if (status === 409) return "Конфликт данных";
  if (status === 422) return "Проверьте введённые данные";
  if (status >= 500) return "Сервер недоступен. Убедитесь, что бэкенд запущен, и попробуйте ещё раз.";
  return `Ошибка запроса (${status})`;
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    const text = await res.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null; // HTML error page from the proxy, empty body, etc.
  }

  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string" && detail.trim()) {
    return new ApiError(res.status, detail);
  }
  if (Array.isArray(detail)) {
    const issues = detail.filter(isIssue);
    if (issues.length > 0) {
      return new ApiError(res.status, issues.map(describeIssue).join("\n"), issues);
    }
  }
  return new ApiError(res.status, fallbackMessage(res.status));
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

async function request<T>(path: string, { method = "GET", body, signal, headers }: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "Нет соединения с сервером. Проверьте подключение и попробуйте ещё раз.");
  }

  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;

  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(res.status, "Сервер вернул некорректный ответ");
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

/** Human-readable message for any thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "Что-то пошло не так";
}

export const api = {
  health: (signal?: AbortSignal) => request<{ status: string }>("/health", { signal }),
  categories: (signal?: AbortSignal) => request<Category[]>("/categories", { signal }),
  merchants: (signal?: AbortSignal) => request<Merchant[]>("/merchants", { signal }),

  cards: (signal?: AbortSignal) => request<Card[]>("/cards", { signal }),
  card: (id: number, signal?: AbortSignal) => request<Card>(`/cards/${id}`, { signal }),
  createCard: (input: CardInput) => request<Card>("/cards", { method: "POST", body: input }),
  updateCard: (id: number, input: CardInput) => request<Card>(`/cards/${id}`, { method: "PUT", body: input }),
  deleteCard: (id: number) => request<void>(`/cards/${id}`, { method: "DELETE" }),

  recommend: (input: RecommendInput, signal?: AbortSignal) =>
    request<Recommendation>("/recommend", { method: "POST", body: input, signal }),
  pay: (input: PaymentInput) => request<PaymentResult>("/payments", { method: "POST", body: input }),

  /** Bluetooth payment (simulated): bills waiting on terminals nearby, with a card ranking each. */
  nearby: (signal?: AbortSignal) => request<NearbyInvoice[]>("/ble/nearby", { signal }),
  /** Pays a nearby bill; the amount is taken from the bill on the server. */
  payBle: (input: BlePayInput) => request<PaymentResult>("/ble/pay", { method: "POST", body: input }),

  transactions: (limit = 50, signal?: AbortSignal) =>
    request<Transaction[]>(`/transactions?limit=${encodeURIComponent(limit)}`, { signal }),
  stats: (signal?: AbortSignal) => request<Stats>("/stats", { signal }),
  resetDemo: () => request<{ status: string }>("/demo/reset", { method: "POST", headers: { "X-Confirm-Reset": "yes" } }),
};
