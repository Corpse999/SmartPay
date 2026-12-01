# Демо-НСПК — `nspk/`

Заглушка оператора платёжной системы для демо SmartPay. Контракт: `../docs/BLE_PAY.md`
(раздел 1). Порт **8001**.

- реестр из 15 демо-магазинов (вымышленные юрданные и московские адреса, реальные коды MCC, 8-значные id терминалов);
- счета терминалов: кассир выставляет счёт (сумма, необязательное назначение), он живёт **5 минут**;
  у терминала один активный счёт — новый счёт отменяет остальные ожидающие счета магазина;
- «BLE-поиск» для банка: `GET /api/nearby` возвращает ожидающие счета (сначала новые, не больше 10). **Bluetooth
  имитируется** — браузер не может быть BLE-периферией, поэтому «обнаружение» — это этот эндпоинт;
- приём платежей от банка (`POST /api/payments`); `(payer_bank, payer_ref)` — ключ идемпотентности:
  повторный запрос возвращает исходную операцию, а не проводит оплату дважды;
- страница «Касса» на `GET /` — экран POS-терминала: выставить счёт, увидеть оплату, отменить счёт.

| Метод | Путь | Авторизация |
|---|---|---|
| GET | `/`, `/api/health`, `/api/merchants` | — |
| POST | `/api/invoices` | — |
| GET | `/api/invoices/{invoice_id}` | — |
| POST | `/api/invoices/{invoice_id}/cancel` | — |
| GET | `/api/nearby` | `X-Bank-Token` |
| POST | `/api/payments` | `X-Bank-Token` |

## Запуск

```bash
cd nspk
# используйте venv бэкенда (или создайте новый) и установите зависимости:
../backend/.venv/Scripts/python -m pip install -r requirements.txt     # Windows
# ../backend/.venv/bin/python -m pip install -r requirements.txt       # macOS/Linux
../backend/.venv/Scripts/python -m uvicorn nspk_app.main:app --reload --host 127.0.0.1 --port 8001
```

Слушайте на `127.0.0.1` (по умолчанию в uvicorn): выставление/отмена счетов и страница кассы не требуют аутентификации.

Откройте http://localhost:8001/ (касса), документация API: http://localhost:8001/docs.
Чтобы оплачивать счета из приложения, запустите бэкенд банка на порту 8000 (`../backend/README.md`).

Переменные окружения:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `NSPK_DB_PATH` | `nspk/data/nspk.db` | файл SQLite (относительные пути считаются от `nspk/`) |
| `NSPK_BANK_TOKEN` | `demo-bank-token` | общий секрет, который банк передаёт в `X-Bank-Token`; по умолчанию публичное демо-значение — смените его (в обоих сервисах), если порт открыт |

Хранилище: таблицы `invoices`, `invoice_payments`, `invoice_payment_keys`. Старые QR-таблицы (`qr_codes`,
`payments`, `payment_keys`) в существующей базе остаются как есть — не читаются, не изменяются и не удаляются.

## Тесты

```bash
cd nspk
../backend/.venv/Scripts/python -m pytest
```

## Структура

- `nspk_app/main.py` — приложение FastAPI и эндпоинты (пакет называется `nspk_app`, а не `app`, чтобы его
  можно было импортировать рядом с пакетом банка `app` в сквозном тесте)
- `nspk_app/db.py` — схема SQLite, счета, атомарная оплата (`BEGIN IMMEDIATE` + условный `UPDATE`)
- `nspk_app/ids.py` — id (`secrets`) и перевод в копейки
- `nspk_app/schemas.py` — модели запросов/ответов и валидация
- `nspk_app/merchants.py` — демо-магазины
- `nspk_app/static/cashier.html` — страница кассы (один самодостаточный файл)
