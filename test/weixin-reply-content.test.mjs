import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { splitWeixinText, stripThinkBlocks } from '../src/channels/weixin/weixin-api.mjs';
import {
  weixinDeferredReplyText,
  weixinReplyDelivery,
  weixinVisibleReplyText,
  WeixinHarnessBridge,
} from '../src/channels/weixin/weixin-bridge.mjs';
import { ImagePromptError } from '../src/channels/shared/image-prompt.mjs';
import { askInWorkspaceSession } from '../src/channels/shared/workspace-session.mjs';
import { outboundArtifactRegistry } from '../src/channels/shared/semantic/artifact.mjs';

test('stripThinkBlocks removes only paired <think> blocks, including case and attributes', () => {
  assert.equal(stripThinkBlocks('<think>plan</think>\n\n最终答案'), '最终答案');
  assert.equal(stripThinkBlocks('前言<think>a</think>后记'), '前言后记');
  assert.equal(stripThinkBlocks('<THINK mode="fast">A</THINK>中间<think>B</think>结尾'), '中间结尾');
  assert.equal(stripThinkBlocks('<think>only</think>'), '');
});

test('stripThinkBlocks keeps code, <thinking>, and ordinary mentions of <think> intact', () => {
  const fenced = '示例：\n```html\n<think>literal</think>\n```\n正文';
  assert.equal(stripThinkBlocks(fenced), fenced);
  const inline = '说明：`<think>literal</think>` 是示例';
  assert.equal(stripThinkBlocks(inline), inline);
  assert.equal(
    stripThinkBlocks('<thinking>not a think block</thinking>'),
    '<thinking>not a think block</thinking>',
  );
  assert.equal(
    stripThinkBlocks('普通句子提到 <think> 标签但并未闭合。'),
    '普通句子提到 <think> 标签但并未闭合。',
  );
});

test('stripThinkBlocks handles unclosed <think> conservatively', () => {
  assert.equal(stripThinkBlocks('   \n<think>still thinking to the end'), '');
  assert.equal(stripThinkBlocks('最终答案 <think>正文里的未闭合标签'), '最终答案 <think>正文里的未闭合标签');
  assert.equal(stripThinkBlocks(''), '');
  assert.equal(stripThinkBlocks('   '), '   ');
  // Leading paired block followed by an unclosed marker is intentionally
  // treated as "nothing visible remains": the unclosed block starts at the
  // beginning of the remaining text and is discarded to the end.
  assert.equal(stripThinkBlocks('<think>a</think><think>b'), '');
});

test('weixinReplyDelivery keeps narration, removes think, and handles think-only replies', () => {
  assert.equal(weixinVisibleReplyText('<think>x</think>\n\n答案'), '答案');
  assert.deepEqual(weixinReplyDelivery('<think>x</think>\n\n答案'), { text: '答案', sendText: true });
  const narrated = '（指尖在箜篌弦上轻拢）公子要的画，梦璃记下了。\n<think>内部思考</think>\n最终答案';
  assert.deepEqual(weixinReplyDelivery(narrated), {
    text: '（指尖在箜篌弦上轻拢）公子要的画，梦璃记下了。\n\n最终答案',
    sendText: true,
  });
  assert.deepEqual(weixinDeferredReplyText({
    found: true,
    turn: 1,
    text: narrated,
    reason: 'completed',
  }), '（指尖在箜篌弦上轻拢）公子要的画，梦璃记下了。\n\n最终答案');
  assert.deepEqual(
    weixinReplyDelivery('<think>only thinking</think>', { hasArtifacts: true }),
    { text: '', sendText: false },
  );
  assert.deepEqual(
    weixinReplyDelivery('<think>only thinking</think>', { hasArtifacts: false }),
    { text: '模型只返回了思考内容，没有可发送的最终答复。', sendText: true },
  );
  assert.deepEqual(
    weixinReplyDelivery('', { hasArtifacts: true }),
    { text: '结果文件已生成。', sendText: true },
  );
  assert.deepEqual(
    weixinReplyDelivery('   ', { hasArtifacts: false }),
    { text: '模型只返回了思考内容，没有可发送的最终答复。', sendText: true },
  );
});

function createBridge({ sessionId, ask }) {
  const sentTexts = [];
  const sentImages = [];
  const seen = new Set();
  const state = {
    hasSeen: (id) => seen.has(id),
    markSeen: async (id) => { seen.add(id); },
    contextTokenFor: () => 'ctx-1',
    rememberContextToken: async () => {},
    rememberOutboundMessage: async () => {},
    sessionFor: (key) => (key === 'p2p:user-1' ? sessionId : null),
    setSession: async () => {},
    clearSession: async () => {},
    ensureSessionRing: async () => ({}),
    appendRing: async () => {},
    takePendingTitle: async () => null,
    recentOutboundTextFor: () => null,
    deferredEntries: async () => [],
    putDeferred: async () => {},
    patchDeferred: async () => {},
    removeDeferred: async () => {},
  };
  const api = {
    inboundImages: () => [],
    inboundFiles: () => [],
    async sendText({ text }) {
      sentTexts.push(text);
      return { providerMessageIds: [`text-${sentTexts.length}`] };
    },
    async sendImage({ file }) {
      sentImages.push(file);
      return { providerMessageIds: [`image-${sentImages.length}`] };
    },
  };
  const harness = {
    canChooseSessionId: true,
    currentReplyContent: () => ({ narration: true, tools: true, thinking: true }),
    currentBusyMessageMode: () => 'queue',
    ensureRunning: async () => true,
    createSession: async () => sessionId,
    workspaceSession: () => ({
      sessionExists: async () => true,
      ask,
    }),
  };
  const logger = { warn() {}, error() {}, info() {}, debug() {} };
  const bridge = new WeixinHarnessBridge({
    api,
    baseUrl: 'https://ilinkai.weixin.qq.com',
    token: 'test-token',
    ownerUserId: 'user-1',
    harness,
    state,
    logger,
  });
  return { bridge, sentTexts, sentImages };
}

function textMessage(messageId, text) {
  return {
    message_id: messageId,
    from_user_id: 'user-1',
    message_type: 1,
    context_token: 'ctx-1',
    item_list: [{ type: 1, text_item: { text } }],
  };
}

test('Weixin main reply keeps narration and final answer, removes think, and never forces finalAnswerOnly', async () => {
  let captured;
  const { bridge, sentTexts } = createBridge({
    sessionId: 'session-narration-answer',
    ask: async (_prompt, options) => {
      captured = options;
      return '（指尖在箜篌弦上轻拢）公子要的画，梦璃记下了。\n<think>内部思考</think>\n最终答案';
    },
  });
  try {
    await bridge.accept(textMessage('msg-narration-1', '你好'));
    assert.notEqual(captured.finalAnswerOnly, true);
    assert.equal(captured.replyContent.narration, true);
    assert.equal(sentTexts.length, 1);
    assert.match(sentTexts[0], /梦璃记下了/u);
    assert.match(sentTexts[0], /最终答案/u);
    assert.doesNotMatch(sentTexts[0], /<think>|内部思考/u);
  } finally {
    await bridge.close();
  }
});

test('Weixin text splitting has no fixed segment cap', () => {
  assert.equal(splitWeixinText('x'.repeat(1_800 * 12), 1_800).length, 12);
  const fallback = splitWeixinText('x'.repeat(2_000), 0);
  assert.equal(fallback.length, 2);
  assert.ok(fallback.every((chunk) => chunk.length > 0));
  assert.deepEqual(splitWeixinText('abc', -1), ['abc']);
  assert.deepEqual(splitWeixinText('abc', Number.NaN), ['abc']);
  assert.deepEqual(splitWeixinText('abc', Number.POSITIVE_INFINITY), ['abc']);
  assert.deepEqual(splitWeixinText('abc', Number.NEGATIVE_INFINITY), ['abc']);
  assert.deepEqual(splitWeixinText('abc', 1.5), ['abc']);
  assert.deepEqual(splitWeixinText('abc', Number.MAX_SAFE_INTEGER), ['abc']);
  assert.deepEqual(splitWeixinText('abc', '1800'), ['abc']);
});

test('Weixin help and error replies are not stripped', async () => {
  const help = createBridge({
    sessionId: 'session-help-1',
    ask: async () => 'unused',
  });
  try {
    await help.bridge.accept(textMessage('msg-help-1', '/help'));
    assert.equal(help.sentTexts.length, 1);
    assert.match(help.sentTexts[0], /^微信已连接 DeepSeek Harness。/u);
    assert.match(help.sentTexts[0], /\/help  显示本帮助/u);
  } finally {
    await help.bridge.close();
  }

  const failure = createBridge({
    sessionId: 'session-error-1',
    ask: async () => {
      throw new ImagePromptError(
        'image-failed',
        'image failed',
        '<think>错误提示原样</think>请重试',
      );
    },
  });
  try {
    await failure.bridge.accept(textMessage('msg-error-1', '请处理这张图片'));
    assert.equal(failure.sentTexts.length, 1);
    assert.ok(failure.sentTexts[0].startsWith('<think>错误提示原样</think>请重试'));
    assert.match(failure.sentTexts[0], /错误码：INPUT_INVALID/u);
  } finally {
    await failure.bridge.close();
  }
});

test('Weixin think-only reply with an image still delivers the image and skips empty text', async () => {
  const sessionId = 'session-think-image';
  const dir = await mkdtemp(join(tmpdir(), 'weixin-reply-test-'));
  const promptRpcId = 'prompt-think-image';
  let releaseConsumer;
  try {
    await writeFile(join(dir, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    releaseConsumer = outboundArtifactRegistry.openConsumer(sessionId, promptRpcId);
    const artifactSession = {
      id: sessionId,
      header: { id: sessionId, cwd: dir },
      events: [{ type: 'turn/start', data: { turn: 1 } }],
    };
    outboundArtifactRegistry.observeClaimedMessage(
      artifactSession,
      { source: { rpcId: promptRpcId } },
      1,
    );
    const artifact = await outboundArtifactRegistry.stage(
      { path: 'pic.png' },
      { agent: { session: artifactSession } },
    );
    outboundArtifactRegistry.commit(artifact);

    const { bridge, sentTexts, sentImages } = createBridge({
      sessionId,
      ask: async (_prompt, options) => {
        await options.onArtifact(artifact);
        return '<think>只有思考，没有正文</think>';
      },
    });
    try {
      await bridge.accept(textMessage('msg-think-image-1', '生成一张图片'));
      assert.deepEqual(sentTexts, [], 'think-only reply must not send an empty text message');
      assert.equal(sentImages.length, 1);
      assert.equal(sentImages[0].fileName, 'pic.png');
      assert.equal(sentImages[0].mediaType, 'image/png');
    } finally {
      await bridge.close();
    }
  } finally {
    releaseConsumer?.();
    await rm(dir, { recursive: true, force: true });
  }
});

test('workspace-session keeps explicit finalAnswerOnly:true when replyContent defaults to all-on', async () => {
  let captured;
  const sessionId = 'session-explicit-final';
  const harness = {
    canChooseSessionId: true,
    currentReplyContent: () => ({ narration: true, tools: true, thinking: true }),
    workspaceSession: () => ({
      sessionExists: async () => true,
      ask: async (_prompt, options) => {
        captured = options;
        return 'final answer';
      },
    }),
  };
  const state = { sessionFor: () => sessionId };
  const result = await askInWorkspaceSession({
    harness,
    state,
    key: 'p2p:user',
    text: 'hello',
    askOptions: { finalAnswerOnly: true },
  });
  assert.equal(result.answer, 'final answer');
  assert.equal(captured.finalAnswerOnly, true);
  assert.deepEqual(captured.replyContent, { narration: true, tools: true, thinking: true });
});

test('workspace-session forwards explicit finalAnswerOnly:true to deferred timeout tracking', async () => {
  let tracked;
  const sessionId = 'session-explicit-deferred';
  const timeoutError = Object.assign(new Error('reply timeout'), { code: 'harness-reply-timeout' });
  const harness = {
    canChooseSessionId: true,
    currentReplyContent: () => ({ narration: true, tools: true, thinking: true }),
    workspaceSession: () => ({
      sessionExists: async () => true,
      ask: async () => { throw timeoutError; },
    }),
  };
  const state = { sessionFor: () => sessionId };
  await assert.rejects(
    askInWorkspaceSession({
      harness,
      state,
      key: 'p2p:user',
      text: 'hello',
      askOptions: { finalAnswerOnly: true },
      deferredDelivery: () => ({
        coordinator: { trackTimeout: async (_error, payload) => { tracked = payload; } },
        target: { toUserId: 'user' },
      }),
    }),
    timeoutError,
  );
  assert.equal(tracked.finalAnswerOnly, true);
});
