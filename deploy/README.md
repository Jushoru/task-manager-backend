# Деплой task-manager на сервер рядом с продовым сайтом

## Схема

```
браузер / API ──443──▶ nginx ──▶ 127.0.0.1:3001 Express (пользователь taskmanager, песочница systemd)
                                         │
                                         ▼
                                 127.0.0.1:5432 PostgreSQL, БД task_manager
                                         ▲            (роль taskmanager_app: только DML на tasks)
преподаватель ──22── SSH-туннель ────────┘            (роль tm_reviewer:    только DML на tasks)
                 (пользователь tm-reviewer: без shell, проброс только на 127.0.0.1:5432)
```

- Новых портов в UFW нет: наружу по-прежнему только 22/80/443. Postgres и Express слушают только localhost.
- Express работает не от `developer`, а от отдельного `taskmanager` без shell и sudo. Он не видит `/home`,
  продовый `/var/www/project` и его `.env`, ничего не пишет на диск, не ходит в интернет (systemd
  `IPAddressDeny`) и ограничен по памяти/CPU. Взлом приложения не даёт ни доступа к серверу, ни к проду.
- Деплой простой: новая версия затирает старую, без releases/rollback.

**Продовые файлы не меняются**: `nginx.conf`, конфиг it-innovo, `security-headers.conf`,
`project-frontend.service`, существующие правила sudo, UFW, fail2ban. Добавляются только новые файлы, плюс
4 строки в `pg_hba.conf` для двух новых ролей БД. nginx везде перечитывается через `nginx -t && reload`:
если в конфиге ошибка, reload не выполнится и прод продолжит работать как был.

Файлы в этой папке:

| Файл | Куда на сервере |
|---|---|
| `nginx/task-manager.conf` | `/etc/nginx/sites-available/task-manager` + симлинк в `sites-enabled` |
| `systemd/task-manager.service` | `/etc/systemd/system/task-manager.service` |
| `postgres/roles.sql` | выполняется один раз через `psql` |
| `postgres/pg_hba-task-manager.conf` | вставить в начало `pg_hba.conf` |
| `sudoers/task-manager` | `/etc/sudoers.d/task-manager` |

Деплой кода: `.github/workflows/deploy.yaml` в этом репозитории (бэкенд → `/var/www/task-manager/backend`,
перезапуск сервиса) и в `task-manager-frontend` (статика → `/var/www/task-manager/frontend`, без перезапуска).

---

## 0. DuckDNS

На https://www.duckdns.org/domains в строке `express-task-manager` впиши в поле **current ip**
`89.111.165.27` (по умолчанию там твой домашний IP, его надо заменить) → **update ip**. IPv6 оставь пустым.

Прод это не ломает: DNS it-innovo не меняется, а nginx выбирает сайт по имени домена. Сделать это нужно
**до** шага 7, иначе Let's Encrypt не выдаст сертификат. Проверка: `nslookup express-task-manager.duckdns.org`.

## 1. Скопировать конфиги на сервер

С локальной машины, из папки `task-manager-backend` (PowerShell):

```powershell
scp -r deploy developer@89.111.165.27:~/tm-deploy
```

Дальше всё на сервере, под `developer`.

## 2. Предварительные проверки

```bash
ss -ltn | grep -q ':3001 ' && echo "3001 ЗАНЯТ" || echo "3001 свободен"
ls /etc/nginx/sites-enabled/        # продовый файл должен идти по алфавиту РАНЬШЕ, чем "task-manager"
sudo sshd -T | grep -Ei '^(allowusers|allowgroups|allowtcpforwarding|disableforwarding)'
```

- Если 3001 занят, замени порт в `systemd/task-manager.service`, `nginx/task-manager.conf` и в обоих workflow.
- `sshd -T` не должен показывать `allowusers`/`allowgroups`, иначе туда нужно добавить `tm-reviewer`.
  `allowtcpforwarding` должен быть `yes`, а `disableforwarding` равен `no`.

## 3. Node.js для сервиса

Node из nvm лежит в `/home/developer`, а туда у `taskmanager` доступа нет (так и должно быть). Поэтому
копируем тот же бинарник в `/opt`:

```bash
sudo install -D -m 755 -o root -g root /home/developer/.nvm/versions/node/v26.13.0/bin/node /opt/node/bin/node
/opt/node/bin/node -v
```

npm на сервере не нужен: `node_modules` собирается в GitHub Actions.

## 4. Пользователь и каталог

```bash
sudo useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin taskmanager
sudo install -d -m 750 -o developer -g taskmanager /var/www/task-manager
```

`developer` (деплой) пишет в каталог, а `taskmanager` (приложение) может его только читать. Остальные
пользователи, включая `www-data`, внутрь не попадут.

> Если в секрете `SERVER_USER` указан не `developer`, замени имя здесь и в `sudoers/task-manager`.

Кто есть кто: пользователи Linux и роли PostgreSQL — это разные вещи.

| Кто | Что это | Пароль | Где создаётся |
|---|---|---|---|
| `taskmanager` | Linux, от него systemd запускает приложение | нет, войти под ним нельзя | шаг 4 |
| `tm-reviewer` | Linux, SSH-туннель преподавателя | нет, только ключ | шаг 9 |
| `taskmanager_app` | роль Postgres, приложение → БД | да | шаг 5 |
| `tm_reviewer` | роль Postgres, преподаватель → БД | да | шаг 5 |

## 5. PostgreSQL

**Секреты.** Сгенерируй их сразу все три и сохрани у себя (в менеджер паролей или в текстовый файл вне
git). Hex — чтобы в `DATABASE_URL` не было спецсимволов.

```bash
echo "taskmanager_app: $(openssl rand -hex 24)"; echo "tm_reviewer:     $(openssl rand -hex 24)"; echo "API_TOKEN:       $(openssl rand -hex 32)"
```

| Секрет | Куда пойдёт |
|---|---|
| пароль `taskmanager_app` | шаг 5 (`\password`) и шаг 6 (`DATABASE_URL`) |
| пароль `tm_reviewer` | шаг 5 (`\password`) и сообщение преподавателю |
| `API_TOKEN` | шаг 6, сообщение преподавателю, вход в веб-интерфейс |

Потерять не страшно: пароль роли меняется той же командой `\password`, токен — правкой env-файла и
`sudo systemctl restart task-manager`. Переделывать ничего не придётся.

**Роли и права.** Сообщение `could not change directory to "/home/developer/...": Permission denied`
безвредно: у пользователя `postgres` просто нет доступа в твой домашний каталог.

```bash
cd ~/tm-deploy/postgres
sudo -u postgres psql -d task_manager -c '\dt'                       # таблица tasks должна быть
```

Если `\dt` пишет `Did not find any tables`, сначала создай таблицу из миграции. С локальной машины:
`scp -r migrations developer@89.111.165.27:~/tm-deploy/`, затем на сервере:
`sudo -u postgres psql -d task_manager -v ON_ERROR_STOP=1 < ~/tm-deploy/migrations/001_init.sql`.

Команды с `\password` интерактивные: вставляй их **по одной**, не блоком. Иначе следующие строки
блока попадут в поле ввода пароля.

```bash
sudo -u postgres psql -d task_manager -v ON_ERROR_STOP=1 < roles.sql
sudo -u postgres psql -c '\password taskmanager_app'                 # ввод не отображается - это нормально
sudo -u postgres psql -c '\password tm_reviewer'
```

В выводе `\dp public.tasks` у обеих ролей должно быть `arwd`, то есть SELECT/INSERT/UPDATE/DELETE. Владелец
БД и таблицы — `postgres`: роль, которая владеет таблицей, могла бы её удалить.

Проверка пароля приложения (спросит пароль `taskmanager_app`, должно вывести число):

```bash
psql "postgresql://taskmanager_app@127.0.0.1:5432/task_manager" -c 'SELECT count(*) FROM tasks;'
```

**pg_hba.conf.** Учебные роли пускаем только в `task_manager`. Блок вставляется сразу после строки
`local all postgres peer`: она стоит первой из рабочих строк, и остальные правила идут ниже.

```bash
HBA=$(sudo -u postgres psql -tAc 'SHOW hba_file'); echo "$HBA"
sudo cp "$HBA" "$HBA.bak"
sudo grep -cE '^local\s+all\s+postgres\s+peer' "$HBA"        # должно быть 1
sudo sed -i -E '/^local\s+all\s+postgres\s+peer/r /home/developer/tm-deploy/postgres/pg_hba-task-manager.conf' "$HBA"
sudo grep -vE '^\s*(#|$)' "$HBA"                               # рабочие строки по порядку
sudo -u postgres psql -tAc "SELECT line_number, error FROM pg_hba_file_rules WHERE error IS NOT NULL"   # пусто = ок
sudo systemctl reload postgresql
sudo ss -ltnp | grep 5432     # только 127.0.0.1 и ::1, не 0.0.0.0
```

В выводе `grep -vE` строки `task_manager ... scram-sha-256` и обе строки `reject` должны идти сразу после
`local all postgres peer` и выше `local all all peer`.

Если что-то пошло не так, откат одной командой:
`sudo cp "$HBA.bak" "$HBA" && sudo systemctl reload postgresql`.

Проверка:

```bash
psql "postgresql://taskmanager_app@127.0.0.1:5432/task_manager" -c 'SELECT count(*) FROM tasks;'   # число
psql "postgresql://taskmanager_app@127.0.0.1:5432/postgres" -c 'SELECT 1;'   # pg_hba.conf rejects connection
```

## 6. Секреты, sudo, systemd

Файл с секретами читает только root: systemd читает его до того, как сбросить права до `taskmanager`.

```bash
sudo install -d -m 700 -o root -g root /etc/task-manager
sudo install -m 600 -o root -g root /dev/null /etc/task-manager/task-manager.env
sudo nano /etc/task-manager/task-manager.env
```

```ini
DATABASE_URL=postgresql://taskmanager_app:ПАРОЛЬ_ИЗ_ШАГА_5@127.0.0.1:5432/task_manager
DB_POOL_MAX=5
API_TOKEN=ВЫВОД_openssl_rand_-hex_32
MOODLE_LOGIN=твой_логин
MOODLE_FULL_NAME="Фамилия Имя Отчество"
```

`PORT`, `HOST`, `STATIC_DIR` и `NODE_ENV` уже заданы в unit-файле, в этот файл их не пиши.

Разрешение для CI перезапускать сервис без пароля. Сначала проверка синтаксиса: битый файл в
`sudoers.d` ломает sudo целиком.

```bash
sudo visudo -cf ~/tm-deploy/sudoers/task-manager && \
  sudo install -m 440 -o root -g root ~/tm-deploy/sudoers/task-manager /etc/sudoers.d/task-manager
sudo -l | grep task-manager
```

Unit-файл. Только `enable`: кода ещё нет, первый запуск сделает CI.

```bash
sudo install -m 644 ~/tm-deploy/systemd/task-manager.service /etc/systemd/system/task-manager.service
sudo systemctl daemon-reload
sudo systemctl enable task-manager
```

## 7. Первый деплой (GitHub Actions)

1. В **обоих** репозиториях (`task-manager-backend` и `task-manager-frontend`) проверь секреты
   `SERVER_IP`, `SERVER_USER`, `SERVER_SSH_KEY`.
2. В обоих создай **Variable** `SERVER_FINGERPRINT` (Settings → Secrets and variables → Actions → Variables)
   с тем же значением, что в репозитории продового сайта: сервер тот же. Без него action не проверяет
   ключ хоста, и подменённый сервер (MITM) получил бы код и выполнил скрипт деплоя.
3. Закоммить и запушь в `main` сначала фронтенд, потом бэкенд. Во вкладке Actions оба job'а должны быть
   зелёными. Бэкенд в конце сам проверяет `http://127.0.0.1:3001/login/`. Если проверка не прошла, в лог
   job'а попадут последние 50 строк `journalctl`.

Проверка на сервере:

```bash
systemctl status task-manager --no-pager
ss -ltn | grep 3001                    # 127.0.0.1:3001, НЕ 0.0.0.0
curl -s http://127.0.0.1:3001/login/; echo
sudo systemd-analyze security task-manager | tail -n 1   # оценка песочницы, должно быть "OK"/низкий балл
```

## 8. HTTPS и nginx

```bash
sudo certbot certonly --nginx -d express-task-manager.duckdns.org --deploy-hook 'systemctl reload nginx'
sudo install -m 644 ~/tm-deploy/nginx/task-manager.conf /etc/nginx/sites-available/task-manager
sudo ln -s /etc/nginx/sites-available/task-manager /etc/nginx/sites-enabled/task-manager
sudo nginx -t && sudo systemctl reload nginx
```

- `certonly` только получает сертификат и не правит конфиги. Продлевать его будет уже работающий
  `certbot.timer`, а `--deploy-hook` перечитает nginx после продления.
- Никогда не делай `systemctl restart nginx` без `nginx -t`: при ошибке в конфиге restart положит и прод,
  а reload просто не применится.

Проверка:

```bash
curl -sI https://express-task-manager.duckdns.org/auth | head -n 1          # 200
curl -s -o /dev/null -w '%{http_code}\n' https://express-task-manager.duckdns.org/api/author/   # 401
curl -sI https://it-innovo.ru | head -n 1                                    # прод жив
curl -skI https://89.111.165.27 | head -n 1                                  # голый IP отдаёт то же, что раньше
```

Smoke-тест с локальной машины (PowerShell, из папки бэкенда):

```powershell
$env:BASE_URL = "https://express-task-manager.duckdns.org"; $env:API_TOKEN = Read-Host "API_TOKEN"; node scripts/smoke_test.js
```

На сервере база пустая, поэтому дело из раздела 2 README («Итоговая работа…», `runId="manual"`) нужно
создать заново через API. Удобнее всего на сервере, там bash и UTF-8:

```bash
read -rs TOKEN
curl -sS -X POST https://express-task-manager.duckdns.org/api/tasks/ \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Итоговая работа 24.10.2026: ЛОГИН","runId":"manual"}'; echo
```

## 9. Доступ преподавателю (пункт 5 задания)

### SSH-пользователь только для туннеля

У `tm-reviewer` нет shell, sftp и прав выполнять команды. С его ключом можно сделать только одно:
пробросить порт на `127.0.0.1:5432`. Ключ ограничен прямо в `authorized_keys`, `sshd_config` не меняется.
Файл принадлежит root, поэтому сам пользователь не может снять ограничения.

```bash
sudo useradd --create-home --shell /usr/sbin/nologin tm-reviewer
sudo install -d -m 755 -o root -g root /home/tm-reviewer/.ssh
sudo nano /home/tm-reviewer/.ssh/authorized_keys
sudo chmod 644 /home/tm-reviewer/.ssh/authorized_keys
```

Содержимое: одна строка, публичный ключ с ограничениями в начале.

```
restrict,port-forwarding,permitopen="127.0.0.1:5432",permitopen="localhost:5432",command="/usr/sbin/nologin" ssh-ed25519 AAAA... reviewer
```

Ключ: лучше попросить у преподавателя его **публичный** ключ. Если не пришлёт, сгенерируй пару у себя
(`ssh-keygen -t ed25519 -f tm-reviewer -C tm-reviewer`), `tm-reviewer.pub` поставь на сервер, а приватный
`tm-reviewer` отправь в личном сообщении. Он открывает только туннель к Postgres, а дальше всё равно нужен
пароль БД.

### Проверка «от лица преподавателя» (с локальной машины, нужен ключ tm-reviewer)

```powershell
ssh -i .\tm-reviewer -N -L 15432:127.0.0.1:5432 tm-reviewer@express-task-manager.duckdns.org
```

Во втором окне: `psql "postgresql://tm_reviewer@127.0.0.1:15432/task_manager"`. Должно быть так:

| Запрос | Ожидание |
|---|---|
| `SELECT * FROM tasks;` / `INSERT` / `UPDATE` / `DELETE` | работает |
| `SELECT * FROM schema_migrations;` | `permission denied` |
| `CREATE TABLE x (id int);` | `permission denied` |
| `\c postgres` | отказ (`pg_hba.conf rejects`) |
| `ssh -i .\tm-reviewer tm-reviewer@...` без `-N` | `This account is currently not available.` |
| туннель на `127.0.0.1:3000` (прод) | `administratively prohibited` |

Изменения, сделанные через psql, сразу видны в `GET /api/tasks/?runId=...`: приложение ничего не кэширует.

Важно: 6 неудачных попыток входа за минуту — и fail2ban банит IP на 10 минут. Это касается и преподавателя.

### Шаблон сообщения в Moodle (личным сообщением; в теме написать только, что доступ отправлен)

```
API: https://express-task-manager.duckdns.org
  GET /login/ — без токена; все /api/* — заголовок Authorization: Bearer <API_TOKEN>
  Токен: <API_TOKEN>
  Веб-интерфейс: https://express-task-manager.duckdns.org/ (вход по тому же токену)

БД: PostgreSQL 19, база task_manager, таблица tasks. Доступ через SSH-туннель:
  1) ssh -i <ключ> -N -L 15432:127.0.0.1:5432 tm-reviewer@express-task-manager.duckdns.org
     (shell нет, соединение только для туннеля, окно держать открытым)
  2) psql "postgresql://tm_reviewer@127.0.0.1:15432/task_manager"   пароль: <пароль tm_reviewer>
  Права роли: SELECT, INSERT, UPDATE, DELETE только на таблицу tasks.
  id генерирует приложение, при ручном INSERT его нужно указать:
    INSERT INTO tasks (id, owner_login, title, run_id)
    VALUES (gen_random_uuid(), '<MOODLE_LOGIN>', 'Проверка', 'teacher');
  GET /api/tasks/?runId=... возвращает только строки с owner_login = '<MOODLE_LOGIN>'.
```

---

## Дальше

- **Обновление**: push в `main` → деплой сам. Бэкенд перезапускается (пара секунд простоя), фронтенд — нет.
- **Логи**: `sudo journalctl -u task-manager -f`, nginx: `/var/log/nginx/task-manager-*.log`.
- **Новая миграция**: у `taskmanager_app` нет прав на DDL, поэтому применять вручную от postgres:
  `sudo -u postgres psql -d task_manager < migrations/00X_....sql`. Если появилась новая таблица, выдать на неё
  права так же, как в `roles.sql`.
- **Сервис не стартует из-за песочницы** (в `journalctl` видно `Operation not permitted`/`SIGSYS`):
  закомментируй `SystemCallFilter=` в unit-файле, `sudo systemctl daemon-reload && sudo systemctl restart task-manager`
  и посмотри, помогло ли.
- **Обновить Node**: повторить шаг 3 с новым путём из nvm и `sudo systemctl restart task-manager`.
- **Убрать всё после сдачи**:

  ```bash
  sudo rm /etc/nginx/sites-enabled/task-manager && sudo nginx -t && sudo systemctl reload nginx
  sudo systemctl disable --now task-manager && sudo rm /etc/systemd/system/task-manager.service /etc/sudoers.d/task-manager
  sudo userdel -r tm-reviewer; sudo userdel taskmanager
  sudo rm -rf /var/www/task-manager /etc/task-manager /opt/node
  sudo certbot delete --cert-name express-task-manager.duckdns.org
  # строки task-manager из pg_hba.conf, затем: DROP DATABASE task_manager; DROP ROLE taskmanager_app, tm_reviewer;
  ```
