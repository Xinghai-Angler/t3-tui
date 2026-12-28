import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { copyToClipboard as defaultCopyToClipboard } from "../platform/clipboard.ts";
import {
  parseCrossSessionArgs,
  resolveCrossSessionTarget,
  type CrossSessionCandidate,
  type CrossSessionMode,
} from "./crossSession.ts";
import {
  applyEffortToSelection,
  matchEffortChoice,
  type EffortOption,
  type EffortSpec,
} from "./modelOptions.ts";
import {
  formatTranscriptMarkdown,
  getNthLatestAssistantText,
  RUNTIME_MODES,
  type SessionViewModel,
} from "./sessionProjection.ts";
import type { ModelSelection, ProviderInstanceId, RuntimeMode } from "../t3-bridge/index.ts";

export interface SessionSlashCommandContext {
  readonly slash: { readonly canonical: string; readonly args: string };
  readonly threadId: string;
  readonly projectCwd: string | null;
  readonly fallbackTitle: string;
  readonly vm: SessionViewModel | null;
  readonly syncStatus: string;
  readonly serverVersion: string | undefined;
  readonly origin: string;
  readonly enabledProviders: number;
  readonly themeName: string;
  readonly crossSessionCandidates: readonly CrossSessionCandidate[];
  readonly currentEffortSpec: EffortSpec | null;
  readonly highlightedThreadTarget?: CrossSessionCandidate | null;
  readonly highlightedEffortChoice?: EffortOption | null;
  readonly commit?: () => void;
  readonly setStatus: (msg: string | null) => void;
  readonly runAction: (promise: Promise<unknown>, okMsg?: string) => void;
  readonly onReturnToHub: () => void;
  readonly onOpenNewThread: () => void;
  readonly onClearThread: (vm: SessionViewModel) => void;
  readonly onOpenModelPicker: (
    instanceId: string,
    model: string,
    selection: ModelSelection | null,
  ) => void;
  readonly onOpenEffortPicker: (selection: ModelSelection) => void;
  readonly onOpenDiff: (title: string, turnCount: number) => void;
  readonly onOpenContext: () => void;
  readonly onOpenTheme: (themeName: string) => void;
  readonly onOpenHelp: () => void;
  readonly onQuit: () => void;
  readonly onOpenCrossSession: (opts: {
    readonly initialMode: CrossSessionMode;
    readonly initialFilter?: string;
    readonly initialTargetThreadId?: string;
  }) => void;
  readonly onCrossSessionSend: (input: {
    readonly sourceThreadId: string;
    readonly target: CrossSessionCandidate["thread"];
    readonly mode: CrossSessionMode;
    readonly message: string;
    readonly jumpToTarget: boolean;
  }) => void;
  readonly setModelSelection: (
    threadId: string,
    selection: ModelSelection,
    currentInstanceId?: string,
  ) => Promise<void>;
  readonly setRuntimeMode: (threadId: string, mode: RuntimeMode) => Promise<void>;
  readonly sendCompact: (threadId: string, activeRunId: SessionViewModel["activeRunId"]) => Promise<void>;
  readonly stopThread: (threadId: string, activeRunId: SessionViewModel["activeRunId"]) => Promise<void>;
  readonly copy?: typeof defaultCopyToClipboard;
  readonly writeFile?: (filePath: string, content: string) => void;
}

function defaultWriteFile(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

export function executeSessionSlashCommand(ctx: SessionSlashCommandContext): void {
  const { slash, threadId, vm, currentEffortSpec } = ctx;
  const copy = ctx.copy ?? defaultCopyToClipboard;
  const writeFile = ctx.writeFile ?? defaultWriteFile;
  const commitIfNeeded = () => {
    ctx.commit?.();
  };

  if (slash.canonical === "/send" || slash.canonical === "/ask") {
    const mode: CrossSessionMode = slash.canonical === "/ask" ? "agent" : "direct";
    const parsed = parseCrossSessionArgs(slash.args);
    if ((!parsed || !parsed.message) && ctx.highlightedThreadTarget) {
      commitIfNeeded();
      ctx.onOpenCrossSession({
        initialMode: mode,
        initialTargetThreadId: ctx.highlightedThreadTarget.thread.id,
      });
      return;
    }
    if (!parsed) {
      commitIfNeeded();
      ctx.onOpenCrossSession({ initialMode: mode });
      return;
    }
    const resolved = resolveCrossSessionTarget(parsed.targetSpec, ctx.crossSessionCandidates);
    if (!parsed.message) {
      commitIfNeeded();
      ctx.onOpenCrossSession(
        resolved.kind === "ok"
          ? { initialMode: mode, initialTargetThreadId: resolved.candidate.thread.id }
          : { initialMode: mode, initialFilter: parsed.targetSpec },
      );
      return;
    }
    if (resolved.kind === "ok") {
      commitIfNeeded();
      ctx.onCrossSessionSend({
        sourceThreadId: threadId,
        target: resolved.candidate.thread,
        mode,
        message: parsed.message,
        jumpToTarget: false,
      });
      return;
    }
    if (resolved.kind === "ambiguous") {
      ctx.setStatus(
        `Ambiguous target "${parsed.targetSpec}": ${resolved.matches
          .slice(0, 3)
          .map((m) => m.token)
          .join(", ")}`,
      );
      return;
    }
    ctx.setStatus(
      `No thread matched "${parsed.targetSpec}" (run ${slash.canonical} to pick)`,
    );
    return;
  }

  if (slash.canonical === "/effort") {
    if (!vm) return;
    if (!currentEffortSpec) {
      commitIfNeeded();
      ctx.setStatus(`Current model (${vm.model}) has no adjustable effort`);
      return;
    }
    if (!slash.args) {
      if (ctx.highlightedEffortChoice) {
        const picked = ctx.highlightedEffortChoice;
        const nextSelection = applyEffortToSelection({
          instanceId: vm.providerInstanceId as ProviderInstanceId,
          model: vm.model,
          baseOptions: vm.modelSelection.options,
          spec: currentEffortSpec,
          effortId: picked.id,
        });
        commitIfNeeded();
        ctx.runAction(
          ctx.setModelSelection(threadId, nextSelection, vm.providerInstanceId),
          `effort -> ${picked.label} (${picked.id})`,
        );
        return;
      }
      commitIfNeeded();
      ctx.onOpenEffortPicker(vm.modelSelection);
      return;
    }
    const picked = matchEffortChoice(currentEffortSpec, slash.args);
    if (!picked) {
      ctx.setStatus(
        `Invalid effort "${slash.args}" (valid: ${currentEffortSpec.choices
          .map((c) => c.id)
          .join(", ")})`,
      );
      return;
    }
    const nextSelection = applyEffortToSelection({
      instanceId: vm.providerInstanceId as ProviderInstanceId,
      model: vm.model,
      baseOptions: vm.modelSelection.options,
      spec: currentEffortSpec,
      effortId: picked.id,
    });
    commitIfNeeded();
    ctx.runAction(
      ctx.setModelSelection(threadId, nextSelection, vm.providerInstanceId),
      `effort -> ${picked.label} (${picked.id})`,
    );
    return;
  }

  commitIfNeeded();
  switch (slash.canonical) {
    case "/hub":
      ctx.onReturnToHub();
      return;
    case "/new":
      ctx.onOpenNewThread();
      return;
    case "/clear":
      if (vm) ctx.onClearThread(vm);
      else ctx.setStatus("Thread is still loading");
      return;
    case "/model":
      ctx.onOpenModelPicker(
        vm?.providerInstanceId ?? "",
        vm?.model ?? "",
        vm?.modelSelection ?? null,
      );
      return;
    case "/mode": {
      const curIdx = RUNTIME_MODES.findIndex(
        (m) => m.value === (vm?.runtimeMode ?? "approval-required"),
      );
      const nextMode = RUNTIME_MODES[(curIdx + 1) % RUNTIME_MODES.length]!.value;
      ctx.setStatus(null);
      ctx.runAction(ctx.setRuntimeMode(threadId, nextMode));
      return;
    }
    case "/context":
      ctx.onOpenContext();
      return;
    case "/copy": {
      const n = slash.args ? Number(slash.args) : 1;
      if (slash.args && (!/^\d+$/.test(slash.args) || n < 1)) {
        ctx.setStatus(`Invalid /copy index "${slash.args}" (use positive integer)`);
        return;
      }
      const reply = getNthLatestAssistantText(vm?.blocks ?? [], n);
      if (!reply.text) {
        ctx.setStatus(
          reply.total === 0
            ? "No assistant response to copy"
            : `Only ${reply.total} assistant response(s) available`,
        );
        return;
      }
      const res = copy(reply.text);
      ctx.setStatus(
        res.ok
          ? `Copied response #${n} (${reply.text.length} chars via ${res.method})`
          : "Clipboard unavailable",
      );
      return;
    }
    case "/export": {
      if (!vm) {
        ctx.setStatus("Thread is still loading");
        return;
      }
      const md = formatTranscriptMarkdown(vm);
      if (!slash.args) {
        const res = copy(md);
        ctx.setStatus(
          res.ok
            ? `Exported transcript to clipboard (${md.length} chars via ${res.method})`
            : "Clipboard unavailable (pass /export <path>)",
        );
        return;
      }
      const expanded = slash.args.startsWith("~/")
        ? `${homedir()}/${slash.args.slice(2)}`
        : slash.args;
      const dest = resolve(ctx.projectCwd ?? process.cwd(), expanded);
      try {
        writeFile(dest, md);
        ctx.setStatus(`Exported transcript to ${dest}`);
      } catch (err) {
        ctx.setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }
    case "/diff":
      ctx.onOpenDiff(vm?.title ?? ctx.fallbackTitle, vm?.turnCount ?? 0);
      return;
    case "/compact":
      ctx.runAction(ctx.sendCompact(threadId, vm?.activeRunId ?? null), "compact requested");
      return;
    case "/stop":
      ctx.runAction(ctx.stopThread(threadId, vm?.activeRunId ?? null), "stop requested");
      return;
    case "/theme":
      ctx.onOpenTheme(slash.args);
      return;
    case "/doctor":
      ctx.setStatus(
        `doctor: t3@${ctx.serverVersion ?? "unknown"} (${ctx.origin}) · sync:${ctx.syncStatus} · ${ctx.enabledProviders} providers · theme:${ctx.themeName}`,
      );
      return;
    case "/help":
      ctx.onOpenHelp();
      return;
    case "/exit":
      ctx.onQuit();
      return;
  }
}
