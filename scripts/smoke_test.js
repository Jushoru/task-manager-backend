// Local smoke test against a running server (npm run dev / npm start).
// Reads BASE_URL (default http://localhost:3000) and API_TOKEN from env.
// Usage: node --env-file=.env scripts/smoke_test.js

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const TOKEN = process.env.API_TOKEN;
const RUN_ID = 'smoke-test';

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log(`ok   - ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL - ${label}`);
  }
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const res = await fetch(BASE_URL + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(auth ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // not JSON (e.g. /login/)
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function main() {
  const login = await request('/login/', { auth: false });
  check('GET /login/ -> 200', login.status === 200);
  check('GET /login/ -> text/plain', (login.headers.get('content-type') || '').includes('text/plain'));

  const authorNoToken = await request('/api/author/', { auth: false });
  check('GET /api/author/ without token -> 401', authorNoToken.status === 401);

  const author = await request('/api/author/');
  check('GET /api/author/ with token -> 200', author.status === 200);
  check('GET /api/author/ -> has login+fullName', !!author.json?.login && !!author.json?.fullName);

  const missingRunId = await request('/api/tasks/', {
    method: 'POST',
    body: { title: 'no runId' },
  });
  check('POST /api/tasks/ missing runId -> 400', missingRunId.status === 400);

  const extraField = await request('/api/tasks/', {
    method: 'POST',
    body: { title: 'extra field', runId: RUN_ID, done: true },
  });
  check('POST /api/tasks/ extra field -> 400', extraField.status === 400);

  const created = await request('/api/tasks/', {
    method: 'POST',
    body: { title: '  smoke task  ', runId: RUN_ID },
  });
  check('POST /api/tasks/ -> 201', created.status === 201);
  check('POST /api/tasks/ -> title trimmed', created.json?.title === 'smoke task');
  check('POST /api/tasks/ -> done=false', created.json?.done === false);
  const id = created.json?.id;

  const list = await request(`/api/tasks/?runId=${RUN_ID}`);
  check('GET /api/tasks/?runId= -> 200', list.status === 200);
  check('GET /api/tasks/?runId= -> contains created task', list.json?.some((t) => t.id === id));

  const missingQuery = await request('/api/tasks/');
  check('GET /api/tasks/ without runId -> 400', missingQuery.status === 400);

  const getOne = await request(`/api/tasks/${id}/`);
  check('GET /api/tasks/:id/ -> 200', getOne.status === 200);

  const patched = await request(`/api/tasks/${id}/`, {
    method: 'PATCH',
    body: { done: true },
  });
  check('PATCH /api/tasks/:id/ -> 200', patched.status === 200);
  check('PATCH /api/tasks/:id/ -> done=true', patched.json?.done === true);

  const badUuid = await request('/api/tasks/not-a-uuid/');
  check('GET /api/tasks/:id/ invalid UUID -> 400', badUuid.status === 400);

  const missingId = `00000000-0000-4000-8000-${Date.now().toString().padStart(12, '0').slice(-12)}`;
  const notFound = await request(`/api/tasks/${missingId}/`);
  check('GET /api/tasks/:id/ missing -> 404', notFound.status === 404);

  const deleted = await request(`/api/tasks/${id}/`, { method: 'DELETE' });
  check('DELETE /api/tasks/:id/ -> 204', deleted.status === 204);

  const deletedAgain = await request(`/api/tasks/${id}/`, { method: 'DELETE' });
  check('DELETE /api/tasks/:id/ again -> 404', deletedAgain.status === 404);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
