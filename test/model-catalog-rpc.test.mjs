import test from 'node:test';
import assert from 'node:assert/strict';

import { modernHarnessApi } from '../plugin-src/host/modern-harness-api.mjs';

test('llm.models reads the DSH 0.3 models.catalog endpoint', async () => {
  const calls = [];
  const catalog = {
    default: { provider: 'deepseek-account', model: 'deepseek-chat' },
    routableProviders: ['deepseek-account'],
    groups: [{
      id: 'deepseek-account',
      name: 'DeepSeek',
      models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }],
    }],
    failures: [],
  };
  const ctx = {
    typertGateway: {
      invoke: async (request) => {
        calls.push(request);
        if (request.namespace !== 'models' || request.method !== 'catalog') {
          const error = new Error('gateway/method-unavailable');
          error.failure = { code: 'gateway/method-unavailable', message: error.message, details: {} };
          throw error;
        }
        return catalog;
      },
      stream: async () => { throw new Error('unused in this test'); },
    },
  };
  const api = modernHarnessApi(ctx);
  const response = await api.llm.models({ rpcId: 'test-rpc' });
  assert.deepEqual(calls.map((request) => `${request.namespace}/${request.method}`), ['models/catalog']);
  assert.equal(response.result.ok, true);
  assert.deepEqual(response.result.value, { groups: catalog.groups, failures: catalog.failures });
});
