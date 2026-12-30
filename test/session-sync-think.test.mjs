import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSessionSyncCoordinator,
  sessionSyncModelText,
} from '../plugin-src/host/session-sync-coordinator.mjs';

test('session sync strips model thinking before delivering the answer', async () => {
  const delivered = [];
  const coordinator = createSessionSyncCoordinator({
    deliveryService: {
      async listSessionSyncTargets() {
        return [{ botId: 'bot-1', targetId: 'target-1', channel: 'weixin' }];
      },
      async sendSessionSyncText(botId, targetId, sessionId, text) {
        delivered.push({ botId, targetId, sessionId, text });
        return { sent: true };
      },
      async deliverSessionText() {
        throw new Error('the target path must be used');
      },
    },
    loadSettings: async () => ({ mirrorUserInput: true, deliverModelAnswers: true }),
    logger: { warn() {} },
  });

  await coordinator.enqueue('session-sync-think', {
    type: 'turn/start',
    data: { turn: 1 },
  });
  await coordinator.enqueue('session-sync-think', {
    type: 'user/message',
    surfaceOp: 'append',
    data: {
      content: [{ type: 'text', text: '<think>用户字面</think>' }],
      source: { kind: 'user', rpcId: 'r1' },
    },
  });
  await coordinator.enqueue('session-sync-think', {
    type: 'assistant/message',
    surfaceOp: 'append',
    data: {
      turn: 1,
      step: 1,
      message: {
        content: [{ type: 'text', text: '<think>内部思考</think>最终答案' }],
      },
    },
  });
  await coordinator.enqueue('session-sync-think', {
    type: 'turn/end',
    data: { turn: 1, reason: 'completed' },
  });
  await coordinator.whenIdle();
  coordinator.close();

  assert.equal(delivered.length, 2);
  // The user-input mirror keeps its literal text; only the model answer path strips.
  assert.match(delivered[0].text, /<think>用户字面<\/think>/u);
  assert.match(delivered[1].text, /最终答案/u);
  assert.doesNotMatch(delivered[1].text, /<think>|内部思考/u);
});

test('only the model-answer helper strips think', () => {
  assert.equal(sessionSyncModelText('<think>内部思考</think>最终答案'), '最终答案');
  assert.equal(sessionSyncModelText('普通同步文本'), '普通同步文本');
});
