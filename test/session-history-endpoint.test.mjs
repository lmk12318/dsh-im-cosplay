import test from 'node:test';
import assert from 'node:assert/strict';

import { modernHarnessApi } from '../plugin-src/host/modern-harness-api.mjs';

const SESSION_ID = 'session-history-endpoint-test';

function entry(seq, text) {
  return { type: 'event', event: { type: 'assistant/message', seq, time: seq, data: { message: { content: [{ type: 'text', text }] } } } };
}

function createHostStub() {
  const invokes = [];
  const streams = [];
  const ctx = {
    typertGateway: {
      invoke: async (request) => {
        invokes.push(request);
        if (request.namespace === 'session' && request.method === 'events') {
          return {
            records: [entry(4, 'paged reply')],
            hasMore: false,
            cursor: request.args.request.throughSeq ?? 5,
          };
        }
        // Emulate DSH >= 0.3.0-rc.4: the legacy session/page endpoint is gone.
        const error = new Error('no active Remote method exports this endpoint');
        error.failure = {
          code: 'gateway/invocation-unavailable',
          message: error.message,
          details: { endpoint: `${request.namespace}/${request.method}` },
        };
        throw error;
      },
      stream: async (request) => {
        streams.push(request);
        if (request.namespace !== 'session' || request.method !== 'follow') {
          throw new Error(`unexpected stream ${request.namespace}/${request.method}`);
        }
        return (async function* () {
          yield {
            type: 'snapshot',
            header: { id: SESSION_ID, cwd: '/tmp' },
            cursor: 5,
            records: [entry(2, 'snapshot reply')],
            hasMore: false,
            projections: { asOfSeq: 5, values: {} },
          };
        })();
      },
    },
  };
  return { ctx, invokes, streams };
}

test('sessions.history uses session/events once a cursor is cached, never removed session/page', async () => {
  const { ctx, invokes, streams } = createHostStub();
  const api = modernHarnessApi(ctx);

  // First read has no cursor and is served from the session/follow snapshot.
  const first = await api.sessions.history({ rpcId: 'r1', payload: { sessionId: SESSION_ID, maxMessages: 5 } });
  assert.equal(first.result.ok, true);
  assert.equal(first.result.value.events.length, 1);
  assert.equal(streams.length, 1);
  assert.deepEqual(streams[0], {
    namespace: 'session',
    method: 'follow',
    args: { request: { address: { kind: 'session', sessionId: SESSION_ID }, maxMessages: 5 } },
    signal: streams[0].signal,
  });
  assert.equal(invokes.length, 0, 'snapshot path should not call a unary endpoint');

  // Subsequent reads page through session/events, not the removed session/page.
  const second = await api.sessions.history({ rpcId: 'r2', payload: { sessionId: SESSION_ID, maxMessages: 10 } });
  assert.equal(second.result.ok, true);
  assert.equal(second.result.value.events.length, 1);
  assert.equal(invokes.length, 1);
  assert.equal(`${invokes[0].namespace}/${invokes[0].method}`, 'session/events');
  assert.deepEqual(invokes[0].args.request, {
    address: { kind: 'session', sessionId: SESSION_ID },
    throughSeq: 5,
    maxMessages: 10,
  });
});

test('sessions.history forwards beforeSeq pagination to session/events', async () => {
  const { ctx, invokes } = createHostStub();
  const api = modernHarnessApi(ctx);

  const page = await api.sessions.history({
    rpcId: 'r3',
    payload: { sessionId: SESSION_ID, maxMessages: 20, beforeSeq: 12 },
  });
  assert.equal(page.result.ok, true);
  assert.deepEqual(invokes.map((request) => `${request.namespace}/${request.method}`), ['session/events']);
  assert.deepEqual(invokes[0].args.request, {
    address: { kind: 'session', sessionId: SESSION_ID },
    throughSeq: 5,
    maxMessages: 20,
    beforeSeq: 12,
  });
});
