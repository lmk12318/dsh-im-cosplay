import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EN } from '../src/channels/shared/i18n-en.mjs';
import { RU } from '../src/channels/shared/i18n-ru.mjs';
import {
  COMMAND_PERMISSION_DENIED_MESSAGE,
  WORKSPACE_PATH_PERMISSION_DENIED_MESSAGE,
} from '../src/channels/shared/inbound-access.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, files);
    else if (entry.name.endsWith('.mjs')) files.push(path);
  }
  return files;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, '');
}

function unescapeLiteral(value) {
  return value.replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
}

/** Every Chinese identity literal passed to t() under src/channels/**. */
function collectTranslationKeys() {
  const keys = new Map();
  const literal = /\bt\(\s*'((?:[^'\\]|\\.)*)'/g;
  for (const file of walk(join(root, 'src/channels'))) {
    const source = stripComments(readFileSync(file, 'utf8'));
    let match;
    while ((match = literal.exec(source)) !== null) {
      const key = unescapeLiteral(match[1]);
      // Chinese is the identity language: pure placeholder/format wrappers
      // such as t('_{text}_', ...) need no dictionary entry.
      if (!/[\u3400-\u9fff]/u.test(key)) continue;
      if (!keys.has(key)) keys.set(key, relative(root, file));
    }
  }
  return keys;
}

test('every host-side Chinese t() literal has EN and RU dictionary entries', () => {
  const keys = collectTranslationKeys();
  assert.ok(keys.size > 500, 'translation key scan must cover the host source tree');
  const missingEn = [...keys].filter(([key]) => !Object.hasOwn(EN, key));
  const missingRu = [...keys].filter(([key]) => !Object.hasOwn(RU, key));
  assert.deepEqual(missingEn, [], `missing EN translations: ${JSON.stringify(missingEn.slice(0, 5))}`);
  assert.deepEqual(missingRu, [], `missing RU translations: ${JSON.stringify(missingRu.slice(0, 5))}`);
});

test('inbound denial notices are translated', () => {
  for (const message of [COMMAND_PERMISSION_DENIED_MESSAGE, WORKSPACE_PATH_PERMISSION_DENIED_MESSAGE]) {
    assert.ok(EN[message], `missing EN translation for ${message}`);
    assert.ok(RU[message], `missing RU translation for ${message}`);
  }
});
