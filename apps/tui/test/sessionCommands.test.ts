import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { CrossSessionCandidate } from "../src/state/crossSession.ts";
import type { EffortSpec } from "../src/state/modelOptions.ts";
import {
  executeSessionSlashCommand,
  type SessionSlashCommandContext,
} from "../src/state/sessionCommands.ts";
import type { SessionViewModel } from "../src/state/sessionProjection.ts";
import type { ModelSelection, ProviderInstanceId } from "../src/t3-bridge/index.ts";

function makeVm(overrides?: Partial<SessionViewModel>): SessionViewModel {
  return {
    threadId: "t-src",
    projectId: "proj-1",
    title: "Test Session",
    branch: "main",
    providerInstanceId: "codex",
    providerBadge: "Codex",
    model: "gpt-5",
    modelSelection: { instanceId: "codex" as ProviderInstanceId, model: "gpt-5", options: [] },
    effort: "medium",
    runtimeMode: "approval-required",
    interactionMode: "default",
    activeRunId: null,
    isRunning: false,
    runStartedAtMs: null,
    turnCount: 2,
    contextPercent: 20,
    usedTokens: 20_000,
    maxTokens: 100_000,
    blocks: [
      { kind: "user", id: "u1", text: "Hello", createdAtMs: 1 },
      { kind: "assistant", id: "a1", text: "First reply", streaming: false },
      { kind: "assistant", id: "a2", text: "Second reply", streaming: false },
    ],
    pendingApprovals: [],
    pendingQuestions: [],
    queuedRuns: [],
    userHistory: [],
    ...overrides,
  };
}

function makeCandidate(id: string, shortId: string, alias: string | null): CrossSessionCandidate {
  return {
    alias,
    recentRank: -1,
    token: alias ?? shortId,
    thread: {
      id,
      shortId,
      projectId: "proj-1",
      projectTitle: "Demo",
      title: `Thread ${shortId}`,
      branch: null,
      providerInstanceId: "codex",
      providerBadge: "Codex",
      model: "gpt-5",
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
      activityAtMs: 10,
      updatedAtIso: "2026-12-28T00:00:00.000Z",
      updatedAtMs: 10,
    },
  };
}

function makeCtx(overrides: Partial<SessionSlashCommandContext>) {
  const events: string[] = [];
  const copied: string[] = [];
  const statuses: (string | null)[] = [];
  const written: Array<{ path: string; content: string }> = [];
  let selectedModel: ModelSelection | null = null;
  let lastActionMsg: string | undefined;

  const ctx: SessionSlashCommandContext = {
    slash: { canonical: "/doctor", args: "" },
    threadId: "t-src",
    projectCwd: "/tmp",
    fallbackTitle: "Fallback",
    vm: makeVm(),
    syncStatus: "live",
    serverVersion: "0.1.18",
    origin: "http://127.0.0.1:3773",
    enabledProviders: 4,
    themeName: "dark",
    crossSessionCandidates: [],
    currentEffortSpec: null,
    setStatus: (msg) => statuses.push(msg),
    runAction: (_p, okMsg) => {
      lastActionMsg = okMsg;
      if (okMsg) events.push(`action:${okMsg}`);
    },
    onReturnToHub: () => events.push("hub"),
    onOpenNewThread: () => events.push("new"),
    onClearThread: (vm) => events.push(`clear:${vm.threadId}`),
    onOpenModelPicker: () => events.push("model"),
    onOpenEffortPicker: () => events.push("effortPicker"),
    onOpenDiff: () => events.push("diff"),
    onOpenContext: () => events.push("context"),
    onOpenTheme: (arg) => events.push(`theme:${arg}`),
    onOpenHelp: () => events.push("help"),
    onQuit: () => events.push("exit"),
    onOpenCrossSession: (opts) =>
      events.push(`crossOpen:${opts.initialMode}:${opts.initialTargetThreadId ?? opts.initialFilter ?? ""}`),
    onCrossSessionSend: (input) =>
      events.push(`crossSend:${input.mode}:${input.target.id}:${input.message}`),
    setModelSelection: async (_id, selection) => {
      selectedModel = selection;
    },
    setRuntimeMode: async () => {},
    sendCompact: async () => {},
    stopThread: async () => {},
    copy: (text) => {
      copied.push(text);
      return { ok: true, method: "osc52" };
    },
    writeFile: (filePath, content) => {
      written.push({ path: filePath, content });
    },
    ...overrides,
  };

  return {
    ctx,
    events,
    copied,
    statuses,
    written,
    getSelectedModel: () => selectedModel,
    getLastActionMsg: () => lastActionMsg,
  };
}

describe("sessionCommands", () => {
  it("handles /copy for latest, nth, invalid, and out-of-range indices", () => {
    const r1 = makeCtx({ slash: { canonical: "/copy", args: "" } });
    executeSessionSlashCommand(r1.ctx);
    assert.deepEqual(r1.copied, ["Second reply"]);
    assert.match(r1.statuses[0] ?? "", /Copied response #1/);

    const r2 = makeCtx({ slash: { canonical: "/copy", args: "2" } });
    executeSessionSlashCommand(r2.ctx);
    assert.deepEqual(r2.copied, ["First reply"]);

    const r3 = makeCtx({ slash: { canonical: "/copy", args: "0" } });
    executeSessionSlashCommand(r3.ctx);
    assert.deepEqual(r3.copied, []);
    assert.match(r3.statuses[0] ?? "", /Invalid \/copy index/);

    const r4 = makeCtx({ slash: { canonical: "/copy", args: "5" } });
    executeSessionSlashCommand(r4.ctx);
    assert.deepEqual(r4.copied, []);
    assert.match(r4.statuses[0] ?? "", /Only 2 assistant response/);
  });

  it("handles /export to clipboard, relative path, and ~/ expansion", () => {
    const dir = mkdtempSync(join(tmpdir(), "t3-tui-export-"));
    try {
      const rClip = makeCtx({ slash: { canonical: "/export", args: "" }, projectCwd: dir });
      executeSessionSlashCommand(rClip.ctx);
      assert.equal(rClip.copied.length, 1);
      assert.ok(rClip.copied[0]!.includes("# Test Session"));

      const rRel = makeCtx({
        slash: { canonical: "/export", args: "notes/out.md" },
        projectCwd: dir,
        writeFile: undefined,
      });
      executeSessionSlashCommand(rRel.ctx);
      const writtenPath = join(dir, "notes/out.md");
      assert.ok(readFileSync(writtenPath, "utf8").includes("## Assistant\n\nSecond reply"));
      assert.equal(rRel.statuses[0], `Exported transcript to ${writtenPath}`);

      const rHome = makeCtx({ slash: { canonical: "/export", args: "~/t3-export.md" } });
      executeSessionSlashCommand(rHome.ctx);
      assert.equal(rHome.written[0]?.path, join(homedir(), "t3-export.md"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles /effort valid, invalid, and fixed models", () => {
    const spec: EffortSpec = {
      descriptorId: "reasoning",
      label: "Reasoning",
      choices: [
        { id: "low", label: "Low" },
        { id: "high", label: "High" },
      ],
      defaultValue: "low",
    };

    const rOk = makeCtx({ slash: { canonical: "/effort", args: "high" }, currentEffortSpec: spec });
    executeSessionSlashCommand(rOk.ctx);
    assert.deepEqual(rOk.getSelectedModel()?.options, [{ id: "reasoning", value: "high" }]);
    assert.equal(rOk.getLastActionMsg(), "effort -> High (high)");

    const rBad = makeCtx({ slash: { canonical: "/effort", args: "turbo" }, currentEffortSpec: spec });
    executeSessionSlashCommand(rBad.ctx);
    assert.equal(rBad.getSelectedModel(), null);
    assert.match(rBad.statuses[0] ?? "", /Invalid effort "turbo"/);

    const rFixed = makeCtx({ slash: { canonical: "/effort", args: "high" }, currentEffortSpec: null });
    executeSessionSlashCommand(rFixed.ctx);
    assert.match(rFixed.statuses[0] ?? "", /no adjustable effort/);
  });

  it("handles /send empty, target-only, direct, ambiguous, and not-found cases", () => {
    const c1 = makeCandidate("thread-aaa", "aaa11111", "codex");
    const c2 = makeCandidate("thread-aab", "aab22222", null);
    const candidates = [c1, c2];

    const rEmpty = makeCtx({ slash: { canonical: "/send", args: "" }, crossSessionCandidates: candidates });
    executeSessionSlashCommand(rEmpty.ctx);
    assert.deepEqual(rEmpty.events, ["crossOpen:direct:"]);

    const rTarget = makeCtx({
      slash: { canonical: "/send", args: "codex" },
      crossSessionCandidates: candidates,
    });
    executeSessionSlashCommand(rTarget.ctx);
    assert.deepEqual(rTarget.events, ["crossOpen:direct:thread-aaa"]);

    const rDirect = makeCtx({
      slash: { canonical: "/ask", args: "codex status?" },
      crossSessionCandidates: candidates,
    });
    executeSessionSlashCommand(rDirect.ctx);
    assert.deepEqual(rDirect.events, ["crossSend:agent:thread-aaa:status?"]);

    const rAmb = makeCtx({
      slash: { canonical: "/send", args: "aa hi" },
      crossSessionCandidates: candidates,
    });
    executeSessionSlashCommand(rAmb.ctx);
    assert.match(rAmb.statuses[0] ?? "", /Ambiguous target "aa"/);

    const rMiss = makeCtx({
      slash: { canonical: "/send", args: "zzz hi" },
      crossSessionCandidates: candidates,
    });
    executeSessionSlashCommand(rMiss.ctx);
    assert.match(rMiss.statuses[0] ?? "", /No thread matched "zzz"/);
  });

  it("handles /doctor, /clear, /context, and /exit", () => {
    const rDoc = makeCtx({ slash: { canonical: "/doctor", args: "" } });
    executeSessionSlashCommand(rDoc.ctx);
    assert.equal(
      rDoc.statuses[0],
      "doctor: t3@0.1.18 (http://127.0.0.1:3773) · sync:live · 4 providers · theme:dark",
    );

    const rClear = makeCtx({ slash: { canonical: "/clear", args: "" } });
    executeSessionSlashCommand(rClear.ctx);
    assert.deepEqual(rClear.events, ["clear:t-src"]);

    const rCtx = makeCtx({ slash: { canonical: "/context", args: "" } });
    executeSessionSlashCommand(rCtx.ctx);
    assert.deepEqual(rCtx.events, ["context"]);

    const rExit = makeCtx({ slash: { canonical: "/exit", args: "" } });
    executeSessionSlashCommand(rExit.ctx);
    assert.deepEqual(rExit.events, ["exit"]);
  });
});
