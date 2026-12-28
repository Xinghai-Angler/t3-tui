# T3 Code Integration Ledger (`t3/` Submodule)

Pinned upstream: `pingdotgg/t3code` tag **`v0.1.18`** (`54edf6af83e72fefa86c2977afdd762b9075101c`).

## Golden Rules

1. **Single Import Boundary**: Only files under `apps/tui/src/t3-bridge/` may import `@t3tools/*`. Enforced by `pnpm run check:boundary`.
2. **Public Package Exports Only**: Only consume public `exports` from `@t3tools/contracts/*`, `@t3tools/shared/*`, and `@t3tools/client-runtime/*`. Never import `t3/apps/*` runtime code and never apply private `exports-patch` files.
3. **Isolated Local Cache**: Only read `~/.t3/userdata/server-runtime.json` for discovery. Never write `~/.t3/userdata/statev2.sqlite` or Desktop files. Store `t3-tui` credentials and config under `~/.t3/t3-tui/` (override with `T3_TUI_CONFIG_DIR`).

## 跟随上游 T3 Code 更新方案

### 1. 检测上游新版本（只读）

```bash
pnpm run upgrade:t3 -- --check
# 机器可读输出
pnpm run upgrade:t3 -- --check --json
```

### 2. 一键本地跟随升级

```bash
# 升级到最新正式版 tag
pnpm run upgrade:t3 -- --latest

# 或指定版本 tag
pnpm run upgrade:t3 -- v0.1.19
```

脚本会自动执行：
1. `git -C t3 fetch --depth 1 origin tag <tag> && git -C t3 checkout <tag>`
2. 同步更新 `INTEGRATION.md`、`README.md`、`THIRD_PARTY_NOTICES.md` 中的锁定 tag 与 SHA
3. `node scripts/sync-t3-workspace.mjs`（重新生成 `pnpm-workspace.yaml` 闭包与 patch 引用）
4. `pnpm install`
5. 四道验证门禁：`check:boundary`、`typecheck`、`test`、`build`

### 3. 四层变更排查清单（若门禁失败）

1. **依赖与 workspace 变更**：核对 `scripts/sync-t3-workspace.mjs` 输出的 `pnpm-workspace.yaml` 与 `catalog` 键是否变化。
2. **防腐层接口变更**：集中排查 `apps/tui/src/t3-bridge/` 的类型报错，并按新导出更新下方的子路径依赖台账。
3. **协议与行为回归**：运行 `pnpm run test` 后执行 `t3-tui doctor`，确认 `orchestrationProtocolVersion` 与本地运行中的 `t3` 服务端兼容。
4. **许可证核对**：比对 `t3/LICENSE` 是否有变化，如有更新同步刷新 `THIRD_PARTY_NOTICES.md`。

### 4. CI 每周自动巡检

- `.github/workflows/ci.yml`：每次 push / PR 自动执行 `check:boundary`、`typecheck`、`test`、`build`、`pack:release`。
- `.github/workflows/watch-t3-upstream.yml`：每周一 02:00 UTC（及手动 `workflow_dispatch`）自动检测 `pingdotgg/t3code` 新 tag 并尝试升级：
  - 全部门禁通过 → 自动提交分支 `chore/bump-t3-<tag>` 并创建 PR；
  - 任一门禁失败 → 自动创建/评论 Issue 并附带 upstream compare 链接与失败日志尾部，提示按 `apps/tui/src/t3-bridge/` 适配。

### 5. 升级后更新本机命令

```bash
sh scripts/install.sh --rebuild
```

## Subpath Dependency Ledger

| Package | Subpath | Bridge File | Purpose |
| --- | --- | --- | --- |
| `@t3tools/contracts` | `./baseSchemas`, `./environment`, `./environmentHttp`, `./orchestrationV2`, `./settings`, `./server`, `./model`, `./modelSelection`, `./provider`, `./providerInstance`, `./providerPolicy`, `./providerRuntime`, `./project`, `./auth`, `./checkpointDiff`, `./git`, `./chatAttachment`, `./rpc` | `contracts.ts` | Core wire schemas & types |
| `@t3tools/client-runtime` | `./connection`, `./platform`, `./rpc`, `./authorization`, `./relay`, `./operations`, `./environment` | `connection.ts` | Official connection layer, RPC, descriptor, compatibility & persistence services |
| `@t3tools/client-runtime` | `./state/orchestration`, `./state/server`, `./state/shell`, `./state/threads`, `./state/thread-list`, `./state/thread-inbox`, `./state/thread-settled`, `./state/thread-groups`, `./state/thread-execution`, `./state/thread-requests`, `./state/pending-user-input`, `./state/composer-dispatch`, `./state/context-window`, `./state/models`, `./state/provider-instance-display`, `./state/shared-settings`, `./state/subagent-display`, `./state/connections` | `state.ts` | Official client state machines & projections |
| `@t3tools/client-runtime` | `./work-log/thread-feed`, `./work-log/tool-presentation`, `./work-log/command-label`, `./work-log/run-folds`, `./work-log/item-detail`, `./work-log/user-input` | `workLog.ts` | Timeline aggregation & tool presentation helpers |
| `@t3tools/shared` | `./composerTrigger`, `./composerInlineTokens`, `./composerContextReferences`, `./composerPullRequestMatches`, `./assistantCitations`, `./toolActivity`, `./messageTimestamp`, `./formatBytes`, `./semver`, `./orchestrationV2ThreadError`, `./markdownMath` | `shared.ts` | Shared trigger/token/activity/format helpers (`markdownMath` provides mdast `inlineMath` augmentation) |
