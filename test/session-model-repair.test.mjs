import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  BotWorkspaceStore,
  createBotWorkspaceScope,
} from '../src/channels/shared/bot-workspace-store.mjs';

const CATALOG = {
  groups: [{
    id: 'magpie',
    name: 'Magpie',
    models: [{ id: 'group/daily', name: 'Daily' }],
  }],
  failures: [],
};

async function setup({ defaultModel, current, models, selectSessionModel, ask } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'im-cosplay-session-model-'));
  const workspace = path.join(dir, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  const store = new BotWorkspaceStore(path.join(dir, 'workspaces.json'), {
    defaultWorkspace: workspace,
    ungroupedWorkspace: workspace,
  });
  await store.load();
  await store.ensure('bot1', { workspace });
  if (defaultModel !== undefined) await store.setModel('bot1', defaultModel);

  const calls = [];
  const harness = {
    getSessionModels: async (sessionId, options) => {
      calls.push(['models', sessionId, options]);
      if (typeof models === 'function') return models(sessionId, options);
      return {
        current,
        routable: true,
        groups: CATALOG.groups,
        failures: CATALOG.failures,
      };
    },
    selectSessionModel: async (sessionId, selection, options) => {
      calls.push(['select', sessionId, selection, options]);
      if (typeof selectSessionModel === 'function') {
        return selectSessionModel(sessionId, selection, options);
      }
      return { selected: selection };
    },
    ask: async (sessionId, prompt, options) => {
      calls.push(['ask', sessionId, prompt, options]);
      if (typeof ask === 'function') return ask(sessionId, prompt, options);
      return 'ok';
    },
  };
  const state = {
    sessionFor: () => 'sess-1',
    setSession: async () => {},
    clearSession: async () => {},
  };
  const scope = createBotWorkspaceScope(harness, {
    botId: 'bot1',
    workspaces: store,
    state,
  });
  const session = scope.harness.workspaceSession('sess-1', 'p2p:user1');
  return { session, calls, dir };
}

test('invalid session model is repaired to a valid bot default before ask', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    current: { provider: 'magpie', model: 'group/small-auto-failover' },
  });
  try {
    const controller = new AbortController();
    const answer = await session.ask('hello', { signal: controller.signal });
    assert.equal(answer, 'ok');
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'select', 'ask']);
    assert.deepEqual(calls[1][2], { provider: 'magpie', model: 'group/daily' });
    assert.equal(calls[0][2].signal, controller.signal);
    assert.equal(calls[1][3].signal, controller.signal);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a valid session model is left untouched and /model choices are preserved', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    current: { provider: 'magpie', model: 'group/daily' },
  });
  try {
    assert.equal(await session.ask('hello'), 'ok');
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'ask']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a transient catalog read failure does not change the model or mask the original ask error', async () => {
  const original = Object.assign(new Error('UNKNOWN_MODEL'), { code: 'harness-turn-failed' });
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    models: async () => { throw new Error('catalog temporarily unavailable'); },
    ask: async () => { throw original; },
  });
  try {
    await assert.rejects(session.ask('hello'), (error) => error === original);
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'ask']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an invalid bot default model is not selected', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/removed-default' },
    current: { provider: 'magpie', model: 'group/small-auto-failover' },
  });
  try {
    assert.equal(await session.ask('hello'), 'ok');
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'ask']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a bot without a default model does not select one during ask', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: undefined,
    current: { provider: 'magpie', model: 'group/small-auto-failover' },
  });
  try {
    assert.equal(await session.ask('hello'), 'ok');
    assert.deepEqual(calls.map(([kind]) => kind), ['ask']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('repair aborts without asking when the signal is already aborted', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    current: { provider: 'magpie', model: 'group/small-auto-failover' },
  });
  try {
    const controller = new AbortController();
    controller.abort(new DOMException('cancelled', 'AbortError'));
    await assert.rejects(session.ask('hello', { signal: controller.signal }), { name: 'AbortError' });
    assert.deepEqual(calls.map(([kind]) => kind), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an unconfirmed model selection fails instead of asking with an unverified model', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    current: { provider: 'magpie', model: 'group/small-auto-failover' },
    selectSessionModel: async () => ({ selected: { provider: 'magpie', model: 'other' } }),
  });
  try {
    await assert.rejects(session.ask('hello'), { code: 'model-selection-mismatch' });
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'select']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a current provider listed in failures is not treated as a removed model', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    models: async () => ({
      current: { provider: 'old-provider', model: 'group/old' },
      routable: true,
      groups: CATALOG.groups,
      failures: [{ id: 'old-provider', name: 'Old provider' }],
    }),
  });
  try {
    assert.equal(await session.ask('hello'), 'ok');
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'ask']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a default provider listed in failures is not selected', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    models: async () => ({
      current: { provider: 'old-provider', model: 'group/old' },
      routable: true,
      groups: CATALOG.groups,
      failures: [{ id: 'magpie', name: 'Magpie' }],
    }),
  });
  try {
    assert.equal(await session.ask('hello'), 'ok');
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'ask']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a workspace-session-stale catalog read is rethrown instead of asking', async () => {
  const stale = Object.assign(new Error('stale workspace'), { code: 'workspace-session-stale' });
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    models: async () => { throw stale; },
  });
  try {
    await assert.rejects(session.ask('hello'), (error) => error === stale);
    assert.deepEqual(calls.map(([kind]) => kind), ['models']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an ordinary model selection failure keeps the original ask behavior', async () => {
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    current: { provider: 'magpie', model: 'group/small-auto-failover' },
    selectSessionModel: async () => { throw new Error('selection temporarily failed'); },
  });
  try {
    assert.equal(await session.ask('hello'), 'ok');
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'select', 'ask']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a workspace-session-stale model selection is rethrown instead of asking', async () => {
  const stale = Object.assign(new Error('stale workspace'), { code: 'workspace-session-stale' });
  const { session, calls, dir } = await setup({
    defaultModel: { provider: 'magpie', model: 'group/daily' },
    current: { provider: 'magpie', model: 'group/small-auto-failover' },
    selectSessionModel: async () => { throw stale; },
  });
  try {
    await assert.rejects(session.ask('hello'), (error) => error === stale);
    assert.deepEqual(calls.map(([kind]) => kind), ['models', 'select']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
