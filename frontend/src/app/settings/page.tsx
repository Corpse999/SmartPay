"use client";

import { useState } from "react";
import { InfoIcon, MoonIcon, RefreshIcon, ServerIcon, SunIcon, SystemIcon } from "@/components/icons";
import { btn, IconTile, InlineConfirm, PageHeader, Section, SegmentedControl, Surface } from "@/components/ui";
import { api } from "@/lib/api";
import { useApi, useThemePref } from "@/lib/hooks";
import { setThemePref, type ThemePref } from "@/lib/theme";
import { withPageTransition } from "@/components/PageTransition";

function SettingsPage() {
  const theme = useThemePref();
  const health = useApi("health", (s) => api.health(s));
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<unknown>(null);
  const [resetDone, setResetDone] = useState(false);

  async function onReset() {
    setResetting(true);
    setResetError(null);
    try {
      await api.resetDemo();
      setConfirmReset(false);
      setResetDone(true);
    } catch (err) {
      setResetError(err);
    } finally {
      setResetting(false);
    }
  }

  const online = !!health.data && !health.error;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Настройки" />

      <Section title="Оформление" className="mt-0">
        <SegmentedControl<ThemePref>
          label="Тема оформления"
          value={theme}
          onChange={setThemePref}
          options={[
            { value: "system", label: "Системная", icon: <SystemIcon size={17} /> },
            { value: "light", label: "Светлая", icon: <SunIcon size={17} /> },
            { value: "dark", label: "Тёмная", icon: <MoonIcon size={17} /> },
          ]}
        />
        <p className="mt-2 px-1 text-[13px] text-muted">«Системная» следует настройкам устройства.</p>
      </Section>

      <Section title="Демо-данные">
        <Surface className="p-4">
          <div className="flex gap-3.5">
            <IconTile tone="warning">
              <RefreshIcon size={21} />
            </IconTile>
            <p className="text-[14px] leading-snug text-muted">
              Вернёт приложение к исходному состоянию: 4 демо-карты и несколько платежей. Ваши карты и история будут
              удалены.
            </p>
          </div>
          <div className="mt-4" aria-live="polite">
            {confirmReset ? (
              <InlineConfirm
                title="Сбросить демо-данные?"
                text="Это действие нельзя отменить."
                confirmLabel="Сбросить"
                onConfirm={onReset}
                onCancel={() => {
                  setConfirmReset(false);
                  setResetError(null);
                }}
                busy={resetting}
                error={resetError}
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(true);
                    setResetDone(false);
                  }}
                  className={`${btn.secondary} w-full text-danger`}
                >
                  <RefreshIcon size={20} />
                  Сбросить демо-данные
                </button>
                {resetDone ? (
                  <p role="status" className="mt-3 text-center text-sm font-medium text-success">
                    Готово — демо-данные восстановлены.
                  </p>
                ) : null}
              </>
            )}
          </div>
        </Surface>
      </Section>

      <Section title="О приложении">
        <Surface className="overflow-hidden text-sm">
          <div className="flex gap-3.5 p-4">
            <IconTile>
              <InfoIcon size={21} />
            </IconTile>
            <div className="min-w-0">
              <p className="text-[16px] font-semibold">SmartPay · демо-версия</p>
              <p className="mt-1 leading-snug text-muted">
                Приложение подсказывает, какой картой выгоднее оплатить покупку, по заданным вами условиям кэшбэка.
                Это демонстрация: подключения к банкам нет, реальные платежи не проводятся, все данные условные.
              </p>
            </div>
          </div>
          <div className="flex min-h-[60px] items-center gap-3.5 border-t border-line py-2 pr-2 pl-4">
            <IconTile tone="neutral" size="sm">
              <ServerIcon size={18} />
            </IconTile>
            <span className="flex-1 text-[15px] font-medium">Сервер</span>
            <span className="inline-flex items-center gap-2 font-medium">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  health.loading && !health.data ? "bg-muted" : online ? "bg-success" : "bg-danger"
                }`}
                aria-hidden="true"
              />
              {health.loading && !health.data ? "Проверяем…" : online ? "Доступен" : "Недоступен"}
              {!health.loading ? (
                <button type="button" onClick={health.reload} className={`${btn.ghost} min-h-11 px-2`}>
                  Проверить
                </button>
              ) : null}
            </span>
          </div>
        </Surface>
      </Section>
    </div>
  );
}

export default withPageTransition(SettingsPage);
