import { access, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');

const required = [
  'lib/index.js',
  'lib/cosplay.js',
  'lib/client.js',
  'cordis.patch.yml',
  'package.json',
  'README.md',
  'README.en.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'plugin-src/host/index.mjs',
  'plugin-src/host/cosplay/index.js',
  'plugin-src/host/cosplay/store.js',
  'plugin-src/host/cosplay/skill.js',
  'plugin-src/client/index.js',
  'plugin-src/client/cosplay-client.js',
  'plugin-src/client/persona.js',
  'src/channels/shared/persona.mjs',
];
await Promise.all(required.map((path) => access(resolve(root, path))));

const [client, host, cosplay, patch, manifestText, readme] = await Promise.all([
  readFile(resolve(root, 'lib/client.js'), 'utf8'),
  readFile(resolve(root, 'lib/index.js'), 'utf8'),
  readFile(resolve(root, 'lib/cosplay.js'), 'utf8'),
  readFile(resolve(root, 'cordis.patch.yml'), 'utf8'),
  readFile(resolve(root, 'package.json'), 'utf8'),
  readFile(resolve(root, 'README.md'), 'utf8'),
]);
const manifest = JSON.parse(manifestText);
// esbuild 默认把非 ASCII 字符转义成 \uXXXX；两种形态都接受。
const escaped = (value) => [...value]
  .map((char) => (char.charCodeAt(0) > 127
    ? `\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`
    : char))
  .join('');
const includesMarker = (text, marker) => text.includes(marker) || text.includes(escaped(marker));

if (manifest.name !== '@lmk/dsh-im-cosplay') {
  throw new Error(`unexpected package name: ${manifest.name}`);
}
if (typeof manifest.engines?.dsh !== 'string' || manifest.engines.dsh === '') {
  throw new Error('engines.dsh must declare the supported DSH range');
}
// 宿主包以 peerDependencies 声明：DSH 对 link 安装的插件只拦截它声明的 peer。
for (const name of [
  '@deepseek-ai/dsh-system-prompt',
  '@deepseek-ai/dsh-tools',
  '@deepseek-ai/dsh-typert-protocol',
  '@deepseek-ai/schemastery',
]) {
  if (typeof manifest.peerDependencies?.[name] !== 'string') {
    throw new Error(`peerDependencies must declare ${name}`);
  }
}
for (const name of Object.keys(manifest.dependencies ?? {})) {
  if (name.startsWith('@deepseek-ai/')) {
    throw new Error(`${name} must be a peerDependency, not a runtime dependency`);
  }
}
if (manifest.exports?.['./cosplay'] !== './lib/cosplay.js') {
  throw new Error('exports./cosplay must point at lib/cosplay.js');
}
for (const marker of [
  "id: lmk-dsh-im-cosplay",
  "name: '@lmk/dsh-im-cosplay'",
  "id: cosplay-core",
  "name: '@lmk/dsh-im-cosplay/cosplay'",
]) {
  if (!patch.includes(marker)) throw new Error(`cordis.patch.yml is missing: ${marker}`);
}
if (!client.includes('@lmk/dsh-im-cosplay')) {
  throw new Error('client bundle does not register the @lmk/dsh-im-cosplay loader id');
}
for (const marker of ['IM机器人', '角色扮演', 'cosplay-client', 'settings.section']) {
  if (!includesMarker(client, marker)) {
    throw new Error(`client bundle is missing the merged marker: ${marker}`);
  }
}
for (const marker of ['dshIm', 'personaForSession']) {
  if (!host.includes(marker)) throw new Error(`host bundle is missing the IM marker: ${marker}`);
}
for (const marker of [
  'cosplay-core',
  'cosplay_active',
  'cosplay-persona',
  'cosplay_upsert',
  'cosplay_switch',
  'dsh-cosplay#cosplay/getState',
]) {
  if (!cosplay.includes(marker)) throw new Error(`cosplay host bundle is missing: ${marker}`);
}
if (!readme.includes('dsh-im') || !readme.includes('dsh-cosplay')) {
  throw new Error('README.md must credit the dsh-im and dsh-cosplay origins');
}

// 并入后的会话级角色覆盖：命中覆盖角色时优先，开关关闭时仍静默回退。
const store = await import(pathToFileURL(resolve(root, 'plugin-src/host/cosplay/store.js')).href);
const state = store.normalizeState({
  enabled: true,
  thinkingStyle: 'neutral',
  activeRole: 'role-a',
  roles: [
    { id: 'role-a', name: '角色甲' },
    { id: 'role-b', name: '角色乙' },
  ],
});
const globalPersona = store.renderActivePersona(state);
const overridePersona = store.renderActivePersona(state, 'role-b');
const missingOverride = store.renderActivePersona(state, 'role-missing');
if (!globalPersona.includes('角色甲')) throw new Error('global active role did not render');
if (!overridePersona.includes('角色乙') || overridePersona.includes('角色甲')) {
  throw new Error('per-session persona override did not take precedence');
}
if (!missingOverride.includes('角色甲')) {
  throw new Error('a missing per-session persona must fall back to the global active role');
}
if (store.renderActivePersona({ ...state, enabled: false }, 'role-b') !== '') {
  throw new Error('disabled cosplay must render an empty persona');
}

console.log('Verified @lmk/dsh-im-cosplay package artifacts.');
