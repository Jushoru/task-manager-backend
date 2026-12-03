-- Роли и права для учебной БД task_manager.
--
-- Запуск на сервере (от суперпользователя postgres, из каталога с файлом):
--   sudo -u postgres psql -d task_manager -v ON_ERROR_STOP=1 -f roles.sql
-- Пароли задать потом интерактивно (чтобы не светить их в истории/файлах):
--   sudo -u postgres psql -c '\password taskmanager_app'
--   sudo -u postgres psql -c '\password tm_reviewer'
--
-- Скрипт можно запускать повторно.

-- 0. Владелец БД и таблицы - postgres. Владелец может DROP/ALTER и раздавать
--    права; ни приложению, ни проверяющему это не нужно.
ALTER DATABASE task_manager OWNER TO postgres;
ALTER TABLE public.tasks OWNER TO postgres;

-- 1. Роли: taskmanager_app - для Express, tm_reviewer - для преподавателя.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'taskmanager_app') THEN
    CREATE ROLE taskmanager_app LOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tm_reviewer') THEN
    CREATE ROLE tm_reviewer LOGIN;
  END IF;
END
$$;

ALTER ROLE taskmanager_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 10;
ALTER ROLE tm_reviewer LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 3;
-- Забытый BEGIN без COMMIT держал бы блокировки строк и вешал бы приложение.
ALTER ROLE tm_reviewer SET idle_in_transaction_session_timeout = '5min';
ALTER ROLE tm_reviewer SET statement_timeout = '30s';

-- 2. Подключаться к task_manager могут только эти две роли (и postgres).
--    К остальным БД их не пустит pg_hba.conf (см. pg_hba-task-manager.conf).
REVOKE ALL ON DATABASE task_manager FROM PUBLIC;
GRANT CONNECT ON DATABASE task_manager TO taskmanager_app, tm_reviewer;

-- 3. Только чтение/добавление/изменение/удаление строк и только в tasks.
--    Сначала снимаем всё, что могло быть выдано раньше (например, на
--    schema_migrations), потом выдаём ровно нужное.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM taskmanager_app, tm_reviewer;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, taskmanager_app, tm_reviewer;
GRANT USAGE ON SCHEMA public TO taskmanager_app, tm_reviewer;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tasks TO taskmanager_app, tm_reviewer;

-- Проверка: владелец postgres, у ролей только arwd (= SELECT/INSERT/UPDATE/DELETE).
\l task_manager
\dp public.tasks
