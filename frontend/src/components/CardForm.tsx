"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { BankCardVisual, CARD_COLORS, CARD_COLOR_LABELS, cardColorClass, PAYMENT_SYSTEM_LABELS, PaymentMark } from "./BankCard";
import { PAYMENT_SYSTEM_FONT_CLASS } from "@/lib/brandFonts";
import { CategoryGlyph } from "./CategoryIcon";
import { CheckIcon, ChevronDownIcon, PlusIcon, TrashIcon } from "./icons";
import { btn, FormError, InlineConfirm, SegmentedControl, Surface, Switch } from "./ui";
import { api } from "@/lib/api";
import { CATEGORIES, getCategory } from "@/lib/categories";
import { parseDecimal, sanitizeAmountInput } from "@/lib/format";
import type { Card, CardInput, PaymentSystem, RewardType } from "@/lib/types";

interface RateRow {
  key: number;
  category: string;
  rate: string;
}

interface FormState {
  name: string;
  bank: string;
  last4: string;
  payment_system: PaymentSystem;
  color: string;
  reward_type: RewardType;
  point_value: string;
  base_rate: string;
  rates: RateRow[];
  monthly_cap: string;
  is_active: boolean;
}

type Errors = Partial<Record<string, string>>;

const toText = (n: number) => String(n).replace(".", ",");

function initialState(card?: Card): FormState {
  if (!card) {
    return {
      name: "",
      bank: "",
      last4: "",
      payment_system: "mir",
      color: "violet",
      reward_type: "cashback",
      point_value: "1",
      base_rate: "1",
      rates: [],
      monthly_cap: "",
      is_active: true,
    };
  }
  return {
    name: card.name,
    bank: card.bank,
    last4: card.last4,
    payment_system: card.payment_system,
    color: card.color,
    reward_type: card.reward_type,
    point_value: toText(card.point_value),
    base_rate: toText(card.base_rate),
    rates: card.category_rates.map((r, i) => ({ key: i + 1, category: r.category, rate: toText(r.rate) })),
    monthly_cap: card.monthly_cap === null ? "" : toText(card.monthly_cap),
    is_active: card.is_active,
  };
}

/** Client-side validation mirroring docs/API.md. Returns errors and the payload if valid. */
function validate(f: FormState): { errors: Errors; input: CardInput | null } {
  const errors: Errors = {};
  const name = f.name.trim();
  const bank = f.bank.trim();
  if (!name) errors.name = "Укажите название карты";
  else if (name.length > 40) errors.name = "Не длиннее 40 символов";
  if (!bank) errors.bank = "Укажите банк";
  else if (bank.length > 40) errors.bank = "Не длиннее 40 символов";
  if (!/^\d{4}$/.test(f.last4)) errors.last4 = "Ровно 4 цифры";

  let pointValue = 1;
  if (f.reward_type !== "cashback") {
    pointValue = parseDecimal(f.point_value);
    if (!(pointValue > 0 && pointValue <= 100)) errors.point_value = "Число больше 0 и не больше 100";
  }

  const baseRate = parseDecimal(f.base_rate);
  if (!(baseRate >= 0 && baseRate <= 100)) errors.base_rate = "От 0 до 100";

  const seen = new Set<string>();
  const categoryRates = f.rates.map((r) => {
    const rate = parseDecimal(r.rate);
    if (!(rate > 0 && rate <= 100)) errors[`rate-${r.key}`] = "Больше 0 и не больше 100";
    if (!CATEGORIES.some((c) => c.id === r.category)) errors[`cat-${r.key}`] = "Выберите категорию";
    else if (seen.has(r.category)) errors[`cat-${r.key}`] = "Категория уже используется";
    seen.add(r.category);
    return { category: r.category, rate };
  });

  let cap: number | null = null;
  if (f.monthly_cap.trim()) {
    cap = parseDecimal(f.monthly_cap);
    if (!(cap > 0)) errors.monthly_cap = "Больше 0 или оставьте пустым";
  }

  if (Object.keys(errors).length > 0) return { errors, input: null };
  return {
    errors,
    input: {
      name,
      bank,
      last4: f.last4,
      payment_system: f.payment_system,
      color: f.color,
      reward_type: f.reward_type,
      point_value: pointValue,
      base_rate: baseRate,
      category_rates: categoryRates,
      monthly_cap: cap,
      is_active: f.is_active,
    },
  };
}

function Field({
  label,
  error,
  hint,
  children,
  id,
}: {
  label: string;
  error?: string;
  hint?: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block px-1 text-[13px] font-semibold text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-err`} className="mt-1.5 px-1 text-[13px] font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 px-1 text-[13px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const inputCls = (invalid?: boolean) =>
  `h-[52px] w-full rounded-[14px] bg-surface-2 px-4 text-[16px] font-medium outline-none ring-1 transition-[box-shadow,background-color] placeholder:font-normal placeholder:text-muted/70 focus:bg-surface focus:ring-2 focus:ring-primary ${
    invalid ? "ring-danger" : "ring-line"
  }`;

/** Small uppercase heading of a form group. */
function GroupTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 px-1 text-[13px] font-semibold tracking-[0.04em] text-muted uppercase">{children}</h2>;
}

export function CardForm({ card }: { card?: Card }) {
  const router = useRouter();
  const uid = useId();
  const [f, setF] = useState<FormState>(() => initialState(card));
  const [nextKey, setNextKey] = useState(() => (card?.category_rates.length ?? 0) + 1);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<unknown>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

  // With cacheComponents the route is kept alive (React Activity) after router.push, so this
  // state would survive and the next visit to /cards/new would show a stuck "Сохраняем…" form.
  // Effect cleanup runs when the route is hidden: reset the per-visit state then.
  const isEdit = card !== undefined;
  useEffect(() => {
    return () => {
      if (!isEdit) {
        setF(initialState());
        setNextKey(1);
      }
      setSubmitted(false);
      setSaving(false);
      setServerError(null);
      setConfirmDelete(false);
      setDeleting(false);
      setDeleteError(null);
    };
  }, [isEdit]);

  const { errors } = validate(f);
  const shown: Errors = submitted ? errors : {};
  const id = (name: string) => `${uid}-${name}`;
  const describedBy = (name: string) => (shown[name] ? `${id(name)}-err` : undefined);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setF((prev) => ({ ...prev, [key]: value }));
  }

  const usedCategories = new Set(f.rates.map((r) => r.category));
  const canAddRate = usedCategories.size < CATEGORIES.length;

  function addRate() {
    const free = CATEGORIES.find((c) => !usedCategories.has(c.id));
    if (!free) return;
    setF((prev) => ({ ...prev, rates: [...prev.rates, { key: nextKey, category: free.id, rate: "5" }] }));
    setNextKey((k) => k + 1);
  }

  function updateRate(key: number, patch: Partial<RateRow>) {
    setF((prev) => ({ ...prev, rates: prev.rates.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
  }

  function removeRate(key: number) {
    setF((prev) => ({ ...prev, rates: prev.rates.filter((r) => r.key !== key) }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    const { input, errors: errs } = validate(f);
    if (!input) {
      const first = Object.keys(errs)[0];
      const el = first ? document.getElementById(id(first)) : null;
      el?.focus();
      return;
    }
    setSaving(true);
    try {
      if (card) await api.updateCard(card.id, input);
      else await api.createCard(input);
      router.push("/cards");
    } catch (err) {
      setServerError(err);
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!card) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteCard(card.id);
      router.push("/cards");
    } catch (err) {
      setDeleteError(err);
      setDeleting(false);
    }
  }

  const unitLabel = f.reward_type === "points" ? "балла" : "мили";

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {/* Live preview */}
      <div aria-label="Предпросмотр карты" role="img" className="pt-1 pb-2">
        <div className="mx-auto max-w-[360px]">
          <BankCardVisual
            name={f.name}
            bank={f.bank}
            last4={f.last4}
            payment_system={f.payment_system}
            color={f.color}
            reward_type={f.reward_type}
            is_active={f.is_active}
          />
        </div>
      </div>

      <section aria-label="Карта">
        <GroupTitle>Карта</GroupTitle>
        <Surface className="space-y-5 p-4">
          <Field label="Банк" id={id("bank")} error={shown.bank}>
            <input
              id={id("bank")}
              value={f.bank}
              onChange={(e) => set("bank", e.target.value)}
              maxLength={40}
              placeholder="Например, Т-Банк"
              autoComplete="off"
              aria-invalid={!!shown.bank}
              aria-describedby={describedBy("bank")}
              className={inputCls(!!shown.bank)}
            />
          </Field>
          <Field label="Название карты" id={id("name")} error={shown.name}>
            <input
              id={id("name")}
              value={f.name}
              onChange={(e) => set("name", e.target.value)}
              maxLength={40}
              placeholder="Например, Black"
              autoComplete="off"
              aria-invalid={!!shown.name}
              aria-describedby={describedBy("name")}
              className={inputCls(!!shown.name)}
            />
          </Field>
          <Field label="Последние 4 цифры" id={id("last4")} error={shown.last4}>
            <input
              id={id("last4")}
              value={f.last4}
              onChange={(e) => set("last4", e.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              placeholder="1234"
              aria-invalid={!!shown.last4}
              aria-describedby={describedBy("last4")}
              className={`${inputCls(!!shown.last4)} num tracking-[0.3em]`}
            />
          </Field>

          <div>
            <p className="mb-1.5 px-1 text-[13px] font-semibold text-muted">Платёжная система</p>
            <SegmentedControl<PaymentSystem>
              label="Платёжная система"
              value={f.payment_system}
              onChange={(v) => set("payment_system", v)}
              stacked
              options={(Object.keys(PAYMENT_SYSTEM_LABELS) as PaymentSystem[]).map((v) => ({
                value: v,
                label: PAYMENT_SYSTEM_LABELS[v],
                icon: (
                  <span aria-hidden="true" className="flex h-5 items-center">
                    <PaymentMark system={v} className={v === "mastercard" ? "h-5" : "h-3.5"} />
                  </span>
                ),
                labelClassName: PAYMENT_SYSTEM_FONT_CLASS[v],
              }))}
            />
          </div>

          <div>
            <p className="mb-2 px-1 text-[13px] font-semibold text-muted">Дизайн карты</p>
            <div role="radiogroup" aria-label="Цвет карты" className="flex flex-wrap gap-2.5 px-1">
              {CARD_COLORS.map((c) => {
                const active = f.color === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={CARD_COLOR_LABELS[c]}
                    title={CARD_COLOR_LABELS[c]}
                    onClick={() => set("color", c)}
                    className={`flex h-11 w-11 items-center justify-center rounded-full shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18),0_1px_3px_rgba(0,0,0,0.25)] ring-offset-2 ring-offset-surface transition-transform active:scale-95 ${cardColorClass(
                      c,
                    )} ${active ? "ring-2 ring-primary" : ""}`}
                  >
                    {active ? <CheckIcon size={20} strokeWidth={2.8} /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        </Surface>
      </section>

      <section aria-label="Вознаграждение">
        <GroupTitle>Вознаграждение</GroupTitle>
        <Surface className="space-y-5 p-4">
          <div>
            <p className="mb-1.5 px-1 text-[13px] font-semibold text-muted">Тип вознаграждения</p>
            <SegmentedControl<RewardType>
              label="Тип вознаграждения"
              value={f.reward_type}
              onChange={(v) => set("reward_type", v)}
              options={[
                { value: "cashback", label: "Кэшбэк" },
                { value: "points", label: "Баллы" },
                { value: "miles", label: "Мили" },
              ]}
            />
          </div>

          {f.reward_type !== "cashback" ? (
            <Field
              label={`Стоимость 1 ${unitLabel}, ₽`}
              id={id("point_value")}
              error={shown.point_value}
              hint="Сколько рублей стоит один балл/миля"
            >
              <input
                id={id("point_value")}
                value={f.point_value}
                onChange={(e) => set("point_value", sanitizeAmountInput(e.target.value))}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={!!shown.point_value}
                aria-describedby={describedBy("point_value") ?? `${id("point_value")}-hint`}
                className={`${inputCls(!!shown.point_value)} num`}
              />
            </Field>
          ) : null}

          <Field label="Базовая ставка, % на все покупки" id={id("base_rate")} error={shown.base_rate}>
            <input
              id={id("base_rate")}
              value={f.base_rate}
              onChange={(e) => set("base_rate", sanitizeAmountInput(e.target.value))}
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={!!shown.base_rate}
              aria-describedby={describedBy("base_rate")}
              className={`${inputCls(!!shown.base_rate)} num`}
            />
          </Field>

          <fieldset>
            <legend className="mb-2 px-1 text-[13px] font-semibold text-muted">Повышенные категории</legend>
            {f.rates.length === 0 ? (
              <p className="mb-2 rounded-[14px] bg-surface-2 px-4 py-3 text-sm text-muted">
                Нет повышенных категорий — действует базовая ставка.
              </p>
            ) : (
              <ul className="mb-2 space-y-2">
                {f.rates.map((r) => {
                  const catErr = shown[`cat-${r.key}`];
                  const rateErr = shown[`rate-${r.key}`];
                  return (
                    <li key={r.key}>
                      <div className="flex items-center gap-2">
                        <label className="sr-only" htmlFor={id(`cat-${r.key}`)}>
                          Категория
                        </label>
                        <div className="relative min-w-0 flex-1">
                          <CategoryGlyph
                            id={r.category}
                            size={18}
                            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-accent"
                          />
                          <select
                            id={id(`cat-${r.key}`)}
                            value={r.category}
                            onChange={(e) => updateRate(r.key, { category: e.target.value })}
                            aria-invalid={!!catErr}
                            className={`${inputCls(!!catErr)} appearance-none truncate pr-9 pl-10`}
                          >
                            {CATEGORIES.filter((c) => c.id === r.category || !usedCategories.has(c.id)).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <ChevronDownIcon
                            size={18}
                            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
                          />
                        </div>
                        <label className="sr-only" htmlFor={id(`rate-${r.key}`)}>
                          Ставка для категории {getCategory(r.category).name}, %
                        </label>
                        <div className="relative w-[88px] shrink-0">
                          <input
                            id={id(`rate-${r.key}`)}
                            value={r.rate}
                            onChange={(e) => updateRate(r.key, { rate: sanitizeAmountInput(e.target.value) })}
                            inputMode="decimal"
                            autoComplete="off"
                            aria-invalid={!!rateErr}
                            className={`${inputCls(!!rateErr)} num pr-8`}
                          />
                          <span
                            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
                            aria-hidden="true"
                          >
                            %
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeRate(r.key)}
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger"
                          aria-label={`Удалить категорию ${getCategory(r.category).name}`}
                        >
                          <TrashIcon size={20} />
                        </button>
                      </div>
                      {catErr || rateErr ? (
                        <p className="mt-1 text-[13px] font-medium text-danger" role="alert">
                          {catErr ?? rateErr}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            <button type="button" onClick={addRate} disabled={!canAddRate} className={`${btn.ghost} -ml-3 disabled:opacity-50`}>
              <PlusIcon size={18} />
              Добавить категорию
            </button>
          </fieldset>

          <Field
            label="Лимит вознаграждения в месяц, ₽"
            id={id("monthly_cap")}
            error={shown.monthly_cap}
            hint="Оставьте пустым, если лимита нет"
          >
            <input
              id={id("monthly_cap")}
              value={f.monthly_cap}
              onChange={(e) => set("monthly_cap", sanitizeAmountInput(e.target.value))}
              inputMode="decimal"
              autoComplete="off"
              placeholder="Без лимита"
              aria-invalid={!!shown.monthly_cap}
              aria-describedby={describedBy("monthly_cap") ?? `${id("monthly_cap")}-hint`}
              className={`${inputCls(!!shown.monthly_cap)} num`}
            />
          </Field>

          <Switch
            checked={f.is_active}
            onChange={(v) => set("is_active", v)}
            label="Активна"
            description="Неактивные карты не участвуют в подборе"
          />
        </Surface>
      </section>

      <FormError error={serverError} />
      {submitted && Object.keys(errors).length > 0 ? (
        <p className="text-sm font-medium text-danger" role="alert">
          Исправьте отмеченные поля
        </p>
      ) : null}

      <button type="submit" disabled={saving} aria-busy={saving} className={`${btn.primary} w-full`}>
        {saving ? "Сохраняем…" : card ? "Сохранить изменения" : "Добавить карту"}
      </button>

      {card ? (
        <div className="pt-2">
          {confirmDelete ? (
            <InlineConfirm
              title="Удалить карту?"
              text="Карта исчезнет из подбора. История платежей сохранится."
              confirmLabel="Удалить"
              onConfirm={onDelete}
              onCancel={() => {
                setConfirmDelete(false);
                setDeleteError(null);
              }}
              busy={deleting}
              error={deleteError}
            />
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold text-danger transition-colors hover:bg-danger-soft"
            >
              <TrashIcon size={20} />
              Удалить карту
            </button>
          )}
        </div>
      ) : null}
    </form>
  );
}
