import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as DateTime from "effect/DateTime";
import {
  createFrameThrottler,
  formatTranscriptMarkdown,
  getNthLatestAssistantText,
  projectThreadToSessionView,
  summarizeContextBlocks,
} from "../src/state/sessionProjection.ts";
import {
  formatTokenCount,
  hasStatusBarHudRow,
  renderContextBar,
} from "../src/ui/session/StatusBar.tsx";
import type { OrchestrationV2ThreadProjection, ServerConfig } from "../src/t3-bridge/index.ts";

const now = DateTime.makeUnsafe("2026-12-27T12:00:00.000Z");

describe("sessionProjection", () => {
  it("maps turn items, pending requests, queued runs, and context usage", () => {
    const projection = {
      thread: {
        id: "t-1",
        projectId: "proj-1",
        title: "Refactor hub",
        branch: "feat/hub",
        providerInstanceId: "claudeAgent",
        modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4", options: [] },
        runtimeMode: "approval-required",
        interactionMode: "default",
      },
      runs: [
        {
          id: "run-1",
          status: "running",
          userMessageId: "msg-1",
          startedAt: now,
          requestedAt: now,
          queuePosition: null,
        },
        {
          id: "run-2",
          status: "queued",
          userMessageId: "msg-2",
          startedAt: null,
          requestedAt: now,
          queuePosition: 1,
        },
      ],
      providerThreads: [],
      providerTurns: [
        { tokenUsage: { usedTokens: 25_000, maxTokens: 100_000 } },
      ],
      attempts: [],
      contextTransfers: [],
      runtimeRequests: [
        { id: "req-1", kind: "command_execution", status: "pending" },
        { id: "req-2", kind: "user_input", status: "pending" },
      ],
      messages: [
        { id: "msg-1", text: "Fix build" },
        { id: "msg-2", text: "Then run tests" },
      ],
      checkpoints: [{ appRunOrdinal: 3 }],
      visibleTurnItems: [
        {
          sourceItemId: "i-1",
          item: { type: "user_message", messageId: "msg-1", text: "", startedAt: now, updatedAt: now },
        },
        {
          sourceItemId: "i-2",
          item: { type: "reasoning", text: "Checking build config", streaming: false },
        },
        {
          sourceItemId: "i-3",
          item: {
            type: "command_execution",
            input: "pnpm build",
            output: "Build complete\nDone in 2s",
            exitCode: 0,
            status: "completed",
          },
        },
        {
          sourceItemId: "i-4",
          item: {
            type: "file_change",
            operation: "update",
            fileName: "src/app.ts",
            additions: 4,
            deletions: 1,
            status: "completed",
          },
        },
        {
          sourceItemId: "i-5",
          item: {
            type: "subagent",
            providerInstanceId: "antigravity",
            prompt: "Review diff",
            status: "running",
          },
        },
        {
          sourceItemId: "i-6",
          item: {
            type: "compaction",
            beforeTokenCount: 90_000,
            afterTokenCount: 18_000,
            summary: "Compacted earlier turns",
          },
        },
        {
          sourceItemId: "i-7",
          item: { type: "system_notice", level: "warning", message: "Rate limited" },
        },
        {
          sourceItemId: "i-8",
          item: { type: "assistant_message", messageId: "msg-a", text: "All set.", streaming: false },
        },
        {
          sourceItemId: "i-9",
          item: {
            type: "approval_request",
            requestId: "req-1",
            requestKind: "command_execution",
            title: "Run rm",
            prompt: "Allow command?",
          },
        },
        {
          sourceItemId: "i-10",
          item: {
            type: "user_input_request",
            requestId: "req-2",
            questions: [{ id: "q1", header: "Target", question: "Which env?" }],
          },
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    const vm = projectThreadToSessionView(projection);
    assert.equal(vm.providerBadge, "Claude");
    assert.equal(vm.isRunning, true);
    assert.equal(vm.activeRunId, "run-1");
    assert.equal(vm.turnCount, 3);
    assert.equal(vm.contextPercent, 25);
    assert.deepEqual(vm.blocks.map((b) => b.kind), [
      "user",
      "thinking",
      "tool",
      "tool",
      "subagent",
      "compaction",
      "notice",
      "assistant",
    ]);
    assert.equal(vm.blocks[0]?.kind === "user" && vm.blocks[0].text, "Fix build");
    assert.equal(vm.blocks[1]?.kind === "thinking" && vm.blocks[1].durationSec, null);
    assert.equal(vm.blocks[2]?.kind === "tool" && vm.blocks[2].outputSummary, "Build complete (+1 lines)");
    assert.equal(vm.blocks[3]?.kind === "tool" && vm.blocks[3].outputSummary, "+4 / -1");
    assert.equal(vm.blocks[3]?.kind === "tool" && vm.blocks[3].isDiff, false);
    assert.equal(vm.blocks[4]?.kind === "subagent" && vm.blocks[4].providerBadge, "Agy");
    assert.equal(vm.pendingApprovals.length, 1);
    assert.equal(vm.pendingApprovals[0]?.title, "Run rm");
    assert.equal(vm.pendingQuestions.length, 1);
    assert.deepEqual(vm.queuedRuns, [{ runId: "run-2", text: "Then run tests" }]);
  });

  it("computes thinking durationSec and synthesizes file_change diff from oldStr/newStr", () => {
    const later = DateTime.makeUnsafe("2026-12-27T12:00:05.000Z");
    const projection = {
      thread: {
        id: "t-diff",
        projectId: "proj-1",
        title: "Diff test",
        branch: null,
        providerInstanceId: "claudeAgent",
        modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4", options: [] },
        runtimeMode: "approval-required",
        interactionMode: "default",
      },
      runs: [],
      providerThreads: [],
      providerTurns: [],
      attempts: [],
      contextTransfers: [],
      runtimeRequests: [],
      messages: [],
      checkpoints: [],
      visibleTurnItems: [
        {
          sourceItemId: "r-1",
          item: {
            type: "reasoning",
            text: "Checking diff",
            streaming: false,
            startedAt: now,
            completedAt: later,
          },
        },
        {
          sourceItemId: "f-1",
          item: {
            type: "file_change",
            operation: "update",
            fileName: "src/greet.ts",
            oldStr: 'console.log("World");',
            newStr: 'console.log("Claude");',
            status: "completed",
          },
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    const vm = projectThreadToSessionView(projection);
    assert.equal(vm.blocks[0]?.kind === "thinking" && vm.blocks[0].durationSec, 5);
    assert.equal(vm.blocks[1]?.kind === "tool" && vm.blocks[1].isDiff, true);
    assert.equal(
      vm.blocks[1]?.kind === "tool" && vm.blocks[1].detail,
      '-console.log("World");\n+console.log("Claude");',
    );
  });

  it("extracts nth latest reply, formats markdown export, and summarizes context blocks", () => {
    const projection = {
      thread: {
        id: "t-exp",
        projectId: "proj-1",
        title: "Export test",
        branch: "main",
        providerInstanceId: "claudeAgent",
        modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4", options: [] },
        runtimeMode: "approval-required",
        interactionMode: "default",
      },
      runs: [],
      providerThreads: [],
      providerTurns: [],
      attempts: [],
      contextTransfers: [],
      runtimeRequests: [],
      messages: [],
      checkpoints: [],
      visibleTurnItems: [
        { sourceItemId: "u1", item: { type: "user_message", messageId: "m1", text: "Hi", startedAt: now, updatedAt: now } },
        { sourceItemId: "a1", item: { type: "assistant_message", messageId: "m2", text: "First reply", streaming: false } },
        { sourceItemId: "t1", item: { type: "command_execution", input: "ls", output: "ok", exitCode: 0, status: "completed" } },
        { sourceItemId: "r1", item: { type: "reasoning", text: "Think", streaming: false } },
        { sourceItemId: "a2", item: { type: "assistant_message", messageId: "m3", text: "Second reply", streaming: false } },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    const vm = projectThreadToSessionView(projection);
    assert.deepEqual(getNthLatestAssistantText(vm.blocks, 1), { text: "Second reply", total: 2 });
    assert.deepEqual(getNthLatestAssistantText(vm.blocks, 2), { text: "First reply", total: 2 });
    assert.deepEqual(getNthLatestAssistantText(vm.blocks, 3), { text: null, total: 2 });

    const md = formatTranscriptMarkdown(vm);
    assert.ok(md.includes("# Export test"));
    assert.ok(md.includes("model: claude-sonnet-4 · provider: Claude · branch: main"));
    assert.ok(md.includes("## User\n\nHi"));
    assert.ok(md.includes("## Assistant\n\nSecond reply"));
    assert.ok(md.includes("- **Bash**: ls (ok)"));

    const stats = summarizeContextBlocks(vm.blocks);
    assert.equal(stats.user.count, 1);
    assert.equal(stats.assistant.count, 2);
    assert.equal(stats.tool.count, 1);
    assert.equal(stats.thinking.count, 1);
    assert.equal(stats.compaction.count, 0);
  });

  it("selects latest-ordinal active run and reports idle when all runs ended", () => {
    const base = {
      thread: {
        id: "t-2",
        projectId: "proj-1",
        title: "Ordinal test",
        branch: null,
        providerInstanceId: "claudeAgent",
        modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4", options: [] },
        runtimeMode: "approval-required",
        interactionMode: "default",
      },
      providerThreads: [],
      providerTurns: [],
      attempts: [],
      contextTransfers: [],
      runtimeRequests: [],
      messages: [],
      checkpoints: [],
      visibleTurnItems: [],
    };
    const activeVm = projectThreadToSessionView({
      ...base,
      runs: [
        { id: "run-1", ordinal: 1, status: "waiting", userMessageId: "m1", startedAt: now, requestedAt: now },
        { id: "run-2", ordinal: 2, status: "completed", userMessageId: "m2", startedAt: now, requestedAt: now },
        { id: "run-3", ordinal: 3, status: "running", userMessageId: "m3", startedAt: now, requestedAt: now },
      ],
    } as unknown as OrchestrationV2ThreadProjection);
    assert.equal(activeVm.isRunning, true);
    assert.equal(activeVm.activeRunId, "run-3");

    const idleVm = projectThreadToSessionView({
      ...base,
      runs: [
        { id: "run-1", ordinal: 1, status: "completed", userMessageId: "m1", startedAt: now, requestedAt: now },
        { id: "run-2", ordinal: 2, status: "interrupted", userMessageId: "m2", startedAt: now, requestedAt: now },
      ],
    } as unknown as OrchestrationV2ThreadProjection);
    assert.equal(idleVm.isRunning, false);
    assert.equal(idleVm.activeRunId, null);
  });

  it("coalesces rapid updates inside frame throttler", async () => {
    const emitted: number[] = [];
    const throttler = createFrameThrottler<number>((n) => emitted.push(n), 30);
    throttler.push(1);
    throttler.push(2);
    throttler.push(3);
    assert.deepEqual(emitted, [1]);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(emitted, [1, 3]);
    throttler.cancel();
  });

  it("derives context usage from providerThread.contextUsage and effort from selection/catalog", () => {
    const projection = {
      thread: {
        id: "t-agy",
        projectId: "proj-1",
        title: "Antigravity HUD test",
        branch: "main",
        providerInstanceId: "antigravity_account",
        activeProviderThreadId: "pt-1",
        modelSelection: {
          instanceId: "antigravity_account",
          model: "gemini-4-neon",
          options: [{ id: "thought_level", value: "xhigh" }],
        },
        runtimeMode: "approval-required",
        interactionMode: "default",
      },
      providerThreads: [
        {
          id: "pt-1",
          providerInstanceId: "antigravity_account",
          contextUsage: { usedTokens: 432_599, maxTokens: 1_048_576 },
          updatedAt: now,
        },
      ],
      providerTurns: [],
      runs: [],
      attempts: [],
      contextTransfers: [],
      runtimeRequests: [],
      messages: [],
      checkpoints: [],
      visibleTurnItems: [],
    } as unknown as OrchestrationV2ThreadProjection;

    const rawVm = projectThreadToSessionView(projection);
    assert.equal(rawVm.contextPercent, 41);
    assert.equal(rawVm.usedTokens, 432_599);
    assert.equal(rawVm.maxTokens, 1_048_576);
    assert.equal(rawVm.effort, "xhigh");

    const serverConfig = {
      providers: [
        {
          instanceId: "antigravity_account",
          models: [
            {
              slug: "gemini-4-neon",
              capabilities: {
                optionDescriptors: [
                  {
                    id: "thought_level",
                    type: "select",
                    role: "reasoning",
                    label: "Thought Level",
                    options: [{ id: "xhigh", label: "Extra" }],
                  },
                ],
              },
            },
          ],
        },
      ],
    } as unknown as ServerConfig;

    const catalogVm = projectThreadToSessionView(projection, serverConfig);
    assert.equal(catalogVm.effort, "Extra");

    assert.equal(formatTokenCount(1_048_576), "1M");
    assert.equal(formatTokenCount(1_500_000), "1.5M");
    assert.equal(formatTokenCount(432_599), "433k");
    assert.equal(formatTokenCount(999), "999");
    assert.equal(renderContextBar(41, 10), "████░░░░░░");
    assert.equal(renderContextBar(41, 0), "");
  });

  it("renders t3-context thread references cleanly in user messages", () => {
    const projection = {
      thread: {
        id: "t-ctx",
        projectId: "proj-1",
        title: "Context ref test",
        branch: null,
        providerInstanceId: "claudeAgent",
        modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [] },
        runtimeMode: "approval-required",
        interactionMode: "default",
      },
      providerThreads: [],
      providerTurns: [],
      runs: [],
      attempts: [],
      contextTransfers: [],
      runtimeRequests: [],
      messages: [],
      checkpoints: [],
      visibleTurnItems: [
        {
          sourceItemId: "u-ctx",
          item: {
            type: "user_message",
            messageId: "m-ctx",
            text: "Regarding [Codex worker](t3-context://v1/thread/thread_86a68ea1):\ncheck logs",
            startedAt: now,
            updatedAt: now,
          },
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    const vm = projectThreadToSessionView(projection);
    assert.equal(vm.blocks[0]?.kind, "user");
    if (vm.blocks[0]?.kind === "user") {
      assert.equal(vm.blocks[0].text, "Regarding [Thread: Codex worker]:\ncheck logs");
    }
  });

  it("extracts userHistory and filters automatic queued runs with guest text", () => {
    const projection = {
      thread: {
        id: "t-hist",
        projectId: "proj-1",
        title: "History test",
        branch: null,
        providerInstanceId: "claudeAgent",
        modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [] },
        runtimeMode: "approval-required",
        interactionMode: "default",
      },
      providerThreads: [],
      providerTurns: [],
      runs: [
        { id: "r-auto", ordinal: 1, status: "queued", userMessageId: "m-notif", queuePosition: 0 },
        { id: "r-guest", ordinal: 2, status: "queued", userMessageId: "m-guest", queuePosition: 1 },
      ],
      attempts: [],
      contextTransfers: [],
      runtimeRequests: [],
      messages: [
        { id: "m-1", role: "user", text: "first from web" },
        { id: "m-1-dup", role: "user", text: "first from web" },
        { id: "m-asst", role: "assistant", text: "reply" },
        { id: "m-notif", role: "user", text: "bg done", notification: { source: { kind: "system" } } },
        { id: "m-del", role: "user", text: "delegated", delegatedCompletion: { parentRunId: "r-0" } },
        { id: "m-sched", role: "user", text: "cron", scheduledTaskId: "s-1" },
        { id: "m-wf", role: "user", text: "script", workflowScript: true },
        { id: "m-agent", role: "user", text: "from peer agent", createdBy: "agent" },
        {
          id: "m-guest",
          role: "user",
          text: "[Guest]: follow up",
          context: { guest: { text: "follow up" } },
        },
      ],
      checkpoints: [],
      visibleTurnItems: [],
    } as unknown as OrchestrationV2ThreadProjection;

    const vm = projectThreadToSessionView(projection);
    assert.deepEqual(vm.userHistory, ["first from web", "follow up"]);
    assert.deepEqual(vm.queuedRuns, [{ runId: "r-guest", text: "follow up" }]);

    const emptyInfo = { model: "", effort: null, contextPercent: null, usedTokens: null, branch: null };
    assert.equal(
      hasStatusBarHudRow({ enabled: false, items: ["model"], contextBarWidth: 10, showTokenCounts: true }, emptyInfo),
      false,
    );
    assert.equal(
      hasStatusBarHudRow({ enabled: true, items: ["effort", "branch"], contextBarWidth: 10, showTokenCounts: true }, emptyInfo),
      false,
    );
    assert.equal(
      hasStatusBarHudRow({ enabled: true, items: ["model"], contextBarWidth: 10, showTokenCounts: true }, emptyInfo),
      true,
    );
    assert.equal(
      hasStatusBarHudRow(
        { enabled: true, items: ["context"], contextBarWidth: 10, showTokenCounts: true },
        { ...emptyInfo, usedTokens: 1200 },
      ),
      true,
    );
  });
});
