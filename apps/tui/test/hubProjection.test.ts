import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as DateTime from "effect/DateTime";
import {
  filterHubRows,
  formatProviderBadge,
  formatRelativeTime,
  formatShortId,
  getHubDisplayLineKey,
  groupHubRows,
  projectSnapshotToHubRows,
  type HubThreadRow,
} from "../src/state/hubProjection.ts";
import { DEFAULT_COLLAPSED_GROUPS } from "../src/state/router.ts";
import { ensureI18nInitialized } from "../src/platform/i18n.ts";
import { buildProviderChannels } from "../src/ui/overlays/ModelPickerModal.tsx";
import type { OrchestrationV2ShellSnapshot, ServerConfig } from "../src/t3-bridge/index.ts";

function makeRow(overrides: Partial<HubThreadRow> & { id: string }): HubThreadRow {
  return {
    shortId: formatShortId(overrides.id),
    projectId: "proj-1",
    projectTitle: "robot",
    title: "Untitled",
    branch: "main",
    providerInstanceId: "claudeAgent",
    providerBadge: formatProviderBadge("claudeAgent"),
    model: "claude-sonnet-4",
    runtimeMode: "approval-required",
    state: "idle",
    pendingKind: null,
    pinned: false,
    pinnedAtMs: 0,
    pinOrderKey: null,
    snoozed: false,
    snoozedUntilIso: null,
    snoozedUntilMs: 0,
    snoozedAtMs: 0,
    snoozeLabel: null,
    settled: false,
    settledAtMs: 0,
    archived: false,
    activityAtMs: 1000,
    updatedAtIso: "2026-12-27T00:00:00.000Z",
    updatedAtMs: 1000,
    ...overrides,
  };
}

describe("hubProjection", () => {
  it("formats provider badges, short IDs, and relative times", () => {
    assert.equal(formatProviderBadge("claudeAgent"), "Claude");
    assert.equal(formatProviderBadge("antigravity-1"), "Agy");
    assert.equal(formatProviderBadge("agy"), "Agy");
    assert.equal(formatProviderBadge("codex"), "Codex");
    assert.equal(formatProviderBadge("customProviderLongName"), "customPr");

    assert.equal(formatShortId("mcp:launch:12345678-abcd"), "12345678");
    assert.equal(formatShortId("thread:subagent:c53731f5b78dce74"), "c53731f5");
    assert.equal(formatShortId("abcdef01-2345"), "abcdef01");

    const siblingProviders = [
      { instanceId: "antigravity", driver: "antigravity", displayName: "Antigravity", enabled: true },
      { instanceId: "antigravity_account", driver: "antigravity", displayName: "Antigravity account", enabled: true },
      { instanceId: "codex", driver: "codex", displayName: "Codex", enabled: true },
    ] as unknown as ServerConfig["providers"];
    assert.equal(formatProviderBadge("antigravity", siblingProviders), "Antigravity");
    assert.equal(formatProviderBadge("antigravity_account", siblingProviders), "Antigravity account");
    assert.equal(formatProviderBadge("codex", siblingProviders), "Codex");
    const singleAgyProviders = [
      { instanceId: "antigravity", driver: "antigravity", displayName: "Antigravity", enabled: true },
      { instanceId: "antigravity_account", driver: "antigravity", displayName: "Antigravity account", enabled: false },
    ] as unknown as ServerConfig["providers"];
    assert.equal(formatProviderBadge("antigravity", singleAgyProviders), "Agy");

    const channels = buildProviderChannels({
      providers: [
        {
          instanceId: "antigravity",
          driver: "antigravity",
          displayName: "Antigravity",
          enabled: true,
          models: [{ slug: "gemini-4-neon", name: "Gemini 4 Neon" }],
        },
        {
          instanceId: "antigravity_account",
          driver: "antigravity",
          displayName: "Antigravity account",
          enabled: true,
          models: [{ slug: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" }],
        },
      ],
    } as unknown as ServerConfig);
    assert.deepEqual(
      channels.map((ch) => [ch.instanceId, ch.displayName, ch.models.map((m) => m.modelSlug)]),
      [
        ["antigravity", "Antigravity", ["gemini-4-neon"]],
        ["antigravity_account", "Antigravity account", ["gemini-pro-orchestrator-neon"]],
      ],
    );

    const now = 10_000_000_000;
    assert.equal(formatRelativeTime(now - 30_000, now), "now");
    assert.equal(formatRelativeTime(now - 5 * 60_000, now), "5m");
    assert.equal(formatRelativeTime(now - 3 * 3600_000, now), "3h");
    assert.equal(formatRelativeTime(now - 2 * 86_400_000, now), "2d");
    assert.equal(formatRelativeTime(now - 45 * 86_400_000, now), "1mo");
    assert.equal(formatRelativeTime(0, now), "");
  });

  it("filters rows across multi-token queries", () => {
    const rows = [
      makeRow({ id: "t1", title: "Fix motor loop", projectTitle: "robot", providerBadge: "Claude", providerInstanceId: "claudeAgent" }),
      makeRow({ id: "t2", title: "Design TUI hub", projectTitle: "t3c", providerBadge: "Agy", providerInstanceId: "antigravity" }),
    ];
    assert.equal(filterHubRows(rows, "").length, 2);
    assert.deepEqual(filterHubRows(rows, "agy tui").map((r) => r.id), ["t2"]);
    assert.deepEqual(filterHubRows(rows, "robot loop").map((r) => r.id), ["t1"]);
    assert.equal(filterHubRows(rows, "nonexistent").length, 0);
  });

  it("groups snoozed (expanded by default) between active and settled and produces stable line keys", () => {
    const rows = [
      makeRow({ id: "needs", state: "needs-you", pendingKind: "approval" }),
      makeRow({ id: "run", state: "running" }),
      makeRow({ id: "pin", pinned: true }),
      makeRow({ id: "act" }),
      makeRow({ id: "snz-timed", snoozed: true, snoozedUntilMs: 2000, snoozeLabel: "2h" }),
      makeRow({ id: "snz-inf", snoozed: true, snoozedUntilMs: 99999, snoozeLabel: "∞" }),
      makeRow({ id: "set", settled: true }),
      makeRow({ id: "arc", archived: true, title: "Old archived task" }),
    ];

    const grouped = groupHubRows(rows, "", DEFAULT_COLLAPSED_GROUPS);
    assert.deepEqual(
      grouped.groups.map((g) => g.key),
      ["needs-you", "running", "pinned", "active", "snoozed", "settled", "archived"],
    );
    assert.deepEqual(grouped.counts, { needsYou: 1, running: 1, snoozed: 2, total: 7 });

    const visibleThreadIds = grouped.displayLines
      .filter((l) => l.kind === "thread")
      .map((l) => l.thread.id);
    assert.deepEqual(visibleThreadIds, ["needs", "run", "pin", "act", "snz-timed", "snz-inf"]);

    assert.equal(getHubDisplayLineKey(grouped.displayLines[0]!), "group:needs-you");
    assert.equal(getHubDisplayLineKey(grouped.displayLines[1]!), "thread:needs");

    const filtered = groupHubRows(rows, "archived", DEFAULT_COLLAPSED_GROUPS);
    assert.equal(filtered.groups.length, 1);
    assert.equal(filtered.groups[0]?.collapsed, false);
    assert.equal(filtered.displayLines.length, 2);
  });

  it("uses official effectiveSnoozed and stable activityAtMs so streaming updatedAt never reorders rows", async () => {
    await ensureI18nInitialized();
    const nowMs = Date.parse("2026-12-28T00:00:00.000Z");
    const makeThread = (overrides: Record<string, unknown>) => ({
      id: "t",
      projectId: "p1",
      title: "Thread",
      branch: "main",
      providerInstanceId: "codex",
      modelSelection: { instanceId: "codex", model: "gpt-6.3-astra", options: [] },
      runtimeMode: "full-access",
      status: "running",
      pendingRuntimeRequest: null,
      latestUserMessageAt: null,
      latestRunRequestedAt: null,
      latestRunStartedAt: null,
      latestRunCompletedAt: null,
      createdAt: DateTime.makeUnsafe("2026-12-27T00:00:00.000Z"),
      updatedAt: DateTime.makeUnsafe("2026-12-27T00:00:00.000Z"),
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      snoozedAt: null,
      snoozedUntil: null,
      pinnedAt: null,
      pinOrderKey: null,
      deletedAt: null,
      ...overrides,
    });

    const snapshot = {
      projects: [{ id: "p1", title: "robot", workspaceRoot: "/tmp/robot" }],
      threads: [
        makeThread({
          id: "run-older",
          latestRunStartedAt: DateTime.makeUnsafe("2026-12-27T10:00:00.000Z"),
          // Newer updatedAt from streaming delta must NOT jump ahead of run-newer!
          updatedAt: DateTime.makeUnsafe("2026-12-27T23:59:59.000Z"),
        }),
        makeThread({
          id: "run-newer",
          latestRunStartedAt: DateTime.makeUnsafe("2026-12-27T12:00:00.000Z"),
          updatedAt: DateTime.makeUnsafe("2026-12-27T12:01:00.000Z"),
        }),
        makeThread({
          id: "snz-indef",
          status: "completed",
          snoozedAt: DateTime.makeUnsafe("2026-12-27T20:00:00.000Z"),
          snoozedUntil: DateTime.makeUnsafe("9999-12-31T23:59:59.000Z"),
        }),
        makeThread({
          id: "snz-expired",
          status: "completed",
          snoozedAt: DateTime.makeUnsafe("2026-12-27T10:00:00.000Z"),
          snoozedUntil: DateTime.makeUnsafe("2026-12-27T11:00:00.000Z"),
        }),
        makeThread({
          id: "snz-2h",
          status: "completed",
          snoozedAt: DateTime.makeUnsafe("2026-12-27T23:00:00.000Z"),
          snoozedUntil: DateTime.makeUnsafe("2026-12-28T02:00:00.000Z"),
        }),
        makeThread({
          id: "snz-needs-you",
          status: "waiting",
          pendingRuntimeRequest: {
            kind: "approval",
            createdAt: DateTime.makeUnsafe("2026-12-27T23:30:00.000Z"),
          },
          snoozedAt: DateTime.makeUnsafe("2026-12-27T22:00:00.000Z"),
          snoozedUntil: DateTime.makeUnsafe("9999-12-31T23:59:59.000Z"),
        }),
        makeThread({
          id: "settled-override",
          status: "completed",
          settledOverride: "settled",
          settledAt: DateTime.makeUnsafe("2026-12-27T18:00:00.000Z"),
        }),
      ],
    } as unknown as OrchestrationV2ShellSnapshot;

    const rows = projectSnapshotToHubRows(snapshot, nowMs);
    const byId = new Map(rows.map((r) => [r.id, r]));

    assert.equal(byId.get("snz-indef")?.snoozed, true);
    assert.equal(byId.get("snz-indef")?.snoozeLabel, "∞");
    assert.equal(byId.get("snz-2h")?.snoozed, true);
    assert.equal(byId.get("snz-2h")?.snoozeLabel, "2h");
    assert.equal(byId.get("snz-expired")?.snoozed, false);
    assert.equal(byId.get("snz-needs-you")?.snoozed, false);
    assert.equal(byId.get("snz-needs-you")?.state, "needs-you");
    assert.equal(byId.get("settled-override")?.settled, true);

    const grouped = groupHubRows(rows, "", DEFAULT_COLLAPSED_GROUPS);
    const running = grouped.groups.find((g) => g.key === "running")!;
    assert.deepEqual(
      running.items.map((r) => r.id),
      ["run-newer", "run-older"],
    );
    const snoozed = grouped.groups.find((g) => g.key === "snoozed")!;
    assert.deepEqual(
      snoozed.items.map((r) => r.id),
      ["snz-2h", "snz-indef"],
    );

    const extraArchived = [
      makeThread({
        id: "arch-remote",
        status: "completed",
        archivedAt: DateTime.makeUnsafe("2026-12-27T19:00:00.000Z"),
      }),
    ] as unknown as OrchestrationV2ShellSnapshot["threads"];
    const mergedRows = projectSnapshotToHubRows(snapshot, nowMs, extraArchived);
    const mergedGrouped = groupHubRows(mergedRows, "", DEFAULT_COLLAPSED_GROUPS);
    assert.deepEqual(
      mergedGrouped.groups.find((g) => g.key === "archived")?.items.map((r) => r.id),
      ["arch-remote"],
    );
  });
});
