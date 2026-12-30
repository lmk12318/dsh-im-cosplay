import test from 'node:test';
import assert from 'node:assert/strict';

import { listPersonaCatalog, normalizePersonaCatalog } from '../src/channels/shared/persona.mjs';

test('listPersonaCatalog reports a failed getState instead of silently returning empty', async () => {
  const warnings = [];
  const ctx = {
    logger: (name) => ({ warn: (...args) => warnings.push({ name, args }) }),
    get: () => ({
      getState: () => {
        throw Object.assign(new Error('catalog read failed\n/secret/path'), {
          code: 'catalog-read-failed',
        });
      },
    }),
  };

  const result = await listPersonaCatalog(ctx);
  assert.deepEqual(result.items, []);
  assert.equal(result.error, 'catalog-read-failed');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].name, 'dsh-im:persona');
  assert.match(String(warnings[0].args[0]), /\[catalog-read-failed\]/u);
  assert.doesNotMatch(String(warnings[0].args[0]), /\/secret\/path/u);
});

test('listPersonaCatalog reports an unavailable cosplay service', async () => {
  const warnings = [];
  const ctx = {
    logger: { warn: (...args) => warnings.push(args) },
    get: () => undefined,
  };

  const result = await listPersonaCatalog(ctx);
  assert.deepEqual(result.items, []);
  assert.equal(result.error, 'cosplay-service-unavailable');
  assert.equal(warnings.length, 1);
});

test('listPersonaCatalog keeps the existing items shape on success', async () => {
  const ctx = {
    logger: { warn() {} },
    get: () => ({
      getState: () => ({ roles: [{ id: 'blue-fat-whale', name: '蓝色大肥鱼' }] }),
    }),
  };

  const result = await listPersonaCatalog(ctx);
  assert.deepEqual(result, { items: [{ id: 'blue-fat-whale', label: '蓝色大肥鱼' }] });
});

test('normalizePersonaCatalog preserves a safe error and drops unsafe text', () => {
  assert.deepEqual(
    normalizePersonaCatalog({ items: [], error: 'catalog-read-failed' }),
    { items: [], error: 'catalog-read-failed' },
  );
  assert.deepEqual(
    normalizePersonaCatalog({ items: [], error: '/secret/path\nstack' }),
    { items: [] },
  );
});
