import { createConnectionDiagnostics, diagnosticRpcResult } from '../../../../src/channels/shared/connection-error.mjs';
import { TOKEN_BOT_ENDPOINTS, createTokenBotRpcHandler } from '../shared/rpc.mjs';
import { registerManagementRpc } from '../../../management-rpc.mjs';
import { resolveRpcAuthority } from '../../rpc-authority.mjs';

export const IMESSAGE_RPC_CHANNEL = '/imessage';
export const IMESSAGE_ENDPOINTS = Object.freeze({
  // Keep every shared token-bot endpoint (setPersona / setModel / setAlias / ...)
  // in sync with the client-side TOKEN_BOT_ENDPOINTS spread.
  ...TOKEN_BOT_ENDPOINTS,
  bindNative: 'bot.bind-native',
  bindCredentials: 'bot.bind-native',
  permissions: 'permissions.status',
});
export const IMESSAGE_RPC_ENDPOINTS = Object.freeze([...new Set(Object.values(IMESSAGE_ENDPOINTS))]);

function withRpcDetails(result) {
  if (result?.ok !== false) return result;
  return {
    ...result,
    error: { ...result.error, details: result.error?.details ?? {} },
  };
}

export function createIMessageRpcHandler(controller) {
  const diagnostics = controller.diagnostics ?? createConnectionDiagnostics({ channel: 'imessage' });
  const tokenHandler = createTokenBotRpcHandler(controller, {
    channel: 'iMessage',
  });
  return async (endpoint, payload, signal) => {
    if (endpoint === IMESSAGE_ENDPOINTS.status) {
      try {
        const value = await controller.status();
        return { ok: true, value: { ...value, permissions: await controller.permissions() } };
      } catch (error) {
        return diagnosticRpcResult(diagnostics, error, { ok: false, error: { code: 'status-failed' } },
          { operation: endpoint, untrustedPublicError: true });
      }
    }
    if (endpoint === IMESSAGE_ENDPOINTS.permissions) {
      try {
        return { ok: true, value: await controller.permissions() };
      } catch (error) {
        return diagnosticRpcResult(diagnostics, error, withRpcDetails({
          ok: false,
          error: { code: 'permissions-check-failed', message: error.message },
        }), { operation: endpoint, botId: payload?.botId, untrustedPublicError: true });
      }
    }
    if (endpoint === IMESSAGE_ENDPOINTS.bindNative) {
      try {
        return { ok: true, value: await controller.bindNative() };
      } catch (error) {
        return diagnosticRpcResult(diagnostics, error, withRpcDetails({
          ok: false,
          error: { code: error.code ?? 'imessage-bind-failed', message: error.message },
        }), { operation: endpoint, botId: payload?.botId, untrustedPublicError: true });
      }
    }
    const translated = endpoint === IMESSAGE_ENDPOINTS.setModel ? 'bot.model.set' : endpoint;
    return withRpcDetails(await tokenHandler(translated, payload, signal));
  };
}

export function installIMessageRpc(ctx, controller, authority) {
  return registerManagementRpc(
    ctx,
    IMESSAGE_RPC_CHANNEL,
    createIMessageRpcHandler(controller),
    { authority: resolveRpcAuthority(authority) },
  );
}
