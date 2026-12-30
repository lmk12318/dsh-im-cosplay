import test from 'node:test';
import assert from 'node:assert/strict';

import { createCosplayStore } from '../plugin-src/client/cosplay-client.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

test('cosplay settings store reloads roles created by another Session', async () => {
  const snapshots = [
    { roles: [{ id: 'blue-fat-whale', name: '蓝色大肥鱼' }] },
    {
      roles: [
        { id: 'blue-fat-whale', name: '蓝色大肥鱼' },
        { id: 'role', name: '月神·哥伦比娅' },
      ],
    },
  ];
  const store = createCosplayStore(() => ({
    getState: async () => ({ ok: true, value: snapshots.shift() }),
  }));

  await store.load();
  assert.deepEqual(
    store.getSnapshot().value.roles.map((role) => role.id),
    ['blue-fat-whale'],
  );

  // The page effect calls load again when the section remounts or regains focus.
  await store.load();
  assert.deepEqual(
    store.getSnapshot().value.roles.map((role) => role.id),
    ['blue-fat-whale', 'role'],
  );
});

test('cosplay store ignores an older load that resolves after a newer one', async () => {
  const pending = [];
  const store = createCosplayStore(() => ({
    getState: () => new Promise((resolve) => pending.push(resolve)),
  }));

  const first = store.load();
  const second = store.load();
  pending[1]({ ok: true, value: { roles: [{ id: 'new', name: '新角色' }] } });
  await second;
  pending[0]({ ok: true, value: { roles: [{ id: 'old', name: '旧角色' }] } });
  await first;

  assert.deepEqual(
    store.getSnapshot().value.roles.map((role) => role.id),
    ['new'],
  );
});

test('cosplay store keeps the loaded roles when a later refresh fails', async () => {
  let call = 0;
  const store = createCosplayStore(() => ({
    getState: async () => {
      call += 1;
      if (call === 1) return { ok: true, value: { roles: [{ id: 'role', name: '月神' }] } };
      throw new Error('temporary read failure');
    },
  }));

  await store.load();
  await store.load();
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.status, 'ready');
  assert.deepEqual(snapshot.value.roles.map((role) => role.id), ['role']);
  assert.match(snapshot.error, /temporary read failure/u);
});

test('an older mutation cannot overwrite a newer load', async () => {
  const load = deferred();
  const mutation = deferred();
  const store = createCosplayStore(() => ({
    getState: () => load.promise,
    upsertRole: () => mutation.promise,
  }));

  const mutationResult = store.mutate((remote) => remote.upsertRole({ id: 'old' }));
  const loadResult = store.load();
  load.resolve({ ok: true, value: { roles: [{ id: 'new' }] } });
  await loadResult;
  mutation.resolve({ ok: true, value: { roles: [{ id: 'old' }] } });
  await mutationResult;

  assert.deepEqual(store.getSnapshot().value.roles.map((role) => role.id), ['new']);
});

test('an older mutation cannot overwrite a newer mutation', async () => {
  const first = deferred();
  const second = deferred();
  const latest = { roles: [] };
  const store = createCosplayStore(() => ({
    getState: async () => ({ ok: true, value: latest }),
    upsertRole: ({ id }) => (id === 'first' ? first.promise : second.promise),
  }));

  const firstResult = store.mutate((remote) => remote.upsertRole({ id: 'first' }));
  const secondResult = store.mutate((remote) => remote.upsertRole({ id: 'second' }));
  latest.roles = [{ id: 'second' }];
  second.resolve({ ok: true, value: { roles: latest.roles } });
  await secondResult;
  first.resolve({ ok: true, value: { roles: [{ id: 'first' }] } });
  await firstResult;
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(store.getSnapshot().value.roles.map((role) => role.id), ['second']);
});

test('retry invalidates an in-flight load before remounting', async () => {
  let call = 0;
  const first = deferred();
  const second = deferred();
  const store = createCosplayStore(() => ({
    getState: () => {
      call += 1;
      return call === 1 ? first.promise : second.promise;
    },
  }));

  const oldLoad = store.load();
  store.setRetry(async () => { await store.load(); });
  const retry = store.retry();
  first.resolve({ ok: true, value: { roles: [{ id: 'old' }] } });
  await oldLoad;
  second.resolve({ ok: true, value: { roles: [{ id: 'new' }] } });
  await retry;

  assert.deepEqual(store.getSnapshot().value.roles.map((role) => role.id), ['new']);
});

test('a stale successful mutation schedules one refresh so the write becomes visible', async () => {
  const oldState = deferred();
  const refreshed = deferred();
  const mutation = deferred();
  let calls = 0;
  const store = createCosplayStore(() => ({
    getState: () => {
      calls += 1;
      return calls === 1 ? oldState.promise : refreshed.promise;
    },
    upsertRole: () => mutation.promise,
  }));

  const mutationResult = store.mutate((remote) => remote.upsertRole({ id: 'written' }));
  const oldLoad = store.load();
  oldState.resolve({ ok: true, value: { roles: [{ id: 'old' }] } });
  await oldLoad;
  mutation.resolve({ ok: true, value: { roles: [{ id: 'written' }] } });
  await mutationResult;
  // The stale mutation started a fresh load; its result must become visible.
  refreshed.resolve({ ok: true, value: { roles: [{ id: 'written' }] } });
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(store.getSnapshot().value.roles.map((role) => role.id), ['written']);
  assert.equal(calls, 2);
});
