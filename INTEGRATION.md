# T3 Code Integration Ledger (`t3/` Submodule)

Pinned upstream: `pingdotgg/t3code` tag **`v0.1.18`** (`54edf6af83e72fefa86c2977afdd762b9075101c`).

## Golden Rules

1. **Single Import Boundary**: Only files under `apps/tui/src/t3-bridge/` may import `@t3tools/*`. Enforced by `pnpm run check:boundary`.
2. **Public Package Exports Only**: Only consume public `exports` from `@t3tools/contracts/*`, `@t3tools/shared/*`, and `@t3tools/client-runtime/*`. Never import `t3/apps/*` runtime code and never apply private `exports-patch` files.
3. **Isolated Local Cache**: Only read `~/.t3/userdata/server-runtime.json` for discovery. Never write `~/.t3/userdata/statev2.sqlite` or Desktop files. Store `t3c` credentials and config under `~/.t3/t3c/` (override with `T3C_CONFIG_DIR`).

## Updating `t3/`

```bash
git -C t3 fetch --depth 1 origin tag <new-tag>
git -C t3 checkout <new-tag>
pnpm run sync:t3
pnpm install
pnpm run check:boundary
pnpm run typecheck
pnpm run test
```

## Subpath Dependency Ledger

| Package | Subpath | Bridge File | Purpose |
| --- | --- | --- | --- |
| `@t3tools/contracts` | `./baseSchemas`, `./environment`, `./environmentHttp`, `./orchestrationV2`, `./settings`, `./server`, `./model`, `./modelSelection`, `./provider`, `./providerInstance`, `./providerPolicy`, `./providerRuntime`, `./project`, `./auth`, `./checkpointDiff`, `./git`, `./chatAttachment`, `./rpc` | `contracts.ts` | Core wire schemas & types |
| `@t3tools/client-runtime` | `./connection`, `./platform`, `./rpc`, `./authorization`, `./relay`, `./operations`, `./environment` | `connection.ts` | Official connection layer, RPC, descriptor, compatibility & persistence services |
| `@t3tools/client-runtime` | `./state/orchestration`, `./state/server`, `./state/shell`, `./state/threads`, `./state/thread-list`, `./state/thread-inbox`, `./state/thread-settled`, `./state/thread-groups`, `./state/thread-execution`, `./state/thread-requests`, `./state/pending-user-input`, `./state/composer-dispatch`, `./state/context-window`, `./state/models`, `./state/provider-instance-display`, `./state/shared-settings`, `./state/subagent-display`, `./state/connections` | `state.ts` | Official client state machines & projections |
| `@t3tools/client-runtime` | `./work-log/thread-feed`, `./work-log/tool-presentation`, `./work-log/command-label`, `./work-log/run-folds`, `./work-log/item-detail`, `./work-log/user-input` | `workLog.ts` | Timeline aggregation & tool presentation helpers |
| `@t3tools/shared` | `./composerTrigger`, `./composerInlineTokens`, `./composerContextReferences`, `./composerPullRequestMatches`, `./assistantCitations`, `./toolActivity`, `./messageTimestamp`, `./formatBytes`, `./semver`, `./orchestrationV2ThreadError`, `./markdownMath` | `shared.ts` | Shared trigger/token/activity/format helpers (`markdownMath` provides mdast `inlineMath` augmentation) |
