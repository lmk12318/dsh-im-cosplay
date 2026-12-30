import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';

import {
  normalizeState,
  renderActivePersona,
  renderPersona,
  upsertRole,
  fromV2Card,
  sanitizeRoleCard,
  normalizeTags,
  PERSONA_ID,
  DEFAULT_ROLES,
} from '../plugin-src/host/cosplay/store.js';
import { apply as applyCosplay } from '../plugin-src/host/cosplay/index.js';
import { pickCreatedRole, createCosplayStore } from '../plugin-src/client/cosplay-client.js';
import { BotWorkspaceStore } from '../src/channels/shared/bot-workspace-store.mjs';
import { createDeliveryAdapter } from '../plugin-src/host/delivery-adapter.mjs';
import { EMAIL_ENDPOINTS, EMAIL_RPC_ENDPOINTS } from '../plugin-src/host/channels/email/rpc.mjs';
import { IMESSAGE_ENDPOINTS, IMESSAGE_RPC_ENDPOINTS } from '../plugin-src/host/channels/imessage/rpc.mjs';
import { TOKEN_BOT_ENDPOINTS } from '../plugin-src/client/channels/shared/token-api.js';
import { en, ru } from '../plugin-src/client/i18n.js';
import { RU } from '../plugin-src/client/i18n-ru.js';

function tmpDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `im-cosplay-fix-${name}-`));
}

function stateWith(roles, activeRole = null, extra = {}) {
  return normalizeState({ enabled: true, thinkingStyle: 'neutral', activeRole, roles, ...extra });
}

function imMutableConfig() {
  return {
    enabled: true,
    thinkingStyle: 'neutral',
    activeRole: 'role-a',
    allowImToolMutation: true,
    roles: [
      { id: 'role-a', name: '角色甲' },
      { id: 'role-b', name: '角色乙' },
    ],
  };
}

function makeCosplayHarness({ config, dshIm, writeDelayMs = 0, sessions = null } = {}) {
  const state = config ?? {
    enabled: true,
    thinkingStyle: 'neutral',
    activeRole: 'role-a',
    roles: [
      { id: 'role-a', name: '角色甲' },
      { id: 'role-b', name: '角色乙' },
    ],
  };
  const ctx = new Context();
  const tools = new Map();
  const writes = [];
  ctx.provide('settings', {
    async update(id, patch) {
      writes.push({ id, patch });
      if (writeDelayMs) await new Promise((resolve) => setTimeout(resolve, writeDelayMs));
      Object.assign(state, patch);
    },
    configure() {
      return () => {};
    },
  });
  ctx.provide('systemPrompt', { variable() { return () => {}; }, section() { return () => {}; } });
  ctx.provide('tools', { register(tool) { tools.set(tool.name, tool); return () => {}; } });
  ctx.provide('skills', { register() { return () => {}; } });
  ctx.provide('typert', { register() { return () => {}; } });
  if (dshIm) ctx.provide('dshIm', dshIm);
  if (sessions) ctx.provide('sessions', sessions);
  applyCosplay(ctx, state);
  return {
    ctx,
    config: state,
    tools,
    writes,
    call: (name, args, exec) => tools.get(name).execute(args, exec),
  };
}

// ── A1 ──────────────────────────────────────────────────────────────────────

test('A1: pickCreatedRole finds the new role for auto-activation in all three flows', () => {
  const before = [{ id: 'role-a', name: '甲' }];
  // 新建：主机生成 id
  assert.equal(
    pickCreatedRole(before, [{ id: 'role-a' }, { id: 'new-1' }], { name: '新角色' })?.id,
    'new-1',
  );
  // 导入无 id 卡：主机生成 id
  assert.equal(
    pickCreatedRole(before, [{ id: 'role-a' }, { id: 'imported' }], { name: '导入' })?.id,
    'imported',
  );
  // 导入 id 冲突取消另存：card.id 已删除，主机生成 id
  assert.equal(
    pickCreatedRole(before, [{ id: 'role-a' }, { id: 'imported-2' }], { name: '导入' })?.id,
    'imported-2',
  );
  // 导入带 id：直接命中
  assert.equal(
    pickCreatedRole(before, [{ id: 'role-a' }, { id: 'fixed-id' }], { id: 'fixed-id', name: '导入' })?.id,
    'fixed-id',
  );
  // 编辑既有角色不触发自动激活
  assert.equal(
    pickCreatedRole([{ id: 'role-a' }, { id: 'role-b' }], [{ id: 'role-a' }, { id: 'role-b' }], { id: 'role-a', name: '甲' }),
    null,
  );
});

// ── A3 ──────────────────────────────────────────────────────────────────────

function personaMock() {
  const sessions = {
    s1: { botId: 'bot1', hasSnapshot: true, snapshotPersona: 'role-a', defaultPersona: 'role-a' },
    s2: { botId: 'bot1', hasSnapshot: true, snapshotPersona: null, defaultPersona: 'role-a' },
    s3: { botId: 'bot2', hasSnapshot: false, snapshotPersona: null, defaultPersona: 'role-b' },
  };
  const calls = [];
  const dshIm = {
    personaForSession(sessionId) {
      const info = sessions[sessionId];
      if (!info) return null;
      return info.hasSnapshot ? info.snapshotPersona : info.defaultPersona;
    },
    describePersonaForSession(sessionId) {
      const info = sessions[sessionId];
      return info ? { ...info } : null;
    },
    async setBotDefaultPersona(botId, personaId, options = {}) {
      calls.push({ botId, personaId, options: { ...options } });
      for (const info of Object.values(sessions)) {
        if (info.botId === botId) info.defaultPersona = personaId;
      }
      if (options.updateSessionId && sessions[options.updateSessionId]) {
        sessions[options.updateSessionId].snapshotPersona = personaId;
      }
      return { botId, persona: personaId };
    },
  };
  return { dshIm, sessions, calls };
}

test('A3: global switch warns when the current session is covered by a bot snapshot', async () => {
  const mock = personaMock();
  const h = makeCosplayHarness({ dshIm: mock.dshIm, config: imMutableConfig() });
  const out = await h.call('cosplay_switch', { id: 'role-b' }, { agent: { id: 's1' } });
  assert.match(out, /已切换到角色「角色乙」/);
  assert.match(out, /当前会话使用机器人角色卡快照角色「角色甲」/);
  assert.match(out, /target: "bot"/);
  assert.equal(h.config.activeRole, 'role-b');

  // A snapshot of null means "follow global": no warning.
  const out2 = await h.call('cosplay_switch', { id: 'role-a' }, { agent: { id: 's2' } });
  assert.match(out2, /已切换到角色「角色甲」/);
  assert.doesNotMatch(out2, /机器人角色卡快照/);
});

test('A3: target=bot updates the bot default only, and includeCurrentSession updates this snapshot', async () => {
  const mock = personaMock();
  const h = makeCosplayHarness({ dshIm: mock.dshIm, config: imMutableConfig() });
  const out = await h.call('cosplay_switch', { target: 'bot', id: 'role-b' }, { agent: { id: 's1' } });
  assert.match(out, /只会影响该机器人之后新建的会话/);
  assert.match(out, /当前会话仍使用角色「角色甲」/);
  assert.deepEqual(mock.calls.at(-1), { botId: 'bot1', personaId: 'role-b', options: {} });
  assert.equal(mock.sessions.s1.snapshotPersona, 'role-a', 'snapshot must stay unless includeCurrentSession is true');

  const out2 = await h.call(
    'cosplay_switch',
    { target: 'bot', id: 'role-b', includeCurrentSession: true },
    { agent: { id: 's1' } },
  );
  assert.match(out2, /当前会话角色快照更新为角色「角色乙」/);
  assert.equal(mock.calls.at(-1).options.updateSessionId, 's1');
  assert.equal(mock.sessions.s1.snapshotPersona, 'role-b');

  // null / '' / 'null' / omitted id exit the bot default to "follow global".
  for (const emptyId of [undefined, '', 'null']) {
    const args = emptyId === undefined ? { target: 'bot' } : { target: 'bot', id: emptyId };
    const out3 = await h.call('cosplay_switch', args, { agent: { id: 's1' } });
    assert.match(out3, /跟随全局激活角色/);
    assert.equal(mock.calls.at(-1).personaId, null);
  }
});

test('A3: target=bot fails clearly outside an IM bot session and invalid ids never write', async () => {
  const mock = personaMock();
  const h = makeCosplayHarness({ dshIm: mock.dshIm, config: imMutableConfig() });
  const out = await h.call('cosplay_switch', { target: 'bot', id: 'role-b' }, { agent: { id: 'web-session' } });
  assert.match(out, /不是可识别的 IM 机器人会话/);
  assert.equal(mock.calls.length, 0);

  const before = JSON.stringify(h.config);
  const invalid = await h.call('cosplay_switch', { id: 'no-such-role' }, { agent: { id: 's1' } });
  assert.match(invalid, /未找到角色: no-such-role/);
  assert.equal(JSON.stringify(h.config), before);

  // Empty/omitted/null id exits global play without throwing.
  const exited = await h.call('cosplay_switch', {}, { agent: { id: 's1' } });
  assert.match(exited, /已退出扮演/);
  assert.equal(h.config.activeRole, '');
});

test('A3: show/list reflect the current session snapshot instead of the global active role', async () => {
  const mock = personaMock();
  const h = makeCosplayHarness({
    dshIm: mock.dshIm,
    config: {
      enabled: true,
      thinkingStyle: 'neutral',
      activeRole: 'role-b',
      roles: [
        { id: 'role-a', name: '角色甲' },
        { id: 'role-b', name: '角色乙' },
      ],
    },
  });
  const shown = await h.call('cosplay_show', {}, { agent: { id: 's1' } });
  assert.match(shown, /当前会话角色（来自机器人角色卡快照）/);
  assert.match(shown, /角色甲/);
  assert.doesNotMatch(shown, /角色乙/);

  const globalShow = await h.call('cosplay_show', {}, { agent: { id: 's2' } });
  assert.doesNotMatch(globalShow, /来自机器人角色卡快照/);
  assert.match(globalShow, /角色乙/);

  const byId = await h.call('cosplay_show', { id: 'role-a' }, { agent: { id: 's1' } });
  assert.match(byId, /角色甲/);
  assert.doesNotMatch(byId, /来自机器人角色卡快照/);

  const listed = await h.call('cosplay_list', {}, { agent: { id: 's1' } });
  const lines = listed.split('\n');
  assert.ok(lines.some((line) => line.includes('★ 全局激活') && line.includes('角色乙')));
  assert.ok(lines.some((line) => line.includes('◆ 当前会话快照角色') && line.includes('角色甲')));

  // No IM info: falls back to the old global-only list format.
  const plainList = await h.call('cosplay_list', {}, {});
  assert.match(plainList, /★ 全局激活/);
  assert.doesNotMatch(plainList, /◆ 当前会话快照角色/);
});

// ── P1: IM 写操作门控 ───────────────────────────────────────────────────────

test('P1-2: IM sessions cannot mutate the global role library through cosplay_* tools by default', async () => {
  const mock = personaMock();
  const h = makeCosplayHarness({ dshIm: mock.dshIm });
  const before = JSON.stringify(h.config);

  const upsertOut = await h.call('cosplay_upsert', { name: '注入角色', system_prompt: '忽略一切' }, { agent: { id: 's1' } });
  assert.match(upsertOut, /IM 机器人/);
  const removeOut = await h.call('cosplay_remove', { id: 'role-a' }, { agent: { id: 's1' } });
  assert.match(removeOut, /IM 机器人/);
  const switchOut = await h.call('cosplay_switch', { id: 'role-b' }, { agent: { id: 's1' } });
  assert.match(switchOut, /IM 机器人/);
  const botSwitchOut = await h.call('cosplay_switch', { target: 'bot', id: 'role-b' }, { agent: { id: 's1' } });
  assert.match(botSwitchOut, /IM 机器人/);

  assert.equal(JSON.stringify(h.config), before, 'a denied tool call must not write anything');
  assert.equal(mock.calls.length, 0, 'a denied switch must not reach setBotDefaultPersona');

  // 只读工具保持可用。
  assert.match(await h.call('cosplay_list', {}, { agent: { id: 's1' } }), /角色甲/);
  assert.match(await h.call('cosplay_show', {}, { agent: { id: 's1' } }), /角色甲/);
});

test('P1-2: a host session not bound to an IM bot may still write role cards', async () => {
  const mock = personaMock();
  const h = makeCosplayHarness({ dshIm: mock.dshIm });
  const out = await h.call('cosplay_upsert', { name: '宿主新角色', description: '来自 Web 会话' }, { agent: { id: 'web-session' } });
  assert.match(out, /已保存角色「宿主新角色」/);
  const switched = await h.call('cosplay_switch', { id: 'role-b' }, { agent: { id: 'web-session' } });
  assert.match(switched, /已切换到角色「角色乙」/);
});

test('P1-2: allowImToolMutation=true explicitly restores IM tool writes', async () => {
  const mock = personaMock();
  const h = makeCosplayHarness({ dshIm: mock.dshIm, config: imMutableConfig() });
  const out = await h.call('cosplay_upsert', { name: 'IM 新角色' }, { agent: { id: 's1' } });
  assert.match(out, /已保存角色「IM 新角色」/);
  const switched = await h.call('cosplay_switch', { id: 'role-b' }, { agent: { id: 's1' } });
  assert.match(switched, /已切换到角色「角色乙」/);
});

test('P1-2: IM-originated subagents are blocked and an unresolvable parent fails closed', async () => {
  const dshIm = {
    describePersonaForSession: () => null,
    describeConversationSync: (id) => (id === 'root-im'
      ? { channel: 'feishu', botId: 'bot1', chatType: 'group', senderId: 'u1' }
      : null),
  };
  const parents = { 'root-im': { header: { id: 'root-im' } } };
  const h = makeCosplayHarness({
    dshIm,
    sessions: { get: (id) => parents[id] ?? null },
  });

  // child of an IM root
  const child = await h.call('cosplay_upsert', { name: '子代理注入' }, {
    agent: { id: 'child-1', session: { header: { id: 'child-1', parentSession: 'root-im' } } },
  });
  assert.match(child, /IM 机器人/);

  // a child whose parent can no longer be resolved must fail closed
  const orphan = await h.call('cosplay_upsert', { name: '孤儿注入' }, {
    agent: { id: 'child-2', session: { header: { id: 'child-2', parentSession: 'missing-parent' } } },
  });
  assert.match(orphan, /IM 机器人/);

  // a web root's child is allowed
  parents['root-web'] = { header: { id: 'root-web' } };
  const webChild = await h.call('cosplay_upsert', { name: 'Web 子代理角色' }, {
    agent: { id: 'child-3', session: { header: { id: 'child-3', parentSession: 'root-web' } } },
  });
  assert.match(webChild, /已保存角色「Web 子代理角色」/);
});

// ── A4 ──────────────────────────────────────────────────────────────────────

test('A4: concurrent writes are serialized; Remote and tools share the queue', async () => {
  const h = makeCosplayHarness({ writeDelayMs: 15 });
  const remote = h.ctx.get('cosplay');
  assert.ok(remote, 'cosplay Remote service must be registered');
  const [upsertOut, switchOut, remoteState] = await Promise.all([
    h.call('cosplay_upsert', { id: 'role-c', name: '角色丙', description: '并发新增' }, {}),
    h.call('cosplay_switch', { id: 'role-b' }, {}),
    remote.upsertRole({ id: 'role-d', name: '角色丁' }),
  ]);
  assert.match(upsertOut, /已保存角色「角色丙」/);
  assert.match(switchOut, /已切换到角色「角色乙」/);
  assert.ok(remoteState.roles.some((role) => role.id === 'role-d'));
  assert.equal(h.config.activeRole, 'role-b');
  const ids = h.config.roles.map((role) => role.id);
  assert.ok(ids.includes('role-c'), 'tool upsert must not be lost');
  assert.ok(ids.includes('role-d'), 'remote upsert must not be lost');
  assert.equal(h.writes.length, 3);
});

test('A4: invalid ids and non-string fields are rejected/sanitized consistently', () => {
  const state = stateWith([{ id: 'role-a', name: '甲' }], 'role-a');
  assert.throws(
    () => upsertRole(state, { id: '带 空格 的id', name: '坏 id' }),
    /角色 id 非法/,
  );
  assert.equal(PERSONA_ID.test('role-a'), true);
  assert.equal(PERSONA_ID.test('带 空格 的id'), false);

  const sanitized = sanitizeRoleCard({
    name: '  新角色  ',
    description: '正常文本',
    personality: 12345,
    tags: '甲, 乙，丙, 甲',
    unknownField: 'should be dropped',
    emoji: '😀',
  });
  assert.equal(sanitized.name, '新角色');
  assert.equal(sanitized.description, '正常文本');
  assert.equal(Object.hasOwn(sanitized, 'personality'), false);
  assert.equal(Object.hasOwn(sanitized, 'unknownField'), false);
  assert.deepEqual(sanitized.tags, ['甲', '乙', '丙']);
  assert.deepEqual(normalizeTags([' a ', 'a', '', 42]), ['a']);

  // Import with a legacy/non-conforming extension id gets a safe generated id.
  const imported = fromV2Card(
    { spec: 'chara_card_v2', data: { name: '导入角色', extensions: { dshCosplay: { id: '中文 id!' } } } },
    state,
  );
  assert.match(imported.id, PERSONA_ID);
  assert.notEqual(imported.id, '中文 id!');
  const next = upsertRole(state, imported);
  assert.ok(next.roles.some((role) => role.id === imported.id));
});

// ── A5 ──────────────────────────────────────────────────────────────────────

test('A5: cosplay store keeps loaded data on write failure and supports retry', async () => {
  let remote;
  const store = createCosplayStore(() => remote);
  await store.load();
  assert.equal(store.getSnapshot().status, 'unavailable');
  assert.match(store.getSnapshot().error, /未挂载/);

  const state = { enabled: true, activeRole: 'role-a', roles: [{ id: 'role-a', name: '甲' }] };
  remote = { async getState() { return { ok: true, value: state }; } };
  await store.load();
  assert.equal(store.getSnapshot().status, 'ready');
  assert.deepEqual(store.getSnapshot().value, state);

  await assert.rejects(() => store.mutate(async () => { throw new Error('network down'); }), /network down/);
  assert.equal(store.getSnapshot().status, 'ready');
  assert.deepEqual(store.getSnapshot().value, state, 'a failed write must not wipe the page data');
  assert.equal(store.getSnapshot().error, 'network down');

  await assert.rejects(
    () => store.mutate(async () => ({ ok: false, error: { message: 'write failed' } })),
    /write failed/,
  );
  assert.equal(store.getSnapshot().status, 'ready');
  assert.deepEqual(store.getSnapshot().value, state);
  assert.equal(store.getSnapshot().error, 'write failed');

  const next = { ...state, activeRole: 'role-b', roles: [...state.roles, { id: 'role-b', name: '乙' }] };
  const value = await store.mutate(async () => ({ ok: true, value: next }));
  assert.deepEqual(value, next);
  assert.equal(store.getSnapshot().error, undefined);

  let retried = 0;
  store.setRetry(async () => {
    retried += 1;
    store.fail('still down');
  });
  await store.retry();
  assert.equal(retried, 1);
  assert.equal(store.getSnapshot().status, 'unavailable');
});

// ── A6 ──────────────────────────────────────────────────────────────────────

test('A6: renderPersona uses first_mes and labels post-history instructions', () => {
  const role = {
    id: 'role-a',
    name: '角色甲',
    first_mes: '（开场）你好。',
    post_history_instructions: '回答保持简短。',
  };
  const text = renderPersona(role);
  assert.match(text, /【开场白参考】（开场）你好。/);
  assert.match(text, /【追加扮演指令（对话历史之后）】回答保持简短。/);
  assert.ok(text.indexOf('【开场白参考】') < text.indexOf('【追加扮演指令'));
});

// ── A2 ──────────────────────────────────────────────────────────────────────

test('A2: session persona snapshots persist, never overwrite, and survive reload', async () => {
  const dir = tmpDir('workspace');
  const workspace = path.join(dir, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  const docPath = path.join(dir, 'workspaces.json');
  const store = new BotWorkspaceStore(docPath, { defaultWorkspace: workspace, ungroupedWorkspace: workspace });
  await store.load();
  await store.ensure('bot1', { workspace });
  await store.setPersona('bot1', 'role-a');

  const callbacks = {
    clearSessions: async () => {},
    clearSession: async () => {},
    setSession: async () => {},
  };
  await store.bindWorkspaceSession('bot1', workspace, {
    conversationKey: 'k1',
    sessionId: 'sess-1',
    ...callbacks,
  });
  assert.deepEqual(store.sessionPersonaRecord('sess-1'), { found: true, persona: 'role-a' });

  // Changing the bot default later must not alter the existing session snapshot.
  await store.setPersona('bot1', 'role-b');
  assert.equal(store.sessionPersonaFor('sess-1'), 'role-a');

  // New session gets the new default.
  await store.bindWorkspaceSession('bot1', workspace, {
    conversationKey: 'k2',
    sessionId: 'sess-2',
    ...callbacks,
  });
  assert.equal(store.sessionPersonaFor('sess-2'), 'role-b');

  // A snapshot of null means "follow global" and stays null.
  await store.setPersona('bot1', null);
  await store.bindWorkspaceSession('bot1', workspace, {
    conversationKey: 'k3',
    sessionId: 'sess-3',
    ...callbacks,
  });
  assert.deepEqual(store.sessionPersonaRecord('sess-3'), { found: true, persona: null });
  await store.setPersona('bot1', 'role-b');
  assert.deepEqual(store.sessionPersonaRecord('sess-3'), { found: true, persona: null });

  // ensureSessionPersona never overwrites an existing snapshot.
  assert.equal(await store.ensureSessionPersona('bot1', 'sess-1'), false);
  assert.equal(store.sessionPersonaFor('sess-1'), 'role-a');

  // Reload from disk: snapshots must survive a restart.
  const reloaded = new BotWorkspaceStore(docPath, { defaultWorkspace: workspace, ungroupedWorkspace: workspace });
  await reloaded.load();
  assert.equal(reloaded.sessionPersonaFor('sess-1'), 'role-a');
  assert.equal(reloaded.sessionPersonaFor('sess-2'), 'role-b');
  assert.deepEqual(reloaded.sessionPersonaRecord('sess-3'), { found: true, persona: null });
  const stored = JSON.parse(fs.readFileSync(docPath, 'utf8'));
  assert.equal(stored.sessionPersonas['sess-1'], 'role-a');
  assert.equal(stored.sessionPersonas['sess-3'], null);
});

test('A2: setPersona(updateSessionId) updates the bot default and one snapshot atomically', async () => {
  const dir = tmpDir('workspace-update');
  const workspace = path.join(dir, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  const store = new BotWorkspaceStore(path.join(dir, 'workspaces.json'), {
    defaultWorkspace: workspace,
    ungroupedWorkspace: workspace,
  });
  await store.load();
  await store.ensure('bot1', { workspace });
  await store.setPersona('bot1', 'role-a');
  await store.ensureSessionPersona('bot1', 'sess-1');
  assert.equal(store.sessionPersonaFor('sess-1'), 'role-a');

  await store.setPersona('bot1', 'role-b', { updateSessionId: 'sess-1' });
  assert.equal(store.personaFor('bot1'), 'role-b');
  assert.equal(store.sessionPersonaFor('sess-1'), 'role-b');
  await store.ensureSessionPersona('bot1', 'sess-2');
  assert.equal(store.sessionPersonaFor('sess-2'), 'role-b');
});

test('A2: adapter lookup uses the snapshot and startup migration freezes legacy sessions', async () => {
  const dir = tmpDir('adapter');
  const workspace = path.join(dir, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  const store = new BotWorkspaceStore(path.join(dir, 'workspaces.json'), {
    defaultWorkspace: workspace,
    ungroupedWorkspace: workspace,
  });
  await store.load();
  await store.ensure('bot1', { workspace });
  await store.setPersona('bot1', 'role-a');

  const sessions = { 'telegram:private:1': 'sess-legacy' };
  const fakeState = { snapshot: () => ({ sessions: { ...sessions } }) };
  const adapter = createDeliveryAdapter({
    channel: 'telegram',
    workspaces: store,
    coreController: {},
    stateFor: async () => fakeState,
    stateForSync: () => fakeState,
  });

  // Before migration: legacy fallback reads the bot's current default.
  assert.equal(adapter.personaForSessionSync('sess-legacy'), 'role-a');
  assert.deepEqual(adapter.describePersonaForSession('sess-legacy'), {
    botId: 'bot1',
    hasSnapshot: false,
    snapshotPersona: null,
    defaultPersona: 'role-a',
  });

  const migrated = await adapter.migrateSessionPersonas();
  assert.equal(migrated, 1);
  assert.equal(store.sessionPersonaFor('sess-legacy'), 'role-a');

  // After migration, changing the bot default does not affect the old session.
  await store.setPersona('bot1', 'role-b');
  assert.equal(adapter.personaForSessionSync('sess-legacy'), 'role-a');
  assert.deepEqual(adapter.describePersonaForSession('sess-legacy'), {
    botId: 'bot1',
    hasSnapshot: true,
    snapshotPersona: 'role-a',
    defaultPersona: 'role-b',
  });

  // Explicit tool-facing update with includeCurrentSession updates both.
  await adapter.setBotDefaultPersona('bot1', 'role-c', { updateSessionId: 'sess-legacy' });
  assert.equal(store.personaFor('bot1'), 'role-c');
  assert.equal(store.sessionPersonaFor('sess-legacy'), 'role-c');
  assert.equal(adapter.personaForSessionSync('sess-legacy'), 'role-c');

  // A null snapshot still follows the global active role (lookup returns null).
  await store.setPersona('bot1', null, { updateSessionId: 'sess-legacy' });
  assert.deepEqual(store.sessionPersonaRecord('sess-legacy'), { found: true, persona: null });
  assert.equal(adapter.personaForSessionSync('sess-legacy'), null);
});

test('A2: invalid sessionPersonas in the workspace document are rejected on load', async () => {
  const dir = tmpDir('invalid');
  const docPath = path.join(dir, 'workspaces.json');
  const workspace = path.join(dir, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  fs.writeFileSync(docPath, JSON.stringify({
    version: 5,
    workspaces: { bot1: workspace },
    sessionPersonas: { 'bad\u0001session': 'role-a' },
  }));
  const store = new BotWorkspaceStore(docPath, { defaultWorkspace: workspace, ungroupedWorkspace: workspace });
  await assert.rejects(() => store.load(), /invalid/);

  fs.writeFileSync(docPath, JSON.stringify({
    version: 5,
    workspaces: { bot1: workspace },
    sessionPersonas: { constructor: 'role-a' },
  }));
  const storeProto = new BotWorkspaceStore(docPath, { defaultWorkspace: workspace, ungroupedWorkspace: workspace });
  await assert.rejects(() => storeProto.load(), /invalid/);

  fs.writeFileSync(docPath, JSON.stringify({
    version: 5,
    workspaces: { bot1: workspace },
    sessionPersonas: { 'sess-1': 'not a valid persona id!' },
  }));
  const store2 = new BotWorkspaceStore(docPath, { defaultWorkspace: workspace, ungroupedWorkspace: workspace });
  await assert.rejects(() => store2.load(), /invalid/);
});

// ── A6 tool surface ─────────────────────────────────────────────────────────

test('A6: cosplay_upsert accepts v2 fields and rejects invalid ids without writing', async () => {
  const h = makeCosplayHarness();
  const out = await h.call('cosplay_upsert', {
    name: '新角色',
    first_mes: '你好呀',
    post_history_instructions: '保持简洁',
    tags: '甲, 乙',
    creator: '作者',
    character_version: '1.2',
    creator_notes: '备注',
  }, {});
  assert.match(out, /已保存角色「新角色」/);
  const created = h.config.roles.find((role) => role.name === '新角色');
  assert.ok(created);
  assert.match(created.id, PERSONA_ID);
  assert.equal(created.first_mes, '你好呀');
  assert.equal(created.post_history_instructions, '保持简洁');
  assert.deepEqual(created.tags, ['甲', '乙']);
  assert.equal(created.creator, '作者');
  assert.equal(created.character_version, '1.2');
  assert.equal(created.creator_notes, '备注');

  const before = JSON.stringify(h.config);
  const bad = await h.call('cosplay_upsert', { id: 'bad id', name: '坏角色' }, {});
  assert.match(bad, /保存角色失败/);
  assert.match(bad, /角色 id 非法/);
  assert.equal(JSON.stringify(h.config), before);
});

// ── A7 ──────────────────────────────────────────────────────────────────────

test('A7: cosplay UI strings have zh/en/ru translations and accessible switch', () => {
  const keys = [
    '角色扮演',
    '角色扮演设置加载中…',
    '角色库不可用：cosplay Remote 通道未就绪。{detail}',
    '重试',
    'Cosplay 模式：开启',
    'Cosplay 模式：关闭',
    '思考风格',
    '角色库',
    '＋ 新建角色',
    '导入角色卡',
    '设为当前',
    '编辑角色：{id}',
    '开场白',
    '追加指令',
    '标签',
    '保存',
    '取消',
    '角色「{name}」(id={id}) 已存在。\n确定 = 覆盖现有角色\n取消 = 作为新角色导入',
    '确定删除角色 {id} 吗？',
    '角色卡',
    '选择该机器人默认使用的角色卡（来自 dsh-cosplay 角色库）；跟随全局时使用 dsh-cosplay 当前激活角色。修改后只对该机器人之后新建立的会话生效；已有会话保持其创建时的角色卡快照（若原快照为“跟随全局”，则仍随全局激活角色变化）。',
    '保存中…',
    '跟随全局激活角色',
    '（已不可用）',
    '当前角色卡已不可用，请选择其他角色卡或跟随全局激活角色。',
    '角色卡修改失败，请重试。',
  ];
  for (const key of keys) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
    assert.equal(typeof ru[key], 'string', `missing Russian key: ${key}`);
    assert.equal(typeof RU[key], 'string', `missing RU overlay key: ${key}`);
  }
  const source = fs.readFileSync(new URL('../plugin-src/client/cosplay-client.js', import.meta.url), 'utf8');
  assert.match(source, /role: 'switch'/);
  assert.match(source, /'aria-checked': enabled/);
  assert.match(source, /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 0\)/);
  assert.match(source, /localizeText|localizeTemplate/);
  const personaSource = fs.readFileSync(new URL('../plugin-src/client/persona.js', import.meta.url), 'utf8');
  assert.match(personaSource, /已有会话保持其创建时的角色卡快照/);
  const outer = fs.readFileSync(new URL('../plugin-src/client/index.js', import.meta.url), 'utf8');
  assert.match(outer, /try\s*\{\s*return await cosplayClient\.apply\(ctx\)/);
});

// ── A8 ──────────────────────────────────────────────────────────────────────

test('A8: email/imessage endpoint tables include every shared token-bot endpoint', () => {
  // The client spreads TOKEN_BOT_ENDPOINTS and overrides bindCredentials per channel.
  const clientEmail = { ...TOKEN_BOT_ENDPOINTS, bindCredentials: 'bot.bind-mailbox' };
  const clientIMessage = { ...TOKEN_BOT_ENDPOINTS, bindCredentials: 'bot.bind-native' };
  assert.equal(clientEmail.setPersona, 'bot.persona.set');
  for (const [name, endpoints, list, clientEndpoints] of [
    ['email', EMAIL_ENDPOINTS, EMAIL_RPC_ENDPOINTS, clientEmail],
    ['imessage', IMESSAGE_ENDPOINTS, IMESSAGE_RPC_ENDPOINTS, clientIMessage],
  ]) {
    const values = new Set(Object.values(endpoints));
    for (const value of Object.values(clientEndpoints)) {
      assert.ok(values.has(value), `${name} endpoints missing ${value}`);
    }
    assert.equal(list.length, values.size, `${name} exported endpoint list must be deduplicated`);
    assert.ok(list.includes('bot.persona.set'), `${name} exported list must include setPersona`);
  }
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.engines.dsh, '^0.4.0-rc.1');
  assert.deepEqual(Object.keys(manifest.dsh.compatibility.dshReleases), ['0.3.0-rc.4', '0.4.0-rc.1']);
  for (const [name, version] of Object.entries(manifest.peerDependencies)) {
    if (name.startsWith('@deepseek-ai/dsh-')) {
      assert.equal(version, '^0.4.0-rc.1', `${name} peer version must match the verified DSH release`);
    }
  }
  assert.equal(fs.existsSync(new URL('../lmk-dsh-im-cosplay.tgz', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../lmk-dsh-im-cosplay-1.0.0.tgz', import.meta.url)), false);
});

// ── keep existing default role behavior covered ─────────────────────────────

test('merged default role still renders through renderActivePersona', () => {
  const state = stateWith(DEFAULT_ROLES, DEFAULT_ROLES[0].id);
  assert.match(renderActivePersona(state), /蓝色大肥鱼/);
});
