# t3-tui

English | [简体中文](README.zh-CN.md)

A Claude Code style dual-view terminal client for [T3 Code](https://github.com/pingdotgg/t3code) (currently pinned to `v0.1.18`, `54edf6af83e72fefa86c2977afdd762b9075101c`).

Repository: <https://github.com/Xinghai-Angler/t3-tui>

Through the single anti-corruption layer at `apps/tui/src/t3-bridge/`, `t3-tui` reuses the official `@t3tools/client-runtime`, `@t3tools/contracts`, and `@t3tools/shared` state machines and renders with React 19 + Ink 8 in the terminal alternate screen. Thread state, streaming output, approvals, queued messages, and snooze state stay synchronized in real time with the desktop, web, and mobile clients as a single source of truth.

## Features

- **Dual-View Workflow**
  - **Hub View** (default entry): groups threads under `Needs You`, `Running`, `Active`, `Snoozed`, `Settled`, and `Archived` with stable `cursorKey` navigation and activity-timestamp sorting so live updates never make the cursor jump.
  - **Claude Code Style Session View**: streaming Markdown (CJK-aware GFM table alignment and fenced code syntax highlighting), collapsible tool calls and thinking blocks, and a pinned bottom activity bar that stays steady during streaming.
- **Full Session Interaction**
  - Multiline composer with visual soft-wrapping (up to 6 visible rows with scrolling) and real terminal hardware/IME cursor tracking (`Shift+Enter` / `Ctrl+j` / `\`+`Enter` for newlines, slash command, `/send` target, and `@file` completion, bracketed paste protection, and input history).
  - Cross-session messaging via `/send` (`/to`, direct RPC dispatch with `senderThreadId`) and `/ask` (official `ThreadContextRecord` sent to the current agent for MCP coordination), with a dedicated modal picker/composer plus inline completion and `aliases` for frequent threads.
  - Mid-turn message queueing, `↑` to recall the latest queued message back into the composer, `Ctrl+x` to cancel, `Alt+Enter` to steer mid-turn, and `Esc` to interrupt.
  - Inline permission approval and question cards (`1`/`2`/`3` quick responses), new-thread wizard, provider/model and permission-mode switching, and read-only Git diff viewer.
- **Terminal & Theme Polish**
  - Six built-in Claude Code themes: `dark`, `light`, `dark-daltonized`, `light-daltonized`, `dark-ansi`, and `light-ansi`. Normal prose uses the terminal default foreground color, with compatibility for `~/.claude/settings.json` and `~/.claude/themes/*.json`.
  - Shift-free fullscreen mouse drag selection (DECSC/DECRC inverse-video overlay) with OSC 52 clipboard copy. `copyOnSelect` defaults to `false` (select, then press `Ctrl+c` to copy); when `true`, releasing the mouse copies automatically.
  - Double `Ctrl+c` guard to prevent accidental exits while leaving the background T3 server running.
- **Zero-Runtime-Dependency Single-File Distribution**
  - Bundled with `tsdown` into a single `t3-tui.mjs` embedding `@t3tools/*` and all pure-JS runtime dependencies (requires only Node.js `>= 22`). Installable offline via `.tgz` or `scripts/install.sh`.

## Requirements

- Node.js `>= 22`
- `pnpm` (required only when building from source; `packageManager: pnpm@12.26.0`)
- A running local `t3` server (or a remote server passed via `--url` / `T3_URL`)

## Installation & Quick Start

### Option 1: Build from Source and Install Locally (Recommended)

```bash
git clone --recurse-submodules git@github.com:Xinghai-Angler/t3-tui.git
cd t3-tui
pnpm run sync:t3
pnpm install
sh scripts/install.sh
```

This installs the standalone bundle to `~/.t3/t3-tui/bin/t3-tui.mjs` and creates the launcher at `~/.local/bin/t3-tui`.

- Rebuild and reinstall after source updates: `sh scripts/install.sh --rebuild`
- Uninstall (preserves `~/.t3/t3-tui/` config and session credentials): `sh scripts/install.sh --uninstall`

### Option 2: Pack and Install Offline Tarball

```bash
pnpm run pack:release
# Emits release/t3-tui-<version>.tgz (zero runtime dependencies, includes LICENSE & THIRD_PARTY_NOTICES.md)

# Install globally with npm (works offline)
npm install -g ./release/t3-tui-0.1.0.tgz

# Or install directly to ~/.local/bin/t3-tui without npm
sh scripts/install.sh --tarball ./release/t3-tui-0.1.0.tgz
```

### Verify & Launch

```bash
t3-tui doctor   # Check Node, config, theme, discovery, auth, and protocol compatibility
t3-tui          # Open the multi-session Hub view (default)
pnpm dev        # Run in dev mode via tsx inside the repo
```

## CLI Commands & Connection Options

| Command | Description |
| --- | --- |
| `t3-tui [options]` | Open the multi-session Hub view (or follow `defaultView` in `config.json`) |
| `t3-tui -c` / `t3-tui --continue` | Open the most recently active non-archived thread directly |
| `t3-tui attach <id\|query>` | Open the matching thread (by ID prefix or title query) in Session view |
| `t3-tui new [project]` | Launch directly into the New Thread modal (optionally preselecting a project) |
| `t3-tui doctor [options]` | Verify Node version, config, theme, discovery, token, protocol, and live sync |
| `t3-tui list [--json] [options]` | List threads from the T3 server (supports JSON output) |
| `t3-tui -h` / `t3-tui --help` | Print help output |

### Connection Flags & Priority

| Flag / Env Var | Description |
| --- | --- |
| `--url <origin>` | Priority 1: explicit T3 server URL |
| `--token <token>` | Bearer token override |
| `--token-file <path>` | Read bearer token from file |
| `--base-dir <dir>` | T3 base directory (default: `~/.t3`) |
| `T3_URL` | Priority 2: server URL environment variable |
| `T3_TOKEN` | Bearer token environment variable |
| `T3_HOME` | Override T3 base directory (default: `~/.t3`) |
| `T3_TUI_CONFIG_DIR` | Override `t3-tui` config & credential directory (default: `<T3_HOME>/t3-tui`) |

When neither `--url` nor `T3_URL` is set, `t3-tui` discovers the local running server from `~/.t3/userdata/server-runtime.json` and verifies that its PID is alive.

> **Data Isolation**: `t3-tui` only reads `~/.t3/userdata/` for discovery and never writes to the desktop database or settings. Its own credentials and config live under `~/.t3/t3-tui/`.

## Configuration

Config lives at `~/.t3/t3-tui/config.json` (override with `T3_TUI_CONFIG_DIR`). Unknown fields or invalid value types fail loudly on startup.

Example:

```json
{
  "defaultView": "hub",
  "copyOnSelect": true,
  "theme": "dark",
  "keybindings": {
    "hub": "Ctrl+]"
  },
  "hud": {
    "enabled": true,
    "items": ["model", "effort", "context"],
    "contextBarWidth": 10,
    "showTokenCounts": true
  },
  "aliases": {
    "codex": "86a68ea1"
  }
}
```

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `defaultView` | `"hub" \| "lastSession"` | `"hub"` | Initial view when invoked with no subcommand |
| `copyOnSelect` | `boolean` | `false` | `false`: drag to select, press `Ctrl+c` to copy; `true`: copy automatically via OSC 52 on mouse release |
| `theme` | `string` | `~/.claude/settings.json` or `dark` | Built-in or custom theme name (overrides Claude settings) |
| `keybindings` | `{ hub?: string }` | unset | Additional Hub-switch shortcut mapping (`F1`–`F12`, `Ctrl+<key>`, or `Alt+<key>`); preserves built-in `F2`, `Ctrl+g`, and `/hub` |
| `hud` | `{ enabled?, items?, contextBarWidth?, showTokenCounts? }` | `enabled: true`, `items: ["model", "effort", "context"]`, `contextBarWidth: 10`, `showTokenCounts: true` | Configures the Session status HUD shown below the mode line on the left; `items` supports `"model"`, `"effort"`, `"context"`, and `"branch"` in display order, and `contextBarWidth` is an integer `0..20` |
| `aliases` | `Record<string, string>` | unset | Short alias names (`1–32` `[A-Za-z0-9._-]`, case-insensitive unique) mapped to target thread IDs or prefixes for zero-modal `/send` and `/ask` dispatch |

## Keyboard Shortcuts & Slash Commands

### Hub View

| Key | Action |
| --- | --- |
| `j` / `k` / `↑` / `↓` | Move selection |
| `g` / `G` | Jump to top / bottom |
| `Enter` | Open selected thread in Session view |
| `/` | Filter threads by title, project, branch, or provider |
| `Tab` | Expand / collapse current group (e.g. `Settled`, `Archived`) |
| `n` | New thread (project / branch / provider / model / mode) |
| `s` | Stop running thread |
| `p` | Pin / unpin thread |
| `z` | Snooze / wake thread |
| `e` | Settle / unsettle thread |
| `a` | Archive / unarchive thread |
| `x` | Delete thread (with confirmation) |
| `r` | Refresh connection state |
| `q` / `Ctrl+c ×2` | Quit `t3-tui` (background server keeps running) |

### Session View

| Key | Action |
| --- | --- |
| `/hub` (`/threads`, `/list`) / `F2` / `Ctrl+g` | Return to Hub multi-session view (add extra key via `keybindings.hub`) |
| `Enter` | Send message (queues automatically while running) |
| `Alt+Enter` | Steer active run mid-turn (newline when idle) |
| `Shift+Enter` / `Ctrl+j` / `\`+`Enter` | Insert newline in composer |
| `Shift+Tab` | Cycle permission mode (`supervised` / `accept edits` / `auto` / `bypass permissions`) |
| `Alt+p` | Open `/model` drawer directly |
| `Shift+↑` / `Shift+↓` | Adjust reasoning effort level directly |
| `Ctrl+s` | Stash / restore / swap current prompt draft |
| `Ctrl+_` | Undo last composer edit |
| `Ctrl+o` | Expand / collapse tool outputs & thinking blocks |
| `↑` (with queue) / `Ctrl+x` | Recall last queued message into composer / cancel it |
| `Esc` / `Esc ×2` | Dismiss popup or interrupt running turn; double `Esc` clears idle composer input |
| `1` / `2` / `3` | Quick-respond to inline permission approval card |
| Mouse wheel / left click | Scroll transcript / focus transcript or composer |
| Mouse drag (no `Shift`) | Select text; auto-copies when `copyOnSelect` is `true`, otherwise press `Ctrl+c` |
| `Tab` (no popup) | Toggle focus between composer and transcript scroll mode |
| `j` / `k` / `↑` / `↓` / `g` / `G` / `y` (transcript focus) | Line scroll, jump top/bottom, copy latest assistant reply |
| `i` / `Enter` / `Tab` / `Esc` (transcript focus) | Return focus to composer |
| `PgUp` / `PgDn` / `Ctrl+u/d` | Scroll transcript viewport directly |
| `Ctrl+c ×2` | Quit `t3-tui` (first `Ctrl+c` copies active selection if present) |

> **VS Code Integrated Terminal Tip**: VS Code intercepts `Ctrl+g` (`workbench.action.gotoLine`) by default so it never reaches the shell. Built-in `F2` and typing `/hub` (`/list`, `/threads`) work directly; you can also map an extra shortcut in `~/.t3/t3-tui/config.json`:
>
> ```json
> {
>   "keybindings": {
>     "hub": "Ctrl+]"
>   }
> }
> ```
>
> Or pass `Ctrl+g` through to the terminal in VS Code `settings.json`:
>
> ```json
> "terminal.integrated.commandsToSkipShell": ["-workbench.action.gotoLine"]
> ```

### Slash Commands

| Command | Aliases | Description |
| --- | --- | --- |
| `/hub` | `/threads`, `/list` | Return to Hub multi-session view |
| `/send [target] [msg]` | `/to` | Open the cross-session modal or dispatch directly to another thread (zero modal with alias/ID prefix + message) |
| `/ask [target] [msg]` | - | Ask the current agent to coordinate with another thread via official `ThreadContextRecord` + MCP |
| `/new` | - | Open New Thread modal |
| `/clear` | - | Start a fresh thread in the current project |
| `/model` | - | Inline Claude Code drawer; `Tab` switches provider channels, `←`/`→` adjusts reasoning effort (clamped), `/` filters across channels |
| `/effort [level]` | - | Claude Code horizontal effort slider (`←`/`→`) or direct effort switch |
| `/mode` | - | Cycle permission mode (same as `Shift+Tab`) |
| `/context` | - | Inline context window usage & block breakdown drawer |
| `/copy [n]` | - | Copy the latest (or nth latest) assistant reply to clipboard |
| `/export [path]` | - | Export transcript as Markdown to clipboard or file |
| `/diff` | - | Open read-only Git diff viewer |
| `/compact` | - | Compact thread context |
| `/stop` | - | Stop the running turn |
| `/theme [name]` | - | Inline theme drawer with live diff preview, or switch directly to a built-in theme |
| `/doctor` | - | Show connection, sync, provider count, and theme status |
| `/help` | - | Tabbed inline drawer (`Shortcuts` / searchable & runnable `Commands`) |
| `/exit` | `/quit` | Exit `t3-tui` (server keeps running) |

## Architecture & Layout

Only `apps/tui/src/t3-bridge/` may import `@t3tools/*` (enforced by `pnpm run check:boundary`), consuming only public package `exports`. See [INTEGRATION.md](INTEGRATION.md) for the subpath dependency ledger.

```text
t3-tui/
├── apps/tui/
│   ├── src/
│   │   ├── t3-bridge/     # Single anti-corruption boundary for @t3tools/{contracts,client-runtime,shared}
│   │   ├── platform/      # Discovery, auth, config, i18n, clipboard, SGR mouse/key & drag selection
│   │   ├── state/         # Router, RPC client, Hub/Session projections, crossSession.ts, modelOptions.ts & composer buffer
│   │   ├── ui/
│   │   │   ├── hub/       # HubView multi-session manager
│   │   │   ├── session/   # SessionView, MessageStream, Markdown, Composer, StatusBar, useSessionInput.ts, etc.
│   │   │   ├── overlays/  # New thread, model/effort/theme drawers, CrossSessionModal, diff, snooze, help & confirm
│   │   │   ├── hooks/     # Terminal resize hook and TerminalCursorAnchor (IME hardware cursor)
│   │   │   └── theme/     # Six built-in Claude Code themes & sparse override parser
│   │   ├── cli.ts         # CLI argument parser and doctor/list commands
│   │   └── main.tsx       # Entrypoint and Ink 8 alternate-screen render loop
│   ├── test/              # Node built-in test runner suites
│   └── tsdown.config.ts   # Standalone single-file bundle configuration
├── scripts/
│   ├── check-bridge-boundary.mjs
│   ├── sync-t3-workspace.mjs
│   ├── upgrade-t3.mjs     # Upstream t3code checker and one-command upgrader
│   ├── pack-release.mjs   # Offline tarball builder with isolated smoke test
│   └── install.sh         # Local install / uninstall script
├── .github/workflows/
│   ├── ci.yml
│   └── watch-t3-upstream.yml
├── INTEGRATION.md         # t3/ submodule upgrade playbook & subpath ledger
├── THIRD_PARTY_NOTICES.md # Embedded open-source license notices
└── t3/                    # Upstream pingdotgg/t3code submodule (pinned v0.1.18)
```

## Following Upstream T3 Code Releases

```bash
# Check for newer upstream release tags (read-only)
pnpm run upgrade:t3 -- --check

# Upgrade to the latest release tag (syncs workspace, updates docs & runs all gates)
pnpm run upgrade:t3 -- --latest

# Rebuild and update the local launcher after upgrading
sh scripts/install.sh --rebuild
```

The GitHub Actions workflow `.github/workflows/watch-t3-upstream.yml` checks upstream every Monday: passing upgrades open a PR automatically, and breaking upgrades open/update an issue with the upstream diff link and failure log. See [INTEGRATION.md](INTEGRATION.md) for the full checklist.

## Development Checks

```bash
pnpm run check:boundary   # Verify all @t3tools/* imports stay inside t3-bridge/
pnpm run typecheck        # Run tsrs --noEmit
pnpm run test             # Run unit tests
pnpm run build            # Build single-file dist/main.mjs via tsdown
pnpm run pack:release     # Build & smoke-test release/t3-tui-<version>.tgz
```

## License

This project is licensed under the [MIT License](LICENSE). Bundled upstream `pingdotgg/t3code` and third-party dependencies are also MIT-licensed; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [t3/LICENSE](t3/LICENSE).
