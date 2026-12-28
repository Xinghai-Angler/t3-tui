import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildAgentRelayPayload,
  filterCrossSessionCandidates,
  parseCrossSessionArgs,
  rankCrossSessionTargets,
  resolveCrossSessionTarget,
} from "../src/state/crossSession.ts";
import type { HubThreadRow } from "../src/state/hubProjection.ts";
import type { EnvironmentId } from "../src/t3-bridge/index.ts";

function makeRow(overrides: Partial<HubThreadRow> & { id: string; title: string }): HubThreadRow {
  return {
    shortId: overrides.id.slice(0, 8),
    projectId: "proj-1",
    projectTitle: "robot",
    branch: "main",
    providerInstanceId: "codex",
    providerBadge: "Codex",
    model: "gpt-6.3-astra",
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
    activityAtMs: 1_000,
    updatedAtIso: "2026-12-28T00:00:00.000Z",
    updatedAtMs: 1_000,
    ...overrides,
  };
}

describe("crossSession", () => {
  const rows: HubThreadRow[] = [
    makeRow({ id: "curr-0001-aaaa", title: "Current", activityAtMs: 9_999 }),
    makeRow({ id: "arch-0002-bbbb", title: "Archived", archived: true, activityAtMs: 9_000 }),
    makeRow({ id: "thread:subagent:c53731f5b78dce74", title: "Subagent", isSubagent: true, activityAtMs: 8_500 }),
    makeRow({ id: "actv-0003-cccc", title: "Active newer", activityAtMs: 5_000 }),
    makeRow({ id: "pinn-0004-dddd", title: "Pinned thread", pinned: true, activityAtMs: 2_000 }),
    makeRow({ id: "rcnt-0005-eeee", title: "Recent target", activityAtMs: 1_000 }),
    makeRow({
      id: "86a68ea1-1111-2222-3333-444455556666",
      title: "Codex worker",
      activityAtMs: 500,
    }),
    makeRow({
      id: "86a68ff2-1111-2222-3333-444455556666",
      title: "Codex helper",
      activityAtMs: 400,
    }),
  ];

  it("excludes current and archived threads and ranks alias > recent > pinned > active", () => {
    const ranked = rankCrossSessionTargets({
      threads: rows,
      currentThreadId: "curr-0001-aaaa",
      aliases: { codex: "86a68ea1", code2: "86a68ff2" },
      recentTargetIds: ["rcnt-0005-eeee"],
    });
    assert.deepEqual(
      ranked.map((c) => c.thread.id),
      [
        "86a68ea1-1111-2222-3333-444455556666",
        "86a68ff2-1111-2222-3333-444455556666",
        "rcnt-0005-eeee",
        "pinn-0004-dddd",
        "actv-0003-cccc",
      ],
    );
    assert.equal(ranked[0]?.token, "codex");
    assert.equal(ranked[2]?.token, "rcnt-000");

    const filtered = rankCrossSessionTargets({
      threads: rows,
      currentThreadId: "curr-0001-aaaa",
      aliases: { codex: "86a68ea1", code2: "86a68ff2" },
      query: "code helper",
    });
    assert.deepEqual(filtered.map((c) => c.thread.id), ["86a68ff2-1111-2222-3333-444455556666"]);

    const allRanked = rankCrossSessionTargets({
      threads: rows,
      currentThreadId: "curr-0001-aaaa",
      aliases: { codex: "86a68ea1", code2: "86a68ff2" },
    });
    assert.deepEqual(
      filterCrossSessionCandidates(allRanked, "code2").map((c) => c.alias),
      ["code2"],
    );
    assert.deepEqual(
      filterCrossSessionCandidates(allRanked, "code").map((c) => c.alias),
      ["codex", "code2", null, null, null],
    );
    assert.equal(filterCrossSessionCandidates(allRanked, "codex")[0]?.alias, "codex");
  });

  it("resolves exact alias, exact id, unique prefix, ambiguous prefix, and not_found", () => {
    const ranked = rankCrossSessionTargets({
      threads: rows,
      currentThreadId: "curr-0001-aaaa",
      aliases: { codex: "86a68ea1", code2: "86a68ff2" },
    });

    const byAlias = resolveCrossSessionTarget("CODEX", ranked);
    assert.equal(byAlias.kind, "ok");
    if (byAlias.kind === "ok") {
      assert.equal(byAlias.candidate.thread.id, "86a68ea1-1111-2222-3333-444455556666");
    }

    const byExactId = resolveCrossSessionTarget("pinn-0004-dddd", ranked);
    assert.equal(byExactId.kind, "ok");

    const byUniqueShort = resolveCrossSessionTarget("rcnt-", ranked);
    assert.equal(byUniqueShort.kind, "ok");

    const byAliasPrefix = resolveCrossSessionTarget("code2", ranked);
    assert.equal(byAliasPrefix.kind, "ok");

    const ambigId = resolveCrossSessionTarget("86a68", ranked);
    assert.equal(ambigId.kind, "ambiguous");
    if (ambigId.kind === "ambiguous") assert.equal(ambigId.matches.length, 2);

    const ambigAlias = resolveCrossSessionTarget("code", ranked);
    assert.equal(ambigAlias.kind, "ambiguous");

    assert.deepEqual(resolveCrossSessionTarget("missing", ranked), { kind: "not_found" });
    assert.deepEqual(resolveCrossSessionTarget("   ", ranked), { kind: "not_found" });
  });

  it("parses empty, target-only, single-line, and multiline args", () => {
    assert.equal(parseCrossSessionArgs(""), null);
    assert.equal(parseCrossSessionArgs("   \n "), null);
    assert.deepEqual(parseCrossSessionArgs("codex"), { targetSpec: "codex", message: "" });
    assert.deepEqual(parseCrossSessionArgs("  codex   check tests  "), {
      targetSpec: "codex",
      message: "check tests",
    });
    assert.deepEqual(parseCrossSessionArgs("codex\nline 1\nline 2"), {
      targetSpec: "codex",
      message: "line 1\nline 2",
    });
  });

  it("builds official ThreadContextRecord payload for agent relay", () => {
    const payload = buildAgentRelayPayload({
      environmentId: "env-123" as EnvironmentId,
      target: {
        id: "86a68ea1-1111-2222-3333-444455556666",
        shortId: "86a68ea1",
        title: "Codex worker",
      },
      message: "Please summarize the test failure.",
    });
    assert.equal(payload.context.version, 1);
    assert.equal(payload.context.records.length, 1);
    const rec = payload.context.records[0]!;
    assert.equal(rec.kind, "thread");
    assert.ok("threadId" in rec);
    assert.equal(rec.environmentId, "env-123");
    assert.equal(rec.threadId, "86a68ea1-1111-2222-3333-444455556666");
    assert.equal(rec.title, "Codex worker");
    assert.match(payload.text, /\[Codex worker\]\(t3-context:\/\/v1\/thread\//);
    assert.match(payload.text, /\(threadId: 86a68ea1-1111-2222-3333-444455556666\):\nPlease summarize/);
  });
});
