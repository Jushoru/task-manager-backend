import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { pool } from '../db.js';
import { config } from '../config.js';
import {
  validateUuid,
  validateTitle,
  validateRunId,
  validateDone,
  assertPlainObject,
  assertAllowedKeys,
} from '../validation/tasks.js';

const router = Router();

function toApiTask(row) {
  return {
    id: row.id,
    ownerLogin: row.owner_login,
    title: row.title,
    done: row.done,
    runId: row.run_id,
    createdAt: row.created_at,
  };
}

router.post('/', async (req, res) => {
  const body = assertPlainObject(req.body);
  assertAllowedKeys(body, ['title', 'runId']);

  const title = validateTitle(body.title);
  const runId = validateRunId(body.runId);

  const { rows } = await pool.query(
    `INSERT INTO tasks (id, owner_login, title, done, run_id)
     VALUES ($1, $2, $3, false, $4)
     RETURNING *`,
    [randomUUID(), config.author.login, title, runId]
  );
  res.status(201).json(toApiTask(rows[0]));
});

router.get('/', async (req, res) => {
  const runId = validateRunId(req.query.runId);
  const { rows } = await pool.query(
    `SELECT * FROM tasks WHERE owner_login = $1 AND run_id = $2 ORDER BY created_at`,
    [config.author.login, runId]
  );
  res.json(rows.map(toApiTask));
});

router.get('/:id', async (req, res) => {
  const id = validateUuid(req.params.id);
  const { rows } = await pool.query('SELECT * FROM tasks WHERE id = $1', [id]);
  if (rows.length === 0) return res.status(404).json({ error: 'Task not found' });
  res.json(toApiTask(rows[0]));
});

router.patch('/:id', async (req, res) => {
  const id = validateUuid(req.params.id);
  const body = assertPlainObject(req.body);
  assertAllowedKeys(body, ['title', 'done']);
  if (Object.keys(body).length === 0) {
    return res.status(400).json({ error: 'At least one of title, done is required' });
  }

  const sets = [];
  const values = [];
  if ('title' in body) {
    values.push(validateTitle(body.title));
    sets.push(`title = $${values.length}`);
  }
  if ('done' in body) {
    values.push(validateDone(body.done));
    sets.push(`done = $${values.length}`);
  }
  values.push(id);

  const { rows } = await pool.query(
    `UPDATE tasks SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`,
    values
  );
  if (rows.length === 0) return res.status(404).json({ error: 'Task not found' });
  res.json(toApiTask(rows[0]));
});

router.delete('/:id', async (req, res) => {
  const id = validateUuid(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM tasks WHERE id = $1', [id]);
  if (rowCount === 0) return res.status(404).json({ error: 'Task not found' });
  res.status(204).end();
});

export default router;
