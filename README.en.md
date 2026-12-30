# @lmk/dsh-im-cosplay

A **standalone** DeepSeek Harness plugin that combines IM channel integration and cosplay role-play in a single package. It no longer requires installing `dsh-cosplay` separately, nor does it require `@xmanrui/dsh-im` to be installed alongside it.

## Origins and credits

This is an integrated build borrowing code and design from two MIT-licensed projects:

- **IM channels and session integration**: adapted from [`xmanrui/dsh-im`](https://github.com/xmanrui/dsh-im) (WeChat, Feishu, WeCom, DingTalk, QQ, Slack, Telegram, Discord, WhatsApp, iMessage, Email, Matrix, AI Office, bot management, session binding, preset/model/persona selection, message sync, etc.); the per-bot default role-card picker and its session override were added locally on top of that base.
- **Cosplay role-play**: adapted from [`ZelinW1/dsh-cosplay`](https://github.com/ZelinW1/dsh-cosplay) (role library, global switch, `{{cosplay_active}}` persona injection, `cosplay_*` tools, thinking styles, the "角色扮演" settings page, and the built-in `cosplay-card-authoring` skill). The source is vendored into this package, including the per-bot/per-session default-role override added on top of dsh-cosplay 0.5.1.

Both upstream projects are MIT licensed; original copyright notices are kept in [`LICENSE`](./LICENSE) and [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md). This integration is independent and is not affiliated with or endorsed by the upstream authors.

## Features

- **One package, two host rows**:
  - `lmk-dsh-im-cosplay`: IM channels and session integration;
  - `cosplay-core`: the vendored role-play host row (the original row id is kept, so existing `cosplay-core` config keeps working).
- **IM channels**: WeChat, Feishu, WeCom, DingTalk, QQ, Slack, Telegram, Discord, WhatsApp, iMessage, Email, Matrix, AI Office, and more.
- **Per-bot default role card**: choose a role from the built-in role library in the bot settings; it applies to new sessions only and falls back to the global active role when unset.
- **Role-play**:
  - global switch on the "角色扮演" settings page;
  - role library management (SillyTavern v2 compatible, import/export);
  - thinking styles (neutral / in-character);
  - `cosplay_show`, `cosplay_list`, `cosplay_switch`, `cosplay_upsert`, `cosplay_remove` tools;
  - `cosplay-card-authoring` skill for natural-language role-card creation;
  - `{{cosplay_active}}` persona variable and `cosplay-persona` prompt section, evaluated on every model step.
- **Per-session role snapshot**: when an IM session is first bound to its bot, the bot's then-current default role card is frozen as that session's snapshot (`sessionPersonas`, persisted in the IM workspaces document); later changes to the bot default only affect sessions created afterwards. A concrete role id in the snapshot renders that role; `null` (the bot was set to "follow the global active role") keeps following the global active role; legacy sessions without a snapshot are frozen at startup migration using the default card of that moment. `cosplay_switch` accepts `target: "bot"` to explicitly change the current session bot's default role card (and `includeCurrentSession: true` to update this session's snapshot too).
- **DSH 0.4 ready**: declares `engines.dsh: "^0.4.0-rc.1"` and is verified on the current 0.4.0-rc.1 runtime (0.3.x is no longer inside the declared range).

## Install

Install the package (directory or `.tgz`) from the DSH plugin page, or via CLI:

```bash
dsh plugin --profile web add --save-exact /path/to/lmk-dsh-im-cosplay
```

Restart `dsh web` / the desktop app after the first install and refresh the browser.

### Migrating from the old plugins

If both `@xmanrui/dsh-im` and `dsh-cosplay` were installed:

1. Disable and uninstall `@xmanrui/dsh-im` and `dsh-cosplay` (to avoid a duplicate `cosplay-core` row).
2. In the profile's `cordis.patch.yml`:
   - change the `name` of the `- id: cosplay-core` row to `'@lmk/dsh-im-cosplay/cosplay'` (or remove the `name` field) so the existing `enabled`, `activeRole`, and `roles` config keeps applying;
   - remove the old `- id: xmanrui-dsh-im` override row (the new row id is `lmk-dsh-im-cosplay`).
3. Install `@lmk/dsh-im-cosplay` and restart DSH.

> DSH patch rows match by `id` and verify `name`. If the `cosplay-core` row still says `name: dsh-cosplay`, that override is skipped and the role library falls back to defaults.

## Usage

1. **Role-play**: Settings → "角色扮演" → turn on the switch, create/import a role card, and set it active.
2. **IM bots**: Settings → "IM机器人" → configure channels and bots. The "角色卡" dropdown on each bot card comes from the built-in role library; "跟随全局激活角色" uses the global active role.
3. **Session effect**: the role card is frozen as a snapshot when the session is created (first bound to the bot); changing the bot default only affects sessions created afterwards. To change the role of an existing chat immediately, send `/new` first, or have the Agent call `cosplay_switch` with `target: "bot", includeCurrentSession: true`.

Role data lives in the `config` of the `cosplay-core` row in the profile's `cordis.patch.yml` (`enabled`, `thinkingStyle`, `activeRole`, `roles`). Edit it through the settings page or the `cosplay_*` tools, not by hand.

**IM tool-mutation gate**: `cosplay_switch`, `cosplay_upsert`, and `cosplay_remove` are disabled inside IM bot sessions (including their subagents) by default, so a member of an open group cannot use the model to rewrite the global role library and system prompt. `cosplay_show` and `cosplay_list` stay read-only and open. Manage role cards from the settings page; to explicitly allow write tools inside IM sessions, set `allowImToolMutation: true` in the `cosplay-core` config.

## Build and verify

```bash
cd lmk-dsh-im-cosplay
node plugin-src/client/build.mjs   # lib/client.js (IM + role-play settings pages)
node plugin-src/host/build.mjs     # lib/index.js (IM host) and lib/cosplay.js (cosplay host)
node scripts/verify-package.mjs    # artifact and merged-logic checks
```

`@deepseek-ai/dsh-*` packages are resolved by the DSH host and are never bundled; `@deepseek-ai/schemastery` is a runtime dependency.

## License

MIT. See [`LICENSE`](./LICENSE) and [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
