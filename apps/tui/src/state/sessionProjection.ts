import * as DateTime from "effect/DateTime";
import {
  T3ComposerContext,
  T3State,
  type ModelSelection,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
  type OrchestrationV2UserInputQuestion,
  type ProviderApprovalDecision,
  type RunId,
  type RuntimeRequestId,
  type RuntimeMode,
  type ServerConfig,
} from "../t3-bridge/index.ts";
import { formatProviderBadge } from "./hubProjection.ts";

export const RUNTIME_MODES: readonly {
  readonly value: RuntimeMode;
  readonly label: string;
  readonly statusLabel: string;
  readonly tone: "secondaryText" | "autoAccept" | "warning" | "planMode";
}[] = [
  {
    value: "approval-required",
    label: "Supervised (approval-required)",
    statusLabel: "supervised (shift+tab to cycle)",
    tone: "secondaryText",
  },
  {
    value: "auto-accept-edits",
    label: "Auto accept edits",
    statusLabel: "⏵⏵ accept edits on (shift+tab to cycle)",
    tone: "autoAccept",
  },
  {
    value: "auto",
    label: "Auto",
    statusLabel: "⏵⏵ auto mode on (shift+tab to cycle)",
    tone: "warning",
  },
  {
    value: "full-access",
    label: "Full access (bypass permissions)",
    statusLabel: "⏵⏵ bypass permissions on (shift+tab to cycle)",
    tone: "autoAccept",
  },
];

export type ToolBlockStatus = "running" | "done" | "error";

export type SessionDisplayBlock =
  | {
      readonly kind: "user";
      readonly id: string;
      readonly text: string;
      readonly createdAtMs: number;
    }
  | {
      readonly kind: "assistant";
      readonly id: string;
      readonly text: string;
      readonly streaming: boolean;
    }
  | {
      readonly kind: "thinking";
      readonly id: string;
      readonly text: string;
      readonly streaming: boolean;
      readonly durationSec: number | null;
    }
  | {
      readonly kind: "tool";
      readonly id: string;
      readonly toolName: string;
      readonly summary: string;
      readonly detail: string | null;
      readonly outputSummary: string | null;
      readonly status: ToolBlockStatus;
      readonly isDiff?: boolean;
    }
  | {
      readonly kind: "subagent";
      readonly id: string;
      readonly providerBadge: string;
      readonly prompt: string;
      readonly progress: string | null;
      readonly result: string | null;
      readonly status: ToolBlockStatus;
    }
  | {
      readonly kind: "notice";
      readonly id: string;
      readonly message: string;
      readonly level: "info" | "warning" | "error";
    }
  | {
      readonly kind: "compaction";
      readonly id: string;
      readonly summary: string;
    };

export interface PendingApprovalCard {
  readonly requestId: RuntimeRequestId;
  readonly kind: string;
  readonly title: string;
  readonly detail: string;
  readonly options: readonly {
    readonly decision: ProviderApprovalDecision;
    readonly label: string;
  }[];
}

export interface PendingQuestionCard {
  readonly requestId: RuntimeRequestId;
  readonly questions: readonly OrchestrationV2UserInputQuestion[];
}

export interface QueuedMessageRow {
  readonly runId: RunId;
  readonly text: string;
}

export interface SessionViewModel {
  readonly threadId: string;
  readonly projectId: string;
  readonly title: string;
  readonly branch: string | null;
  readonly providerInstanceId: string;
  readonly providerBadge: string;
  readonly model: string;
  readonly modelSelection: ModelSelection;
  readonly effort: string | null;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: string;
  readonly activeRunId: RunId | null;
  readonly isRunning: boolean;
  readonly runStartedAtMs: number | null;
  readonly turnCount: number;
  readonly contextPercent: number | null;
  readonly usedTokens: number | null;
  readonly maxTokens: number | null;
  readonly blocks: readonly SessionDisplayBlock[];
  readonly pendingApprovals: readonly PendingApprovalCard[];
  readonly pendingQuestions: readonly PendingQuestionCard[];
  readonly queuedRuns: readonly QueuedMessageRow[];
  readonly userHistory: readonly string[];
}

function formatUserMessageText(raw: string): string {
  return T3ComposerContext.replaceComposerContextReferences(
    raw,
    (occ) => `[${occ.kind === "thread" ? "Thread" : occ.kind}: ${occ.label}]`,
  );
}

function summarizeLines(text: string | undefined, maxLen = 96): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const lines = trimmed.split(/\r?\n/);
  const first = (lines[0] ?? "").trim();
  const clipped = first.length > maxLen ? `${first.slice(0, maxLen - 1)}…` : first;
  if (lines.length > 1) {
    return `${clipped} (+${lines.length - 1} lines)`;
  }
  return clipped;
}

function itemStatusToToolStatus(status: string, failed = false): ToolBlockStatus {
  if (failed || status === "failed" || status === "error") return "error";
  if (status === "running" || status === "pending" || status === "in_progress" || status === "streaming") {
    return "running";
  }
  return "done";
}

function extractCommandSummary(input: string, maxLen = 88): string {
  const flat = input.replace(/\s+/g, " ").trim();
  return flat.length > maxLen ? `${flat.slice(0, maxLen - 1)}…` : flat;
}

function mapTurnItemToBlock(
  entry: OrchestrationV2ProjectedTurnItem,
  messageTextById: ReadonlyMap<string, string>,
): SessionDisplayBlock | null {
  const item: OrchestrationV2TurnItem = entry.item;
  const id = entry.sourceItemId;

  switch (item.type) {
    case "user_message": {
      const rawText = item.text || messageTextById.get(item.messageId) || "";
      if (!rawText.trim()) return null;
      return {
        kind: "user",
        id,
        text: formatUserMessageText(rawText),
        createdAtMs: item.startedAt ? DateTime.toEpochMillis(item.startedAt) : DateTime.toEpochMillis(item.updatedAt),
      };
    }
    case "assistant_message": {
      const text = item.text || messageTextById.get(item.messageId) || "";
      if (!text && !item.streaming) return null;
      return {
        kind: "assistant",
        id,
        text,
        streaming: item.streaming,
      };
    }
    case "reasoning": {
      if (!item.text.trim() && !item.streaming) return null;
      let durationSec: number | null = null;
      if (item.startedAt && item.completedAt) {
        const startMs = DateTime.toEpochMillis(item.startedAt);
        const endMs = DateTime.toEpochMillis(item.completedAt);
        if (endMs >= startMs) {
          durationSec = Math.max(1, Math.round((endMs - startMs) / 1000));
        }
      }
      return {
        kind: "thinking",
        id,
        text: item.text,
        streaming: item.streaming,
        durationSec,
      };
    }
    case "proposed_plan": {
      return {
        kind: "assistant",
        id,
        text: `**Plan**\n\n${item.markdown}`,
        streaming: item.streaming,
      };
    }
    case "command_execution": {
      const failed = Boolean(item.outputIndicatesFailure || (item.exitCode !== undefined && item.exitCode !== 0));
      const toolLabel = item.title?.trim() || "Bash";
      const summary = item.description?.trim() || extractCommandSummary(item.input);
      const outputSummary = failed
        ? `exit ${item.exitCode ?? "?"}: ${summarizeLines(item.output) ?? "command failed"}`
        : summarizeLines(item.output) ?? (item.status === "completed" ? "Done" : null);
      const detailParts = [`$ ${item.input}`];
      if (item.output) detailParts.push(item.output);
      return {
        kind: "tool",
        id,
        toolName: toolLabel,
        summary,
        detail: detailParts.join("\n\n"),
        outputSummary,
        status: itemStatusToToolStatus(item.status, failed),
      };
    }
    case "file_change": {
      const stats: string[] = [];
      if (item.additions !== undefined) stats.push(`+${item.additions}`);
      if (item.deletions !== undefined) stats.push(`-${item.deletions}`);
      const verb = item.operation ? `${item.operation[0]?.toUpperCase()}${item.operation.slice(1)}` : "Edit";
      let diffDetail: string | null = item.diffStr ?? null;
      if (!diffDetail && (item.oldStr !== undefined || item.newStr !== undefined)) {
        const lines: string[] = [];
        if (item.oldStr !== undefined) {
          for (const l of item.oldStr.split(/\r?\n/)) lines.push(`-${l}`);
        }
        if (item.newStr !== undefined) {
          for (const l of item.newStr.split(/\r?\n/)) lines.push(`+${l}`);
        }
        diffDetail = lines.join("\n");
      }
      return {
        kind: "tool",
        id,
        toolName: verb,
        summary: item.fileName,
        detail: diffDetail,
        outputSummary: stats.length > 0 ? stats.join(" / ") : "Updated",
        status: itemStatusToToolStatus(item.status),
        isDiff: Boolean(diffDetail),
      };
    }
    case "file_search": {
      return {
        kind: "tool",
        id,
        toolName: "Search",
        summary: item.pattern ?? item.title ?? "",
        detail: null,
        outputSummary: item.status === "completed" ? "Done" : null,
        status: itemStatusToToolStatus(item.status),
      };
    }
    case "web_search": {
      return {
        kind: "tool",
        id,
        toolName: "WebSearch",
        summary: item.title ?? "web search",
        detail: null,
        outputSummary: item.status === "completed" ? "Done" : null,
        status: itemStatusToToolStatus(item.status),
      };
    }
    case "dynamic_tool": {
      const name = item.toolName ?? item.title ?? "Tool";
      const inputStr =
        typeof item.input === "string"
          ? item.input
          : item.input !== undefined
            ? JSON.stringify(item.input)
            : "";
      const outStr =
        typeof item.output === "string"
          ? item.output
          : item.output !== undefined
            ? JSON.stringify(item.output, null, 2)
            : undefined;
      return {
        kind: "tool",
        id,
        toolName: name,
        summary: extractCommandSummary(inputStr, 72),
        detail: outStr ?? (inputStr || null),
        outputSummary: summarizeLines(outStr) ?? (item.status === "completed" ? "Done" : null),
        status: itemStatusToToolStatus(item.status),
      };
    }
    case "subagent": {
      return {
        kind: "subagent",
        id,
        providerBadge: formatProviderBadge(item.providerInstanceId),
        prompt: extractCommandSummary(item.prompt, 76),
        progress: item.progress ?? null,
        result: item.result ?? null,
        status: itemStatusToToolStatus(item.status),
      };
    }
    case "system_notice": {
      const level = item.level === "error" ? "error" : item.level === "warning" ? "warning" : "info";
      return {
        kind: "notice",
        id,
        message: item.message,
        level,
      };
    }
    case "error": {
      const msg =
        (item.failure as { message?: string }).message ??
        JSON.stringify(item.failure);
      return {
        kind: "notice",
        id,
        message: msg,
        level: "error",
      };
    }
    case "compaction": {
      const counts =
        item.beforeTokenCount !== undefined && item.afterTokenCount !== undefined
          ? ` (${item.beforeTokenCount} → ${item.afterTokenCount} tokens)`
          : "";
      return {
        kind: "compaction",
        id,
        summary: `Context compacted${counts}${item.summary ? `: ${summarizeLines(item.summary, 80) ?? ""}` : ""}`,
      };
    }
    case "run_interrupt_request":
      return { kind: "notice", id, message: item.message || "Stopping run…", level: "warning" };
    case "run_interrupt_result":
      return { kind: "notice", id, message: item.message || "Run stopped.", level: "info" };
    case "approval_request":
    case "user_input_request":
    case "checkpoint":
    case "notification":
    case "todo_list":
    case "handoff":
    case "fork":
    case "thread_created":
    default:
      return null;
  }
}

const DEFAULT_APPROVAL_OPTIONS: PendingApprovalCard["options"] = [
  { decision: "accept", label: "Yes" },
  { decision: "acceptForSession", label: "Yes, allow for this session" },
  { decision: "decline", label: "No" },
];

export function projectThreadToSessionView(
  projection: OrchestrationV2ThreadProjection,
  serverConfig?: ServerConfig | null,
): SessionViewModel {
  const { thread, runs, runtimeRequests, messages, visibleTurnItems, checkpoints } = projection;

  const messageTextById = new Map<string, string>();
  const automaticMessageIds = new Set<string>();
  for (const msg of messages) {
    messageTextById.set(msg.id, msg.context?.guest?.text ?? msg.text);
    if (msg.notification !== undefined || msg.delegatedCompletion !== undefined) {
      automaticMessageIds.add(msg.id);
    }
  }

  const blocks: SessionDisplayBlock[] = [];
  for (const entry of visibleTurnItems) {
    const block = mapTurnItemToBlock(entry, messageTextById);
    if (block) blocks.push(block);
  }

  // Pending approvals & questions come from authoritative runtimeRequests + matching turn items.
  const requestMap = new Map<string, OrchestrationV2RuntimeRequest>();
  for (const req of runtimeRequests) {
    if (req.status === "pending") {
      requestMap.set(req.id, req);
    }
  }

  const pendingApprovals: PendingApprovalCard[] = [];
  const pendingQuestions: PendingQuestionCard[] = [];
  const seenReqIds = new Set<string>();

  for (const entry of visibleTurnItems) {
    const item = entry.item;
    if (item.type === "approval_request" && requestMap.has(item.requestId) && !seenReqIds.has(item.requestId)) {
      seenReqIds.add(item.requestId);
      const customOpts =
        item.options && item.options.length > 0
          ? item.options.map((o) => ({
              decision: o.decision,
              label: o.label,
            }))
          : DEFAULT_APPROVAL_OPTIONS;
      pendingApprovals.push({
        requestId: item.requestId,
        kind: item.requestKind,
        title: item.title?.trim() || `${item.requestKind} approval`,
        detail: item.prompt ?? item.reason ?? "Approve this tool call?",
        options: customOpts,
      });
    } else if (
      item.type === "user_input_request" &&
      requestMap.has(item.requestId) &&
      !seenReqIds.has(item.requestId)
    ) {
      seenReqIds.add(item.requestId);
      pendingQuestions.push({
        requestId: item.requestId,
        questions: item.questions,
      });
    }
  }

  // Fallback for pending approval requests whose item wasn't in visibleTurnItems yet.
  for (const req of requestMap.values()) {
    if (seenReqIds.has(req.id)) continue;
    if (req.kind !== "user_input") {
      pendingApprovals.push({
        requestId: req.id,
        kind: req.kind,
        title: `${req.kind} permission required`,
        detail: "Waiting for approval (synced with T3 Code).",
        options: DEFAULT_APPROVAL_OPTIONS,
      });
    }
  }

  const activeRun = runs.reduce<OrchestrationV2ThreadProjection["runs"][number] | null>(
    (latest, r) =>
      (r.status === "running" ||
        r.status === "starting" ||
        r.status === "preparing" ||
        r.status === "waiting") &&
      (latest === null || r.ordinal > latest.ordinal)
        ? r
        : latest,
    null,
  );

  const queuedRuns: QueuedMessageRow[] = runs
    .filter((r) => r.status === "queued" && !automaticMessageIds.has(r.userMessageId))
    .sort(
      (a, b) =>
        (a.queuePosition ?? a.ordinal) - (b.queuePosition ?? b.ordinal) || a.ordinal - b.ordinal,
    )
    .map((r) => ({
      runId: r.id,
      text: formatUserMessageText(messageTextById.get(r.userMessageId) ?? "(queued message)"),
    }));

  const userHistory: string[] = [];
  const pushHistory = (raw: string) => {
    const cleaned = formatUserMessageText(raw);
    if (!cleaned.trim()) return;
    if (userHistory[userHistory.length - 1] !== cleaned) {
      userHistory.push(cleaned);
    }
  };
  for (const msg of messages) {
    if (
      msg.role === "user" &&
      !msg.notification &&
      !msg.delegatedCompletion &&
      !msg.scheduledTaskId &&
      !msg.workflowScript &&
      msg.createdBy !== "agent"
    ) {
      pushHistory(msg.context?.guest?.text ?? msg.text);
    }
  }
  if (userHistory.length === 0) {
    for (const b of blocks) {
      if (b.kind === "user") pushHistory(b.text);
    }
  }
  const boundedUserHistory = userHistory.slice(-100);

  // Reuse official context-window derivation (handles compactions and providerThread.contextUsage).
  const activeProviderThreadId = thread.activeProviderThreadId;
  const providerThread =
    projection.providerThreads.find((t) => t.id === activeProviderThreadId) ?? null;
  const liveUsage = T3State.ContextWindowState.latestProviderTurnTokenUsage(
    T3State.ContextWindowState.keptProviderTurns(projection),
    projection,
    providerThread,
  );
  const contextWindow = T3State.ContextWindowState.deriveLatestContextWindowSnapshot(
    visibleTurnItems,
    liveUsage,
    providerThread,
  );
  const usedTokens = contextWindow?.usedTokens ?? null;
  const maxTokens = contextWindow?.maxTokens ?? null;
  const contextPercent =
    contextWindow?.usedPercentage !== null && contextWindow?.usedPercentage !== undefined
      ? Math.min(100, Math.round(contextWindow.usedPercentage))
      : null;

  let turnCount = 0;
  for (const cp of checkpoints) {
    if (cp.appRunOrdinal !== null && cp.appRunOrdinal > turnCount) {
      turnCount = cp.appRunOrdinal;
    }
  }
  if (turnCount === 0) {
    turnCount = runs.length;
  }

  const providerInstanceId = thread.providerInstanceId || thread.modelSelection.instanceId;
  const reportedSelection = T3State.ThreadExecutionState.deriveReportedModelSelection(projection);
  const providerCatalog = serverConfig?.providers.find((p) => p.instanceId === providerInstanceId);
  const effort =
    (providerCatalog
      ? T3State.ThreadExecutionState.formatModelSelectionEffort(
          thread.modelSelection,
          providerCatalog.models,
          reportedSelection,
        )
      : null) ??
    T3State.ThreadExecutionState.formatSelectedEffort(thread.modelSelection) ??
    T3State.ThreadExecutionState.formatSelectedEffort(reportedSelection ?? undefined);

  return {
    threadId: thread.id,
    projectId: thread.projectId,
    title: thread.title,
    branch: thread.branch ?? null,
    providerInstanceId,
    providerBadge: formatProviderBadge(providerInstanceId, serverConfig?.providers),
    model: thread.modelSelection.model,
    modelSelection: thread.modelSelection,
    effort,
    runtimeMode: thread.runtimeMode,
    interactionMode: thread.interactionMode,
    activeRunId: activeRun?.id ?? null,
    isRunning: activeRun !== null,
    runStartedAtMs: activeRun?.startedAt ? DateTime.toEpochMillis(activeRun.startedAt) : activeRun?.requestedAt ? DateTime.toEpochMillis(activeRun.requestedAt) : null,
    turnCount,
    contextPercent,
    usedTokens,
    maxTokens,
    blocks,
    pendingApprovals,
    pendingQuestions,
    queuedRuns,
    userHistory: boundedUserHistory,
  };
}

export function getNthLatestAssistantText(
  blocks: readonly SessionDisplayBlock[],
  n = 1,
): { readonly text: string | null; readonly total: number } {
  const replies: string[] = [];
  for (const b of blocks) {
    if (b.kind === "assistant" && b.text.length > 0) replies.push(b.text);
  }
  if (n < 1 || n > replies.length) return { text: null, total: replies.length };
  return { text: replies[replies.length - n] ?? null, total: replies.length };
}

export function formatTranscriptMarkdown(vm: SessionViewModel): string {
  const meta = [`model: ${vm.model}`, `provider: ${vm.providerBadge}`];
  if (vm.branch) meta.push(`branch: ${vm.branch}`);
  const lines: string[] = [`# ${vm.title}`, "", meta.join(" · ")];
  for (const b of vm.blocks) {
    switch (b.kind) {
      case "user":
        lines.push("", "## User", "", b.text);
        break;
      case "assistant":
        lines.push("", "## Assistant", "", b.text);
        break;
      case "thinking":
        lines.push(
          "",
          `> Thinking${b.durationSec !== null ? ` (${b.durationSec}s)` : ""}: ${b.text.replace(/\r?\n/g, "\n> ")}`,
        );
        break;
      case "tool":
        lines.push(
          "",
          `- **${b.toolName}**: ${b.summary}${b.outputSummary ? ` (${b.outputSummary})` : ""}`,
        );
        break;
      case "subagent":
        lines.push("", `- **Subagent[${b.providerBadge}]**: ${b.prompt}`);
        break;
      case "compaction":
        lines.push("", "---", "", `_${b.summary}_`);
        break;
      case "notice":
        lines.push("", `> [${b.level}] ${b.message}`);
        break;
    }
  }
  return `${lines.join("\n")}\n`;
}

export function summarizeContextBlocks(blocks: readonly SessionDisplayBlock[]) {
  const stats = {
    user: { count: 0, chars: 0 },
    assistant: { count: 0, chars: 0 },
    tool: { count: 0, chars: 0 },
    thinking: { count: 0, chars: 0 },
    compaction: { count: 0, chars: 0 },
  };
  for (const b of blocks) {
    switch (b.kind) {
      case "user":
        stats.user.count += 1;
        stats.user.chars += b.text.length;
        break;
      case "assistant":
        stats.assistant.count += 1;
        stats.assistant.chars += b.text.length;
        break;
      case "tool":
        stats.tool.count += 1;
        stats.tool.chars +=
          b.summary.length + (b.detail?.length ?? 0) + (b.outputSummary?.length ?? 0);
        break;
      case "subagent":
        stats.tool.count += 1;
        stats.tool.chars += b.prompt.length + (b.progress?.length ?? 0) + (b.result?.length ?? 0);
        break;
      case "thinking":
        stats.thinking.count += 1;
        stats.thinking.chars += b.text.length;
        break;
      case "compaction":
        stats.compaction.count += 1;
        stats.compaction.chars += b.summary.length;
        break;
    }
  }
  return stats;
}

/**
 * 30fps (33ms) coalescing throttle so high-frequency streaming deltas never spam Ink layout passes.
 */
export function createFrameThrottler<T>(
  emit: (value: T) => void,
  intervalMs = 33,
): { readonly push: (value: T) => void; readonly flush: () => void; readonly cancel: () => void } {
  let pending: T | undefined;
  let hasPending = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastEmitMs = 0;

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (hasPending) {
      hasPending = false;
      const val = pending as T;
      pending = undefined;
      lastEmitMs = Date.now();
      emit(val);
    }
  };

  const push = (value: T) => {
    const now = Date.now();
    if (now - lastEmitMs >= intervalMs && !timer) {
      lastEmitMs = now;
      emit(value);
      return;
    }
    pending = value;
    hasPending = true;
    if (!timer) {
      timer = setTimeout(flush, Math.max(1, intervalMs - (now - lastEmitMs)));
    }
  };

  const cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pending = undefined;
    hasPending = false;
  };

  return { push, flush, cancel };
}
