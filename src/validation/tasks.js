import { ValidationError } from '../errors.js';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function validateUuid(value) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new ValidationError('Invalid UUID');
  }
  return value;
}

export function validateTitle(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('title must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 200) {
    throw new ValidationError('title must be 1-200 characters after trim');
  }
  return trimmed;
}

export function validateRunId(value) {
  if (typeof value !== 'string' || !RUN_ID_RE.test(value)) {
    throw new ValidationError('runId must be 1-64 characters of A-Z, a-z, 0-9, "_", "-"');
  }
  return value;
}

export function validateDone(value) {
  if (typeof value !== 'boolean') {
    throw new ValidationError('done must be boolean');
  }
  return value;
}

export function assertPlainObject(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  return body;
}

export function assertAllowedKeys(body, allowedKeys) {
  const extra = Object.keys(body).filter((k) => !allowedKeys.includes(k));
  if (extra.length > 0) {
    throw new ValidationError(`Unexpected fields: ${extra.join(', ')}`);
  }
}
