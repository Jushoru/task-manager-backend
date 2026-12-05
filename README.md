## 1. Результат работы

Node.js + Express, список дел с добавлением, изменением названия, отметкой выполнения и
удалением. Интерфейс — обычные HTML/JS (без фронтенд-фреймворка), лежит в соседнем репозитории
[task-manager-frontend](../task-manager-frontend) и по умолчанию раздаётся тем же Express-процессом
(`STATIC_DIR`), так что CORS не нужен. СУБД — **PostgreSQL**. Версии, установленные
локально и проверенные: Node.js **v22.16.0**, PostgreSQL **19.0**, Express **5.3.0**, `pg`
**8.23.1** (точные версии зафиксированы в `package-lock.json`).

## 2. Данные и персонализация

Таблица `tasks` (миграция — [migrations/001_init.sql](migrations/001_init.sql)):

| Поле API | Колонка | Тип PostgreSQL | Примечание |
|---|---|---|---|
| `id` | `id` | `UUID` (PK) | генерируется сервером (`crypto.randomUUID()`), не принимается из запроса |
| `ownerLogin` | `owner_login` | `TEXT` | берётся из конфигурации (`MOODLE_LOGIN`), не из тела запроса |
| `title` | `title` | `TEXT` | после `trim()` 1–200 символов |
| `done` | `done` | `BOOLEAN` | по умолчанию `false` |
| `runId` | `run_id` | `TEXT` | 1–64 символа `A-Z a-z 0-9 _ -` |
| `createdAt` | `created_at` | `TIMESTAMPTZ` | в ответе API — строка UTC ISO 8601 (отдаётся `Date` → JSON сериализует как `...Z`) |

Дополнительный внутренний столбец/таблица: `schema_migrations` (служебная, список применённых
миграций — не относится к данным приложения). ФИО и логин автора заданы в `.env`
(`MOODLE_LOGIN`, `MOODLE_FULL_NAME`) и отдаются через `GET /api/author/`; вручную через сам API
создано дело «Итоговая работа 24.10.2026: `<логин>`» с `runId="manual"`.

## 3. HTTP-интерфейс

| Запрос | Обработка |
|---|---|
| `GET /login/` | 200, `Content-Type: text/plain`, логин Moodle. Без токена |
| `GET /api/author/` | 200, `{"login","fullName"}` |
| `POST /api/tasks/` | JSON `{title, runId}` → 201 и созданное дело |
| `GET /api/tasks/?runId=…` | 200, массив дел с этим `runId`; пусто — `[]` |
| `GET /api/tasks/:id/` | 200 и дело; нет такого — 404 |
| `PATCH /api/tasks/:id/` | JSON `title`/`done` → 200 и обновлённое дело; нет такого — 404 |
| `DELETE /api/tasks/:id/` | 204 без тела; нет такого — 404 |

Все `/api/` — `Authorization: Bearer <API_TOKEN>`, иначе 401. Невалидный JSON, лишние поля,
неверные типы, неверный UUID или отсутствующий/невалидный `runId` — 400; ошибки БД — 503; тело
ошибки — `{"error": "..."}`. Автоматически проверено скриптом
[scripts/smoke_test.js](scripts/smoke_test.js) (`npm run smoke-test`) — 20/20 проверок проходят
локально.

### Команды

```bash
npm install
npm run migrate      # применяет migrations/*.sql к базе из DATABASE_URL
npm run dev           # локальный запуск с автоперезапуском (node --watch)
npm start              # обычный запуск
npm run smoke-test  # прогоняет HTTP-контракт (нужен запущенный сервер)
```

Переменные окружения — см. [.env.example](.env.example).

## 4. Краткий анализ размещения БД

Рассмотрены три варианта: два отечественных (Helios, Rucenter) и два бесплатных для студента
(Helios, Aiven). Таблица сравнения, способ проверки и подробные выводы — в
[docs/hosting](docs/hosting/README.md).

- **Helios** (вуз, бесплатно): PostgreSQL 18.3 доступен только из SSH-сессии на самом сервере,
  создавать роли нельзя, Node.js нет — отклонён ([выводы](docs/hosting/README.md#helios)).
- **Aiven** (бесплатный Free‑1‑1gb): сервис рабочий, но единственная бесплатная БД аккаунта уже
  занята под ВКР — отклонён ([выводы](docs/hosting/README.md#aiven)).
- **Rucenter, nic.ru** (уже оплаченный VDS): полный root-доступ, ~1.4 GB свободной RAM, PostgreSQL
  19.0 и Express на одном сервере — **выбран** ([выводы](docs/hosting/README.md#rucenter-nicru)).
