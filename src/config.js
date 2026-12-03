import path from 'node:path';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.PORT) || 3000,
  // Empty = all interfaces (local dev). On the server it's 127.0.0.1, so the
  // app is reachable only through nginx.
  host: process.env.HOST || undefined,
  databaseUrl: required('DATABASE_URL'),
  dbPoolMax: Number(process.env.DB_POOL_MAX) || 5,
  apiToken: required('API_TOKEN'),
  author: {
    login: required('MOODLE_LOGIN'),
    fullName: required('MOODLE_FULL_NAME'),
  },
  staticDir: process.env.STATIC_DIR
    ? path.resolve(process.cwd(), process.env.STATIC_DIR)
    : null,
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
