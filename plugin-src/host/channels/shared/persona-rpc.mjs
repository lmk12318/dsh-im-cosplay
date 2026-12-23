import { PERSONA_ID } from '../../../../src/channels/shared/persona.mjs';

export const SET_PERSONA_ENDPOINT = 'bot.persona.set';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validPersonaPayload(payload) {
  return isRecord(payload)
    && Object.keys(payload).every((key) => ['botId', 'persona'].includes(key))
    && typeof payload.botId === 'string'
    && /^[A-Za-z0-9_-]{1,128}$/.test(payload.botId)
    && (payload.persona === null
      || (typeof payload.persona === 'string' && PERSONA_ID.test(payload.persona)));
}

export function publicPersonaError(error) {
  if (![
    'persona-invalid',
    'persona-unavailable',
    'workspace-bot-not-found',
  ].includes(error?.code)) return null;
  return { code: error.code, message: error.message };
}
