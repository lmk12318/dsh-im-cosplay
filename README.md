# @lmk/dsh-im-cosplay

一个**独立的** DeepSeek Harness 插件：把「IM 机器人接入」和「角色扮演（cosplay）」装进同一个包。

它不再需要单独安装 `dsh-cosplay`，也不需要在 profile 里另装 `@xmanrui/dsh-im`。

## 来源与致谢

本插件是整合版，代码与设计借鉴自以下两个项目：

- **IM 渠道与会话接入**：借鉴 [`xmanrui/dsh-im`](https://github.com/xmanrui/dsh-im)（微信、飞书、企业微信、钉钉、QQ、Slack、Telegram、Discord、WhatsApp、iMessage、Email、Matrix、AI Office 等渠道，机器人管理、会话绑定、预设/模型/角色卡选择、消息同步等）；每机器人默认角色卡选择与相应的会话覆盖是在其基础上本地增补的改动。
- **角色扮演能力**：借鉴 [`ZelinW1/dsh-cosplay`](https://github.com/ZelinW1/dsh-cosplay)（角色库、全局开关、`{{cosplay_active}}` 人格注入、`cosplay_*` 工具、思考风格、设置页「角色扮演」、`cosplay-card-authoring` 内置 skill）。源码并入本包，并保留了 dsh-cosplay 0.5.1 基础上增加的「按机器人/会话覆盖默认角色」改动。

两个上游项目均为 MIT 许可；原始版权声明见 [`LICENSE`](./LICENSE) 与 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。本项目为独立整合，与上游作者无隶属或背书关系。

## 功能

- **一个包、两行主机插件**：
  - `lmk-dsh-im-cosplay`：IM 渠道与会话接入；
  - `cosplay-core`：并入的角色扮演主机行（沿用原行 id，原有 `cosplay-core` 配置可继续沿用）。
- **IM 渠道**：微信、飞书、企业微信、钉钉、QQ、Slack、Telegram、Discord、WhatsApp、iMessage、Email、Matrix、AI Office 等。
- **每机器人默认角色卡**：在 IM 机器人设置里从内置角色库选择角色卡；只影响新建会话，未选择时跟随全局激活角色。
- **角色扮演**：
  - 设置页「角色扮演」全局开关；
  - 角色库管理（对齐酒馆 SillyTavern v2 角色卡，支持导入/导出；`first_mes` 作为【开场白参考】注入，`post_history_instructions` 单独标注为对话历史之后的追加指令，`tags`/`creator`/`character_version`/`creator_notes` 可在设置页与 `cosplay_upsert` 工具编辑）；
  - 思考风格（中立 / 角色化）；
  - `cosplay_show`、`cosplay_list`、`cosplay_switch`、`cosplay_upsert`、`cosplay_remove` 工具（`cosplay_switch` 支持 `target: "global" | "bot"` 与 `includeCurrentSession`）；
  - `cosplay-card-authoring` skill：让 Agent 按自然语言创建角色卡；
  - `{{cosplay_active}}` 人格变量与 `cosplay-persona` 提示段，每次模型步骤求值，开/关/换角色下一步生效。
- **会话级角色快照**：IM 会话首次绑定机器人时，把该机器人当时的默认角色卡固化为此会话的角色快照（`sessionPersonas`，持久化在 IM workspaces 文档中）；此后修改机器人默认角色卡只影响之后新建的会话。快照值为具体角色 id 时用该角色渲染；快照为 `null`（当时选「跟随全局激活角色」）则仍随全局激活角色变化；无快照的存量会话在启动迁移时按迁移时刻的默认卡固化。`cosplay_switch` 支持 `target: "bot"` 显式修改当前会话所属机器人的默认角色卡（可选 `includeCurrentSession: true` 同时更新本会话快照）。
- **DSH 0.4 兼容**：`package.json` 声明 `engines.dsh: "^0.4.0-rc.1"`，仅声明在当前 0.4.0-rc.1 上验证过的兼容范围（0.3.x 已不再纳入声明范围）。

## 安装

在 DSH 的「插件」页安装本包（目录或 `.tgz`），或命令行安装：

```bash
dsh plugin --profile web add --save-exact /path/to/lmk-dsh-im-cosplay
```

首次安装后重启 `dsh web` / 桌面版，并刷新浏览器。

### 从旧版迁移

如果之前同时装着 `@xmanrui/dsh-im` 与 `dsh-cosplay`：

1. 停用并卸载 `@xmanrui/dsh-im` 与 `dsh-cosplay`（避免 `cosplay-core` 行重复）。
2. 打开 profile 的 `cordis.patch.yml`：
   - 把 `- id: cosplay-core` 行的 `name` 改成 `'@lmk/dsh-im-cosplay/cosplay'`（或删掉该行的 `name` 字段），这样原有的 `enabled`、`activeRole`、`roles` 配置仍会生效；
   - 删除旧的 `- id: xmanrui-dsh-im` 覆盖行（新行 id 为 `lmk-dsh-im-cosplay`）。
3. 安装 `@lmk/dsh-im-cosplay`，重启 DSH。

> 说明：DSH 的补丁行按 `id` 匹配，并校验 `name`。若 `cosplay-core` 行的 `name` 仍是 `dsh-cosplay`，该覆盖会被跳过（角色库会回到默认值），所以迁移时务必同步修改。

## 使用

1. **角色扮演**：设置 →「角色扮演」→ 打开开关、选择/新建/导入角色卡、设为当前。
2. **IM 机器人**：设置 →「IM机器人」→ 配置渠道与机器人。机器人卡片里的「角色卡」下拉来自内置角色库，选「跟随全局激活角色」则使用全局激活角色。
3. **会话生效**：角色卡在会话创建（首次绑定机器人）时固化为该会话的快照；修改机器人默认角色卡只影响之后新建的会话。若当前聊天已有会话并希望立刻换角色，先发送 `/new` 再发消息，或让 Agent 用 `cosplay_switch` 的 `target: "bot", includeCurrentSession: true` 更新当前会话快照。

角色卡数据保存在 profile 的 `cordis.patch.yml` 中 `cosplay-core` 行的 `config` 段（`enabled`、`thinkingStyle`、`activeRole`、`roles`），不要手工编辑它，请通过设置页或 `cosplay_*` 工具读写。

**IM 会话写操作门控**：`cosplay_switch`、`cosplay_upsert`、`cosplay_remove` 默认禁止在 IM 机器人会话（含其子代理）中调用，避免开放群聊里的任意成员经模型改写全局角色库与系统提示；`cosplay_show`、`cosplay_list` 保持只读开放。管理员请在设置页「角色扮演」中管理角色卡；如确需在 IM 会话内放开写工具，可在 `cosplay-core` 配置中显式设置 `allowImToolMutation: true`。

## 构建与校验

```bash
cd lmk-dsh-im-cosplay
node plugin-src/client/build.mjs   # 生成 lib/client.js（IM + 角色扮演设置页）
node plugin-src/host/build.mjs     # 生成 lib/index.js（IM 主机）与 lib/cosplay.js（cosplay 主机）
node scripts/verify-package.mjs    # 产物与并入逻辑校验
```

> 其余 `scripts/verify-*.mjs` 需要外部 DSH checkout 或浏览器环境（如 `CHROME_PATH`），不纳入 `npm test`；可离线直接运行的是 `scripts/verify-package.mjs`（已由 `npm run check` 串起）与 `scripts/verify-interface-language.mjs --check-scopes`。

构建依赖：`esbuild`、`react`、`react-dom` 等开发依赖；`@deepseek-ai/schemastery` 为运行时依赖；其余 `@deepseek-ai/dsh-*` 由 DSH 宿主解析，不打包第二份，并在 `peerDependencies` 中声明（DSH 对 `link:` 安装的插件只拦截其 peer 声明过的宿主包，缺少声明时并入的 `cosplay-core` 行会因找不到 `@deepseek-ai/dsh-system-prompt` 而无法激活）。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `plugin-src/host/index.mjs` | IM 主机入口（`dsh-im` 系） |
| `plugin-src/host/cosplay/` | 并入的 dsh-cosplay 主机源码（`index.js`、`store.js`、`skill.js`） |
| `plugin-src/client/index.js` | 浏览器入口：合成 IM 设置页与角色扮演设置页 |
| `plugin-src/client/cosplay-client.js` | 并入的 dsh-cosplay 浏览器设置页 |
| `plugin-src/client/persona.js` | 机器人「角色卡」下拉组件 |
| `lib/index.js` / `lib/cosplay.js` / `lib/client.js` | 构建产物 |
| `cordis.patch.yml` | 主机组合层：插入 `lmk-dsh-im-cosplay` 与 `cosplay-core` 两行 |

## 许可

MIT。详见 [`LICENSE`](./LICENSE) 与 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。
