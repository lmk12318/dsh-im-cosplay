import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_ROLES,
  normalizeState,
  renderActivePersona,
  upsertRole,
  setActiveRole,
} from '../plugin-src/host/cosplay/store.js';

function stateWith(roles, activeRole = null) {
  return normalizeState({ enabled: true, thinkingStyle: 'neutral', activeRole, roles });
}

test('global active role renders when no per-session override exists', () => {
  const state = stateWith([
    { id: 'role-a', name: '角色甲' },
    { id: 'role-b', name: '角色乙' },
  ], 'role-a');
  const persona = renderActivePersona(state);
  assert.match(persona, /角色甲/);
  assert.doesNotMatch(persona, /角色乙/);
});

test('per-session override wins over the global active role', () => {
  const state = stateWith([
    { id: 'role-a', name: '角色甲' },
    { id: 'role-b', name: '角色乙' },
  ], 'role-a');
  const persona = renderActivePersona(state, 'role-b');
  assert.match(persona, /角色乙/);
  assert.doesNotMatch(persona, /角色甲/);
});

test('missing per-session override falls back to the global active role', () => {
  const state = stateWith([
    { id: 'role-a', name: '角色甲' },
    { id: 'role-b', name: '角色乙' },
  ], 'role-a');
  assert.match(renderActivePersona(state, 'role-missing'), /角色甲/);
});

test('disabled cosplay renders an empty persona even with an override', () => {
  const state = { ...stateWith(DEFAULT_ROLES, DEFAULT_ROLES[0].id), enabled: false };
  assert.equal(renderActivePersona(state, DEFAULT_ROLES[0].id), '');
});

test('merged role library keeps the default role and supports switching', () => {
  let state = normalizeState({ enabled: true, thinkingStyle: 'neutral', activeRole: null, roles: DEFAULT_ROLES });
  assert.equal(state.roles.length, 1);
  assert.equal(state.roles[0].id, 'blue-fat-whale');

  state = upsertRole(state, { id: 'role-merged', name: '合并角色', description: '来自并入的 cosplay 源码' });
  state = setActiveRole(state, 'role-merged');
  assert.equal(state.activeRole, 'role-merged');
  assert.match(renderActivePersona(state), /合并角色/);
});
