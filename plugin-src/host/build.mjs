import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import {
  channelSelectionArgument,
  describeSelection,
  disabledChannelStubs,
  parseChannelSelection,
} from './channel-selection.mjs';
import { larkSdkHandshakePatch } from './lark-sdk-handshake-patch.mjs';

const sourceDirectory = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(sourceDirectory, '../..');
const outputPath = resolve(packageRoot, 'lib/index.js');
// `--channels=feishu` or DSH_IM_CHANNELS=feishu builds a Host bundle with only
// those channels; unset keeps every channel (what the npm package ships).
const selection = parseChannelSelection(channelSelectionArgument(process.argv.slice(2)));
const externalRuntimePackages = [
  '@tencent-connect/qqbot-connector',
  '@tencent-connect/qqbot-nodejs',
  '@wecom/aibot-node-sdk',
  'dingtalk-stream',
  'imapflow',
  'mailparser',
  'nodemailer',
  'qrcode',
  'sharp',
  'undici',
];
const external = externalRuntimePackages.flatMap((name) => [name, `${name}/*`]);

await mkdir(dirname(outputPath), { recursive: true });
await build({
  entryPoints: [resolve(sourceDirectory, 'index.mjs')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node22'],
  mainFields: ['module', 'main'],
  external,
  plugins: [larkSdkHandshakePatch, ...(selection.disabled.length ? [disabledChannelStubs(selection.disabled)] : [])],
  define: {
    __DSH_IM_DISABLED_CHANNELS__: JSON.stringify(selection.disabled),
  },
  outfile: outputPath,
  banner: {
    js: [
      "import { createRequire as __dshCreateRequire } from 'node:module';",
      "import { dirname as __dshDirname } from 'node:path';",
      "import { fileURLToPath as __dshFileURLToPath } from 'node:url';",
      'const require = __dshCreateRequire(import.meta.url);',
      'const __filename = __dshFileURLToPath(import.meta.url);',
      'const __dirname = __dshDirname(__filename);',
    ].join('\n'),
  },
  sourcemap: false,
  minify: true,
  legalComments: 'eof',
});

console.log(`Wrote ${outputPath} (${describeSelection(selection)})`);

// ── 并入的 cosplay 主机行（独立组合行 cosplay-core） ──────────────────────────
// 与 IM 行同处一个包，但作为独立行挂载：Config 的 volatile 字段（角色库/开关/
// 当前角色）仍落在 profile 的 `cosplay-core` 补丁行里。DSH 运行时包必须交给
// 宿主解析（模块级 Symbol 键，不能打包第二份）；@deepseek-ai/schemastery 由本
// 包 dependencies 提供。
const cosplayOutputPath = resolve(packageRoot, 'lib/cosplay.js');
await build({
  entryPoints: [resolve(sourceDirectory, 'cosplay/index.js')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node22'],
  mainFields: ['module', 'main'],
  external: ['@deepseek-ai/*'],
  outfile: cosplayOutputPath,
  sourcemap: false,
  minify: true,
  legalComments: 'eof',
});

console.log(`Wrote ${cosplayOutputPath} (cosplay host row)`);
