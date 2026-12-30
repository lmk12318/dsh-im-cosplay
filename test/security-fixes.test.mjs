import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import {
  accessDeniedNotice,
  evaluateInboundAccess,
  WORKSPACE_PATH_PERMISSION_DENIED_MESSAGE,
} from '../src/channels/shared/inbound-access.mjs';
import { isWorkspaceSwitchCommand } from '../src/channels/shared/command-permission.mjs';
import { createDeliveryHttpHandler } from '../plugin-src/host/delivery-http.mjs';
import { DEFAULT_ROLES, nextId, upsertRole, MAX_ROLES } from '../plugin-src/host/cosplay/store.js';

function makePolicy({ privileged = [], policy = null } = {}) {
  const owners = new Set(privileged);
  return {
    botId: 'bot1',
    getSettings: () => policy,
    isPrivileged: (senderIds, conversationType) => (
      ['direct', 'group'].includes(conversationType)
        && (Array.isArray(senderIds) ? senderIds : [senderIds])
          .some((id) => owners.has(id))
    ),
  };
}

const OPEN_POLICY = {
  direct: {
    mode: 'open',
    open: { defaultCanExecuteCommands: true, commandPermissionOverrides: [] },
    allowlist: { users: [] },
  },
  group: {
    mode: 'open',
    open: { defaultCanExecuteCommands: true, commandPermissionOverrides: [] },
    allowlist: { users: [] },
  },
};

test('P1-1: workspace switch commands are gated to privileged senders', () => {
  const policy = makePolicy({ privileged: ['owner'], policy: OPEN_POLICY });
  assert.equal(isWorkspaceSwitchCommand('/workspace /etc'), true);
  assert.equal(isWorkspaceSwitchCommand('/ws /srv/data'), true);
  assert.equal(isWorkspaceSwitchCommand('/conv /etc'), true);
  assert.equal(isWorkspaceSwitchCommand('/workspace 2'), true);
  assert.equal(isWorkspaceSwitchCommand('/conv 3'), true);
  assert.equal(isWorkspaceSwitchCommand('/conv clear'), false);
  assert.equal(isWorkspaceSwitchCommand('/conv --default'), false);
  assert.equal(isWorkspaceSwitchCommand('/ws'), false);
  assert.equal(isWorkspaceSwitchCommand('/workspacelist'), false);

  const blocked = evaluateInboundAccess(policy, {
    conversationType: 'group', senderIds: ['member'], text: '/workspace /etc',
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'workspace-path-not-allowed');
  assert.match(accessDeniedNotice(blocked), /管理操作/);

  const allowed = evaluateInboundAccess(policy, {
    conversationType: 'group', senderIds: ['owner'], text: '/workspace /etc',
  });
  assert.equal(allowed.allowed, true);

  // Ordinary commands and listing stay usable under the open policy.
  assert.equal(evaluateInboundAccess(policy, {
    conversationType: 'group', senderIds: ['member'], text: '/ws',
  }).allowed, true);
  assert.equal(evaluateInboundAccess(policy, {
    conversationType: 'group', senderIds: ['member'], text: '/workspace 2',
  }).allowed, false);
  assert.equal(evaluateInboundAccess(policy, {
    conversationType: 'group', senderIds: ['owner'], text: '/workspace 2',
  }).allowed, true);
  assert.equal(evaluateInboundAccess(policy, {
    conversationType: 'group', senderIds: ['member'], text: '/conv clear',
  }).allowed, true);
});

test('P2-4: a missing access policy provider fails closed', () => {
  const decision = evaluateInboundAccess(null, { conversationType: 'direct', senderIds: ['u1'] });
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, 'policy-unavailable');
});

test('P2-3: loopback authority restricts the delivery HTTP route', async () => {
  const makeRequest = (headers, method = 'POST') => Object.assign(new EventEmitter(), {
    method,
    headers,
    destroy() {},
  });
  const makeResponse = () => {
    const res = Object.assign(new EventEmitter(), {
      status: null, body: null, destroyed: false, writableEnded: false,
      writeHead(status) { this.status = status; },
      end(body) { this.body = body; this.writableEnded = true; },
    });
    return res;
  };
  const service = Object.fromEntries([
    'send', 'listTargets', 'listSuggestions', 'createTarget', 'updateTarget', 'deleteTarget',
  ].map((method) => [method, async () => ({ ok: true, value: { sent: true } })]));

  const loopbackHandler = createDeliveryHttpHandler(service, { authority: 'loopback' });
  const lanReq = makeRequest({ host: '192.168.1.100:3080', 'content-type': 'application/json' });
  const lanRes = makeResponse();
  await loopbackHandler(lanReq, lanRes);
  assert.equal(lanRes.status, 403);
  assert.equal(lanReq.listenerCount('data'), 0, 'a rejected request must not be read');

  const localReq = makeRequest({ host: '127.0.0.1:3080', 'content-type': 'application/json' });
  const localRes = makeResponse();
  await loopbackHandler(localReq, localRes);
  assert.equal(localRes.status, 500, 'loopback request reaches the delivery handler');
});

test('P3-5/P3-6: role library caps count and nextId avoids collisions', () => {
  assert.equal(MAX_ROLES, 200);
  assert.throws(
    () => upsertRole({ enabled: true, thinkingStyle: 'neutral', activeRole: null,
      roles: Array.from({ length: MAX_ROLES }, (_, i) => ({ id: `r-${i}`, name: `R${i}` })) },
    { name: 'extra' }),
    /最多容纳/,
  );
  const collided = nextId({ roles: [...DEFAULT_ROLES, { id: 'foo', name: 'Foo' }] }, 'Foo');
  assert.notEqual(collided, 'foo');
  assert.match(collided, /^foo-[a-z0-9]+$/u);
});
