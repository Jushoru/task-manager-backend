-- Единый скрипт проверки конфигурации PostgreSQL для п.4 задания
-- ("Краткий анализ размещения БД"). Один и тот же файл запускается на
-- каждом из сравниваемых хостингов, чтобы скриншоты были сопоставимы.
--
-- Запуск:
--   psql "<connection-string>" -f postgres_check.sql
-- Для Helios (доступ только изнутри сети, схема/права уже выданы
-- твоей учётной записи):
--   ssh -p 2222 <login>@helios.cs.ifmo.ru
--   psql -h pg -d studs -f postgres_check.sql
-- Для Aiven (подключение сразу с локальной машины):
--   psql "$DATABASE_URL" -f postgres_check.sql
--
-- Скрипт не требует прав суперпользователя и не создаёт ничего, кроме
-- одной временной таблицы, которую сам же удаляет в конце.

\echo '--- 1. Подключение и версия сервера ---'
SELECT current_user, current_database(), current_schema(), version();

\echo '--- 2. Права в текущей схеме ---'
SELECT
  has_schema_privilege(current_user, current_schema(), 'USAGE')  AS can_use_schema,
  has_schema_privilege(current_user, current_schema(), 'CREATE') AS can_create_tables;

\echo '--- 3. Лимиты подключений и размер БД ---'
SELECT
  rolconnlimit                                         AS my_connection_limit,
  current_setting('max_connections')                   AS server_connection_limit,
  pg_size_pretty(pg_database_size(current_database())) AS database_size
FROM pg_roles WHERE rolname = current_user;

\echo '--- 4. Сетевой адрес сервера ---'
SELECT inet_server_addr() AS server_ip, inet_server_port() AS server_port;

\echo '--- 5. Смоук-тест CRUD на временной таблице ---'
CREATE TABLE IF NOT EXISTS hosting_check_probe (
  id    INTEGER PRIMARY KEY,
  title TEXT NOT NULL
);
INSERT INTO hosting_check_probe (id, title) VALUES (1, 'probe') RETURNING *;
UPDATE hosting_check_probe SET title = 'probe-updated' WHERE id = 1 RETURNING *;
SELECT * FROM hosting_check_probe;
DELETE FROM hosting_check_probe WHERE id = 1 RETURNING *;
DROP TABLE hosting_check_probe;

\echo '--- Готово: конфигурация и CRUD проверены ---'
