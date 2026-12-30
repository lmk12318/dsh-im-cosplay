import { t } from './i18n.mjs';

/**
 * 角色卡（dsh-cosplay 角色库）per-bot 选择。
 * 与 agent-preset 同构：一个目录（来自 cosplay 服务）+ 一个按 botId 持久化的
 * 选择；null/空 = 跟随全局激活角色。目录在每次 status 读取时附在快照上，
 * 供设置面板渲染下拉。
 */

/** 角色卡 id：cosplay 生成的 slug 或用户自定义字符集。 */
export const PERSONA_ID = /^[A-Za-z0-9_-]{1,128}$/;
const PERSONA_CATALOG_ERROR = /^[A-Za-z0-9_.:-]{1,64}$/u;

export function normalizePersonaId(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return PERSONA_ID.test(id) ? id : null;
}

export function validatePersonaId(value) {
  if (value == null || value === '') return null;
  const id = normalizePersonaId(value);
  if (!id) {
    const error = new Error(t('角色卡无效。'));
    error.code = 'persona-invalid';
    throw error;
  }
  return id;
}

function catalogItem(value) {
  if (typeof value === 'string') {
    const id = normalizePersonaId(value);
    return id ? { id, label: id } : null;
  }
  if (!value || typeof value !== 'object') return null;
  const id = normalizePersonaId(value.id);
  if (!id) return null;
  const label = typeof value.name === 'string' && value.name.trim()
    ? value.name.trim().slice(0, 128)
    : typeof value.label === 'string' && value.label.trim()
      ? value.label.trim().slice(0, 128)
      : id;
  return { id, label };
}

export function normalizePersonaCatalog(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { items: [] };
  }
  const items = [];
  const seen = new Set();
  for (const entry of Array.isArray(value.items) ? value.items : []) {
    const item = catalogItem(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  const error = typeof value.error === 'string' && PERSONA_CATALOG_ERROR.test(value.error)
    ? value.error
    : undefined;
  return { items, ...(error ? { error } : {}) };
}

/**
 * 读取 dsh-cosplay 角色库目录。失败时返回空目录并附带可诊断的 error，
 * 同时写一次 warning；调用方仍可只读取 items，保持旧契约兼容。
 */
export async function listPersonaCatalog(ctx) {
  const failed = (error) => {
    const code = typeof error?.code === 'string' && PERSONA_CATALOG_ERROR.test(error.code)
      ? error.code
      : 'persona-catalog-unavailable';
    try {
      const logger = typeof ctx?.logger === 'function'
        ? ctx.logger('dsh-im:persona')
        : (ctx?.logger ?? console);
      logger?.warn?.(`[dsh-im] unable to read the cosplay role catalog [${code}]`);
    } catch {
      // Diagnosing a catalog failure must never throw into the channel.
    }
    return { items: [], error: code };
  };
  try {
    const service = typeof ctx?.get === 'function' ? ctx.get('cosplay') : ctx?.cosplay;
    if (!service || typeof service.getState !== 'function') {
      return failed({ code: 'cosplay-service-unavailable' });
    }
    const state = service?.getState?.();
    if (!Array.isArray(state?.roles)) {
      return failed({ code: 'cosplay-state-invalid' });
    }
    const roles = Array.isArray(state?.roles) ? state.roles : [];
    return normalizePersonaCatalog({ items: roles });
  } catch (error) {
    return failed(error);
  }
}

export function unavailablePersona() {
  const error = new Error(t('角色卡不存在或不可用。'));
  error.code = 'persona-unavailable';
  return error;
}
