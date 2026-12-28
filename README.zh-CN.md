# t3-tui

[English](README.md) | 简体中文

面向 [T3 Code](https://github.com/pingdotgg/t3code)（当前锁定 `v0.1.18`，`54edf6af83e72fefa86c2977afdd762b9075101c`）的 Claude Code 风格双视图终端客户端。

仓库：<https://github.com/Xinghai-Angler/t3-tui>

通过 `apps/tui/src/t3-bridge/` 防腐层全量复用官方 `@t3tools/client-runtime`、`@t3tools/contracts` 和 `@t3tools/shared` 状态机，渲染层采用 React 19 + Ink 8 Alternate Screen。所有会话状态、流式输出、审批、队列消息和稍后处理状态均与桌面端 / Web / 移动端实时同步且唯一。

## 核心特性

- **双视图架构**
  - **Hub 多会话管理页**（默认入口）：按 `Needs You` / `Running` / `Active` / `Snoozed`（稍后处理）/ `Settled` / `Archived` 分组展示，使用稳定 `cursorKey` 与活动时间排序，流式刷新时指针不跳动。
  - **Claude Code 风格单会话页**：流式 Markdown 渲染（GFM 表格 CJK 宽字符对齐、代码块语法高亮）、工具调用与思考块折叠展开、固定底部活动状态行（不随消息流裁剪抖动）。
- **完整会话交互**
  - 支持视觉软换行（最多 6 行可视滚动）与真实终端硬件/IME 光标跟随的多行输入缓冲（`Shift+Enter` / `Ctrl+j` / `\`+`Enter` 换行，支持 Slash 命令、`/send` 目标补全与 `@file` 补全、粘贴保护、历史记录）。
  - 跨会话通信：支持 `/send`（`/to`，直发 RPC `message.dispatch` 并携带 `senderThreadId`）与 `/ask`（附带官方 `ThreadContextRecord` 交由当前 Agent 调 MCP 协作）；无参数打开独立选择与发送弹窗，常用会话可通过内联补全或 `aliases` 免弹窗直发。
  - 运行中支持消息入队、`↑` 撤回队尾消息到输入框编辑、`Ctrl+x` 取消、`Alt+Enter` 轮内引导（steer）、`Esc` 中断。
  - 内联权限审批与提问卡片（`1`/`2`/`3` 快速响应）、新建会话向导、模型与权限模式切换、只读 Git Diff 弹窗。
- **终端与主题体验**
  - 内置 6 套 Claude Code 主题：`dark`、`light`、`dark-daltonized`、`light-daltonized`、`dark-ansi`、`light-ansi`；正文沿用终端默认前景色，兼容 `~/.claude/settings.json` 与 `~/.claude/themes/*.json`。
  - 无需按 `Shift` 的全屏鼠标拖选高亮（DECSC/DECRC 叠加层）与 OSC 52 剪贴板复制；`copyOnSelect` 默认 `false`（拖选后按 `Ctrl+c` 复制），开启后松开鼠标自动复制。
  - 双击 `Ctrl+c` 安全退出，防止误关终端（后台 T3 服务端保持运行）。
- **零运行时依赖单文件发行**
  - 使用 `tsdown` 将 `@t3tools/*` 与全部纯 JS 运行依赖打进单个 `t3-tui.mjs`（仅需 Node.js `>= 22`），离线 `.tgz` 或一键脚本即可直接安装。

## 环境要求

- Node.js `>= 22`
- `pnpm`（仅从源码构建需要，仓库指定 `packageManager: pnpm@12.26.0`）
- 已运行的本地 `t3` 服务端（或通过 `--url` / `T3_URL` 指定远端服务端）

## 安装与快速开始

### 方式一：从源码构建并安装到本机（推荐）

```bash
git clone --recurse-submodules git@github.com:Xinghai-Angler/t3-tui.git
cd t3-tui
pnpm run sync:t3
pnpm install
sh scripts/install.sh
```

脚本会将自包含单文件安装到 `~/.t3/t3-tui/bin/t3-tui.mjs`，并在 `~/.local/bin/t3-tui` 生成启动入口。

- 源码更新后重新构建并安装：`sh scripts/install.sh --rebuild`
- 卸载（保留 `~/.t3/t3-tui/` 下的配置与会话凭据）：`sh scripts/install.sh --uninstall`

### 方式二：打包离线 tarball 安装 / 分发

```bash
pnpm run pack:release
# 生成 release/t3-tui-<version>.tgz（零运行时依赖，含 LICENSE 与 THIRD_PARTY_NOTICES.md）

# 使用 npm 全局安装（离线可用）
npm install -g ./release/t3-tui-0.1.0.tgz

# 或不依赖 npm，直接安装到 ~/.local/bin/t3-tui
sh scripts/install.sh --tarball ./release/t3-tui-0.1.0.tgz
```

### 启动与自检

```bash
t3-tui doctor   # 检查 Node、配置、主题、发现、认证与协议兼容性
t3-tui          # 默认打开 Hub 多会话视图
pnpm dev        # 仓库内开发模式运行（tsx）
```

## CLI 命令与连接参数

| 命令 | 说明 |
| --- | --- |
| `t3-tui [options]` | 打开多会话 Hub 视图（或由 `config.json` 的 `defaultView` 决定） |
| `t3-tui -c` / `t3-tui --continue` | 直接进入最近更新的非归档会话 |
| `t3-tui attach <id\|query>` | 按会话 ID 前缀或标题关键词直接打开单会话视图 |
| `t3-tui new [project]` | 启动后直接打开新建会话弹窗（可选预选项目） |
| `t3-tui doctor [options]` | 检查 Node 版本、配置、主题、服务发现、Token、协议与实时同步 |
| `t3-tui list [--json] [options]` | 列出当前 T3 服务端会话（支持 JSON 输出） |
| `t3-tui -h` / `t3-tui --help` | 打印帮助信息 |

### 连接参数与优先级

| 参数 / 环境变量 | 说明 |
| --- | --- |
| `--url <origin>` | 优先级 1：显式指定 T3 服务端地址 |
| `--token <token>` | Bearer Token 覆盖 |
| `--token-file <path>` | 从文件读取 Bearer Token |
| `--base-dir <dir>` | 指定 T3 数据目录（默认 `~/.t3`） |
| `T3_URL` | 优先级 2：服务端地址环境变量 |
| `T3_TOKEN` | Bearer Token 环境变量 |
| `T3_HOME` | 覆盖 T3 基础目录（默认 `~/.t3`） |
| `T3_TUI_CONFIG_DIR` | 覆盖 `t3-tui` 配置与凭据目录（默认 `<T3_HOME>/t3-tui`） |

未显式指定 `--url` 或 `T3_URL` 时，自动读取 `~/.t3/userdata/server-runtime.json` 发现本地运行中的服务端（并校验 PID 存活）。

> **数据隔离**：`t3-tui` 对 `~/.t3/userdata/` 仅做只读发现，不会写入桌面端数据库或配置；自身会话凭据与配置文件均存放在 `~/.t3/t3-tui/`。

## 配置说明

配置文件位于 `~/.t3/t3-tui/config.json`（可通过 `T3_TUI_CONFIG_DIR` 覆盖）。未知字段或非法类型会直接报错退出。

示例：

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

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `defaultView` | `"hub" \| "lastSession"` | `"hub"` | 无子命令启动时默认进入的视图 |
| `copyOnSelect` | `boolean` | `false` | `false`：直接拖选高亮后按 `Ctrl+c` 复制；`true`：松开鼠标自动通过 OSC 52 复制 |
| `theme` | `string` | 读取 `~/.claude/settings.json` 或 `dark` | 指定内置主题名或自定义主题名（优先于 Claude 配置） |
| `keybindings` | `{ hub?: string }` | 未设置 | 额外映射的返回 Hub 快捷键（支持 `F1`–`F12`、`Ctrl+<key>`、`Alt+<key>`），原内置 `F2`、`Ctrl+g` 与 `/hub` 均保留 |
| `hud` | `{ enabled?, items?, contextBarWidth?, showTokenCounts? }` | `enabled: true`、`items: ["model", "effort", "context"]`、`contextBarWidth: 10`、`showTokenCounts: true` | 配置单会话底部左侧模式行下方的 HUD；`items` 支持按顺序组合 `"model"`、`"effort"`、`"context"`、`"branch"`，`contextBarWidth` 为 `0..20` 的整数 |
| `aliases` | `Record<string, string>` | 未设置 | 常用会话别名映射（`1–32` 位 `[A-Za-z0-9._-]`、不区分大小写唯一 → 目标 thread ID 或前缀），用于 `/send` 与 `/ask` 免弹窗直发 |

## 快捷键与 Slash 命令

### Hub 视图

| 按键 | 功能 |
| --- | --- |
| `j` / `k` / `↑` / `↓` | 移动选择光标 |
| `g` / `G` | 跳转至顶部 / 底部 |
| `Enter` | 进入选中会话的单会话视图 |
| `/` | 按标题、项目、分支或 Provider 过滤会话 |
| `Tab` | 展开 / 折叠当前分组（如 `Settled`、`Archived`） |
| `n` | 新建会话（项目 / 分支 / Provider / 模型 / 权限模式） |
| `s` | 停止运行中的会话 |
| `p` | 置顶 / 取消置顶 |
| `z` | 稍后处理（Snooze）/ 唤醒会话 |
| `e` | 标记完成（Settle）/ 取消 |
| `a` | 归档 / 取消归档 |
| `x` | 删除会话（需二次确认） |
| `r` | 刷新连接状态 |
| `q` / 双击 `Ctrl+c` | 退出 `t3-tui`（后台服务保持运行） |

### Session 视图

| 按键 | 功能 |
| --- | --- |
| `/hub`（`/threads`, `/list`）/ `F2` / `Ctrl+g` | 返回 Hub 多会话视图（可通过 `keybindings.hub` 额外映射快捷键） |
| `Enter` | 发送消息（运行中自动加入队列） |
| `Alt+Enter` | 运行中轮内引导（steer）；空闲时换行 |
| `Shift+Enter` / `Ctrl+j` / `\`+`Enter` | 在输入框中插入换行 |
| `Shift+Tab` | 循环切换权限模式（`supervised` / `accept edits` / `auto` / `bypass permissions`） |
| `Alt+p` | 直接打开 `/model` 抽屉 |
| `Shift+↑` / `Shift+↓` | 直接调整推理 Effort 档位 |
| `Ctrl+s` | 暂存 / 恢复 / 交换当前输入草稿 |
| `Ctrl+_` | 撤销上一次输入编辑 |
| `Ctrl+o` | 展开 / 折叠工具输出与思考块 |
| `↑`（有队列消息时）/ `Ctrl+x` | 撤回最后一条队列消息到输入框编辑 / 取消该消息 |
| `Esc` / 双击 `Esc` | 补全菜单开启时关闭补全或中断运行轮次；空闲时双击清空输入框 |
| `1` / `2` / `3` | 快速响应内联权限审批卡片 |
| 鼠标滚轮 / 左键单击 | 滚动消息流 / 点击切换消息流与输入框焦点 |
| 鼠标直接拖选（无需 `Shift`） | 选中文本；开启 `copyOnSelect` 后松开自动复制，否则按 `Ctrl+c` 复制 |
| `Tab`（无弹窗时） | 在输入框与消息流滚动模式之间切换焦点 |
| `j` / `k` / `↑` / `↓` / `g` / `G` / `y`（消息流焦点） | 逐行滚动、跳转首尾、复制最新助手回复 |
| `i` / `Enter` / `Tab` / `Esc`（消息流焦点） | 返回输入框焦点 |
| `PgUp` / `PgDn` / `Ctrl+u/d` | 直接滚动消息流视口 |
| 双击 `Ctrl+c` | 退出 `t3-tui`（有未复制选区时首次 `Ctrl+c` 仅复制选区） |

> **VS Code 集成终端提示**：VS Code 默认会拦截 `Ctrl+g`（跳转行号），导致该快捷键无法传入终端。内置的 **`F2`** 与输入 **`/hub`**（`/list`、`/threads`）均可直接使用；如需额外映射快捷键，可在 `~/.t3/t3-tui/config.json` 中配置：
>
> ```json
> {
>   "keybindings": {
>     "hub": "Ctrl+]"
>   }
> }
> ```
>
> 若仍想让 `Ctrl+g` 透传到终端，也可在 VS Code `settings.json` 中加入：
>
> ```json
> "terminal.integrated.commandsToSkipShell": ["-workbench.action.gotoLine"]
> ```

### Slash 命令

| 命令 | 别名 | 说明 |
| --- | --- | --- |
| `/hub` | `/threads`, `/list` | 返回 Hub 多会话视图 |
| `/send [target] [msg]` | `/to` | 打开跨会话发送弹窗，或凭别名 / ID 前缀加消息直接跨会话投递 |
| `/ask [target] [msg]` | - | 附带官方 `ThreadContextRecord` 请当前 Agent 与目标会话协作 |
| `/new` | - | 打开新建会话弹窗 |
| `/clear` | - | 在当前项目开启一个全新会话 |
| `/model` | - | Claude Code 风格内联抽屉：`Tab` 切换 Provider 渠道，`←`/`→` 钳制调整推理 Effort，`/` 跨渠道过滤 |
| `/effort [level]` | - | Claude Code 风格横向 Effort 滑块（`←`/`→`）或直接切换推理强度 |
| `/mode` | - | 循环切换权限模式（同 `Shift+Tab`） |
| `/context` | - | 内联上下文用量与消息块统计抽屉 |
| `/copy [n]` | - | 复制最新（或倒数第 n 条）助手回复到剪贴板 |
| `/export [path]` | - | 导出会话记录为 Markdown（剪贴板或指定路径） |
| `/diff` | - | 打开只读 Git Diff 视图 |
| `/compact` | - | 压缩当前会话上下文 |
| `/stop` | - | 停止当前运行轮次 |
| `/theme [name]` | - | 带实时 Diff 预览的内联主题抽屉，或直接切换内置主题 |
| `/doctor` | - | 查看连接、同步状态、Provider 数量与当前主题 |
| `/help` | - | 双 Tab 内联帮助抽屉（`Shortcuts` / 可搜索直跑的 `Commands`） |
| `/exit` | `/quit` | 退出 `t3-tui`（后台服务保持运行） |

## 架构与目录结构

仅 `apps/tui/src/t3-bridge/` 允许导入 `@t3tools/*`（由 `pnpm run check:boundary` 强制校验），且只消费各包的公开 `exports`。子路径依赖台账见 [INTEGRATION.md](INTEGRATION.md)。

```text
t3-tui/
├── apps/tui/
│   ├── src/
│   │   ├── t3-bridge/     # 唯一防腐层：导出 @t3tools/{contracts,client-runtime,shared}
│   │   ├── platform/      # 服务发现、认证、配置、i18n、剪贴板、SGR 键鼠与全屏拖选
│   │   ├── state/         # 路由、RPC 客户端、Hub/Session 投影、crossSession.ts、modelOptions.ts 与多行输入缓冲
│   │   ├── ui/
│   │   │   ├── hub/       # HubView 多会话管理页面
│   │   │   ├── session/   # SessionView、MessageStream、Markdown、Composer、StatusBar、useSessionInput.ts 等
│   │   │   ├── overlays/  # 新建会话、模型/Effort/主题抽屉、CrossSessionModal、Diff、稍后处理、帮助与确认
│   │   │   ├── hooks/     # 终端尺寸 hook 与 TerminalCursorAnchor（IME 硬件光标锚点）
│   │   │   └── theme/     # Claude Code 6 套内置主题与自定义覆盖解析
│   │   ├── cli.ts         # CLI 参数解析与 doctor/list 子命令
│   │   └── main.tsx       # 入口与 Ink 8 Alternate Screen 渲染
│   ├── test/              # Node 内置测试
│   └── tsdown.config.ts   # 单文件自包含打包配置
├── scripts/
│   ├── check-bridge-boundary.mjs
│   ├── sync-t3-workspace.mjs
│   ├── upgrade-t3.mjs     # 上游 t3code 版本检测与一键升级
│   ├── pack-release.mjs   # 打包离线 .tgz 并执行隔离冒烟检查
│   └── install.sh         # 本机安装 / 卸载脚本
├── .github/workflows/
│   ├── ci.yml
│   └── watch-t3-upstream.yml
├── INTEGRATION.md         # t3/ submodule 升级流程与子路径依赖台账
├── THIRD_PARTY_NOTICES.md # 内嵌第三方开源组件声明
└── t3/                    # 上游 pingdotgg/t3code submodule (pinned v0.1.18)
```

## 跟随上游 T3 Code 更新

```bash
# 只读检测上游是否有新版本 tag
pnpm run upgrade:t3 -- --check

# 一键升级到最新正式版 tag（自动同步工作区、更新台账并跑完四道门禁）
pnpm run upgrade:t3 -- --latest

# 升级成功后更新本机命令
sh scripts/install.sh --rebuild
```

GitHub Actions 工作流 `.github/workflows/watch-t3-upstream.yml` 每周一自动检测上游新 tag：门禁通过自动提 PR，门禁失败自动提 Issue 并附 upstream diff 链接。完整排查流程见 [INTEGRATION.md](INTEGRATION.md)。

## 开发校验

```bash
pnpm run check:boundary   # 检查 @t3tools/* 导入是否全部收口在 t3-bridge/
pnpm run typecheck        # tsrs --noEmit 类型检查
pnpm run test             # 运行单元测试
pnpm run build            # tsdown 生成单文件 dist/main.mjs
pnpm run pack:release     # 打包 release/t3-tui-<version>.tgz 并冒烟验证
```

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。发行包内嵌的上游 `pingdotgg/t3code` 及其他第三方开源依赖同样采用 MIT 协议，完整声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [t3/LICENSE](t3/LICENSE)。
