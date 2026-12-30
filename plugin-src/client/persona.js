import * as React from 'react';

import { h } from './i18n.js';

export const SET_PERSONA_ENDPOINT = 'bot.persona.set';

const PERSONA_ID = /^[A-Za-z0-9_-]{1,128}$/;

export const EMPTY_PERSONA_CATALOG = Object.freeze({
  items: Object.freeze([]),
});

export const PersonaCatalogContext = React.createContext(EMPTY_PERSONA_CATALOG);

export function normalizePersonaId(value) {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return PERSONA_ID.test(id) ? id : '';
}

export function normalizePersonaCatalog(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { items: [] };
  }
  const items = [];
  const seen = new Set();
  for (const entry of Array.isArray(value.items) ? value.items : []) {
    const id = typeof entry === 'string'
      ? normalizePersonaId(entry)
      : normalizePersonaId(entry?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = typeof entry?.label === 'string' && entry.label.trim()
      ? entry.label.trim().slice(0, 128)
      : typeof entry?.name === 'string' && entry.name.trim()
        ? entry.name.trim().slice(0, 128)
        : id;
    items.push({ id, label });
  }
  const error = typeof value.error === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/u.test(value.error)
    ? value.error
    : undefined;
  return {
    items,
    ...(error ? { error } : {}),
  };
}

export function PersonaEditor({ persona = '', disabled = false, onSave }) {
  const catalog = React.useContext(PersonaCatalogContext) ?? EMPTY_PERSONA_CATALOG;
  const helpId = React.useId();
  const current = normalizePersonaId(persona);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState(null);

  const items = [];
  const seen = new Set();
  for (const item of Array.isArray(catalog.items) ? catalog.items : []) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  const currentUnavailable = Boolean(current && !seen.has(current));
  if (currentUnavailable) items.push({ id: current, label: current, unavailable: true });

  const inheritLabel = '跟随全局激活角色';

  const change = async (event) => {
    const next = event.target.value;
    if (next === current || saving || disabled) return;
    setSaving(true);
    setError(null);
    try {
      await onSave?.(next || null);
    } catch (cause) {
      setError(cause?.message ?? '角色卡修改失败，请重试。');
    } finally {
      setSaving(false);
    }
  };

  return h('div', { className: 'dim-preset' },
    h('div', { className: 'dim-presetHeader' },
      h('span', { className: 'dim-presetTitle' },
        h('span', null, '角色卡'),
        h('span', { className: 'dim-presetHelp' },
          h('button', {
            type: 'button',
            className: 'dim-presetHelpButton',
            'aria-label': '查看角色卡说明',
            'aria-describedby': helpId,
          }, h('span', { 'aria-hidden': 'true' }, '?')),
          h('span', {
            id: helpId,
            className: 'dim-presetTooltip',
            role: 'tooltip',
          }, '选择该机器人默认使用的角色卡（来自 dsh-cosplay 角色库）；跟随全局时使用 dsh-cosplay 当前激活角色。修改后只对该机器人之后新建立的会话生效；已有会话保持其创建时的角色卡快照（若原快照为“跟随全局”，则仍随全局激活角色变化）。'))),
      saving ? h('span', { className: 'dim-presetStatus' }, '保存中…') : null),
    React.createElement('select', {
      className: 'dim-presetSelect',
      value: current,
      disabled: disabled || saving,
      'aria-label': '角色卡',
      onChange: (event) => { void change(event); },
    },
      h('option', { value: '' }, inheritLabel),
      ...items.map((item) => h(
        'option',
        { key: item.id, value: item.id },
        item.unavailable
          ? [item.id, '（已不可用）']
          : item.label && item.label !== item.id ? `${item.label}（${item.id}）` : item.id,
      )),
    ),
    error || currentUnavailable ? h(
      'p',
      { className: 'dim-presetError', role: error ? 'alert' : 'status' },
      error ?? '当前角色卡已不可用，请选择其他角色卡或跟随全局激活角色。',
    ) : null,
  );
}
