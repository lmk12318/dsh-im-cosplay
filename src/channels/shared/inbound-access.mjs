import { evaluateAccessPolicy } from './access-policy.mjs';
import { isSharedLocalCommand, isWorkspaceSwitchCommand } from './command-permission.mjs';
import { t } from './i18n.mjs';

export const COMMAND_PERMISSION_DENIED_MESSAGE = '你可以发送普通消息，但没有执行命令的权限。请联系管理员在 DSH 设置 → IM机器人 → 对应机器人 → 访问设置中，为你开启当前私聊或群聊场景的命令权限后重试。';

export const WORKSPACE_PATH_PERMISSION_DENIED_MESSAGE = '切换工作区属于管理操作，仅机器人管理员可以执行。请联系管理员在 DSH 设置 → IM机器人 → 对应机器人设置中修改工作目录，或让管理员代为切换。';

/** First command token from message text, or null for a non-command/number menu reply. */
function commandNameFromText(text) {
  if (typeof text !== 'string') return null;
  const first = text.trim().split(/\s+/u)[0];
  if (!first) return null;
  const name = (first.startsWith('/') ? first.slice(1) : first).toLowerCase();
  return /^[a-z0-9][a-z0-9:_-]{0,63}$/u.test(name) ? name : null;
}

const POLICY_UNAVAILABLE = Object.freeze({ allowed: false, reason: 'policy-unavailable' });
const PRIVILEGED_SENDER = Object.freeze({ allowed: true, reason: 'privileged-sender' });
const WORKSPACE_PATH_NOT_ALLOWED = Object.freeze({ allowed: false, reason: 'workspace-path-not-allowed' });

/**
 * Read one committed policy snapshot and decide a single inbound event.
 * A missing provider fails closed like a damaged persisted policy: fixtures
 * that intentionally run without a policy must pass an explicit
 * `{ allowed: true }` accessDecision instead of relying on this layer.
 */
export function evaluateInboundAccess(accessPolicy, {
  conversationType,
  senderIds,
  text = '',
  hasImages = false,
  hasFiles = false,
  isCommand = isSharedLocalCommand(text, { hasImages, hasFiles }),
} = {}) {
  if (!accessPolicy) return POLICY_UNAVAILABLE;
  try {
    if (typeof accessPolicy.isPrivileged === 'function'
      && accessPolicy.isPrivileged(senderIds, conversationType) === true) {
      return PRIVILEGED_SENDER;
    }
  } catch {
    // A broken privilege lookup must not bypass the persisted policy.
  }
  // A workspace switch (by path or by list index) re-points the bot at any
  // workspace registered on this Host. That is a management operation: only
  // the privileged senders returned above reach the policy, everyone else is
  // refused here even inside an open scope with command permission. Listing
  // (`/ws`, `/workspacelist`) and `/conv clear` stay ordinary.
  if (isWorkspaceSwitchCommand(text)) return WORKSPACE_PATH_NOT_ALLOWED;
  let policy = null;
  try {
    policy = accessPolicy.getSettings();
  } catch {
    // Provider failures are equivalent to an unavailable persisted policy.
  }
  return evaluateAccessPolicy(policy, {
    conversationType,
    senderIds,
    isCommand,
    command: commandNameFromText(text),
    ...(typeof accessPolicy.equals === 'function' ? { equals: accessPolicy.equals } : {}),
  });
}

/**
 * The explanatory reply a denial deserves, or null for silent drops. Every
 * bridge funnels its denial notice through this so the workspace-path refusal
 * never drifts between channels.
 */
export function accessDeniedNotice(decision) {
  if (decision?.reason === 'command-not-allowed') return t(COMMAND_PERMISSION_DENIED_MESSAGE);
  if (decision?.reason === 'workspace-path-not-allowed') {
    return t(WORKSPACE_PATH_PERMISSION_DENIED_MESSAGE);
  }
  return null;
}
