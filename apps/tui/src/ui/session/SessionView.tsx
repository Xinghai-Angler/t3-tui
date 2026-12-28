import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Box, measureElement, Text, type DOMElement } from "ink";
import { CLAUDE_GLYPHS, getShimmerFrame, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { copyToClipboard } from "../../platform/clipboard.ts";
import { DEFAULT_HUD_CONFIG, type HudConfig } from "../../platform/config.ts";
import type { MouseEventBus, SpecialKeyBus } from "../../platform/mouseInput.ts";
import {
  commitComposer,
  composerContentWidth,
  createComposerState,
  detectActiveTrigger,
  insertText,
  layoutComposerLines,
  matchSlashCommands,
  recallQueuedText,
  resolveSlashCommand,
  syncComposerHistory,
  type ComposerState,
} from "../../state/composerBuffer.ts";
import {
  createFrameThrottler,
  formatTranscriptMarkdown,
  getNthLatestAssistantText,
  projectThreadToSessionView,
  RUNTIME_MODES,
  type SessionViewModel,
} from "../../state/sessionProjection.ts";
import {
  filterCrossSessionCandidates,
  formatCandidateDetail,
  parseCrossSessionArgs,
  rankCrossSessionTargets,
  resolveCrossSessionTarget,
  type CrossSessionMode,
} from "../../state/crossSession.ts";
import type { HubThreadRow } from "../../state/hubProjection.ts";
import {
  applyEffortToSelection,
  findModelEffortSpec,
  getCurrentEffortValue,
  getEffortGlyph,
  matchEffortChoice,
  stepEffortChoice,
} from "../../state/modelOptions.ts";
import type { T3AppClient } from "../../state/sessionClient.ts";
import type {
  ModelSelection,
  OrchestrationV2ThreadProjection,
  ProjectEntry,
  ProviderInstanceId,
  RunId,
  ServerConfig,
} from "../../t3-bridge/index.ts";
import { MessageStream, type ScrollStats } from "./MessageStream.tsx";
import { InlineApproval } from "./InlineApproval.tsx";
import { InlineQuestion } from "./InlineQuestion.tsx";
import { Composer, type AutocompleteItem } from "./Composer.tsx";
import { hasStatusBarHudRow, StatusBar } from "./StatusBar.tsx";
import { useSessionInput } from "./useSessionInput.ts";

export interface SessionViewProps {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly client: T3AppClient;
  readonly mouseBus?: MouseEventBus;
  readonly specialKeyBus?: SpecialKeyBus;
  readonly hubKeybinding?: string;
  readonly hudConfig?: HudConfig;
  readonly serverConfig?: ServerConfig | null;
  readonly threadId: string;
  readonly projectCwd: string | null;
  readonly fallbackTitle: string;
  readonly fallbackBranch: string | null;
  readonly draftCache: Map<string, ComposerState>;
  readonly activeInput: boolean;
  readonly inlineDrawer?: ReactNode;
  readonly statusMessage: string | null;
  readonly onSetStatus: (msg: string | null) => void;
  readonly onReturnToHub: () => void;
  readonly onOpenNewThread: () => void;
  readonly onOpenModelPicker: (
    currentInstanceId: string,
    currentModel: string,
    currentSelection?: ModelSelection | null,
  ) => void;
  readonly onOpenEffortPicker: (currentSelection: ModelSelection) => void;
  readonly onOpenDiff: (title: string, turnCount: number) => void;
  readonly onOpenContext: () => void;
  readonly onClearThread: (vm: SessionViewModel) => void;
  readonly onQuit: () => void;
  readonly onRegisterCommandRunner?: (runner: ((command: string) => void) | null) => void;
  readonly onOpenHelp: () => void;
  readonly onOpenTheme: (themeName?: string) => void;
  readonly onViewModelChange: (vm: SessionViewModel | null) => void;
  readonly hubThreads: readonly HubThreadRow[];
  readonly aliases?: Readonly<Record<string, string>>;
  readonly recentTargetIds: readonly string[];
  readonly onOpenCrossSession: (opts: {
    readonly initialMode: CrossSessionMode;
    readonly initialFilter?: string;
    readonly initialTargetThreadId?: string;
  }) => void;
  readonly onCrossSessionSend: (input: {
    readonly sourceThreadId: string;
    readonly target: HubThreadRow;
    readonly mode: CrossSessionMode;
    readonly message: string;
    readonly jumpToTarget: boolean;
  }) => void;
}

export function SessionView(props: SessionViewProps) {
  const { theme, cols, rows, client, threadId, activeInput } = props;

  const [syncStatus, setSyncStatus] = useState("loading");
  const [vm, setVm] = useState<SessionViewModel | null>(null);
  const [tick, setTick] = useState(0);
  const [expandedAll, setExpandedAll] = useState(false);
  const [focusPane, setFocusPane] = useState<"composer" | "transcript">("composer");
  const [scrollRows, setScrollRows] = useState(0);
  const [scrollStats, setScrollStats] = useState<ScrollStats>({
    maxScroll: 0,
    clampedScroll: 0,
    contentHeight: 0,
  });
  const [historyMeta, setHistoryMeta] = useState<{
    readonly hasMoreHistory: boolean;
    readonly loading: boolean;
  }>({ hasMoreHistory: false, loading: false });
  const maxScrollRef = useRef(0);
  const handleScrollStatsChange = useCallback((stats: ScrollStats) => {
    maxScrollRef.current = stats.maxScroll;
    setScrollStats((prev) =>
      prev.maxScroll === stats.maxScroll &&
      prev.clampedScroll === stats.clampedScroll &&
      prev.contentHeight === stats.contentHeight
        ? prev
        : stats,
    );
  }, []);
  const handleLoadEarlier = useCallback(() => {
    client.loadEarlierHistory(threadId).catch((err: unknown) => {
      props.onSetStatus(`Error loading history: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, [client, threadId]);
  const [composer, setComposer] = useState<ComposerState>(
    () => props.draftCache.get(threadId) ?? createComposerState(),
  );
  const [fileEntries, setFileEntries] = useState<readonly ProjectEntry[]>([]);
  const [suggestionIdx, setSuggestionIdx] = useState(0);
  const [cancellingRunIds, setCancellingRunIds] = useState<ReadonlySet<RunId>>(() => new Set());

  const composerRef = useRef(composer);
  composerRef.current = composer;
  const drawerRef = useRef<DOMElement>(null);
  const [drawerHeight, setDrawerHeight] = useState(0);
  const lastServerHistoryRef = useRef<readonly string[]>([]);

  useEffect(() => {
    if (!props.inlineDrawer) {
      setDrawerHeight((prev) => (prev === 0 ? prev : 0));
      return;
    }
    const measured = drawerRef.current ? measureElement(drawerRef.current).height : 0;
    if (measured > 0) {
      setDrawerHeight((prev) => (prev === measured ? prev : measured));
    }
  });
  const serverConfigRef = useRef<ServerConfig | null>(props.serverConfig ?? null);
  serverConfigRef.current = props.serverConfig ?? null;
  const lastProjectionRef = useRef<OrchestrationV2ThreadProjection | null>(null);

  useEffect(() => {
    setComposer(props.draftCache.get(threadId) ?? createComposerState());
    setFocusPane("composer");
    setScrollRows(0);
    setExpandedAll(false);
    setHistoryMeta({ hasMoreHistory: false, loading: false });
    setCancellingRunIds(new Set());
    lastServerHistoryRef.current = [];
    return () => {
      props.draftCache.set(threadId, composerRef.current);
    };
  }, [threadId]);

  useEffect(() => {
    const next = vm?.userHistory ?? [];
    if (next.length === 0) return;
    const prev = lastServerHistoryRef.current;
    if (prev.length === next.length && prev.every((v, i) => v === next[i])) return;
    lastServerHistoryRef.current = next;
    setComposer((c) => syncComposerHistory(c, next));
  }, [vm?.userHistory]);

  useEffect(() => {
    if (cancellingRunIds.size === 0) return;
    const liveIds = new Set((vm?.queuedRuns ?? []).map((r) => r.runId));
    let changed = false;
    const next = new Set<RunId>();
    for (const id of cancellingRunIds) {
      if (liveIds.has(id)) next.add(id);
      else changed = true;
    }
    if (changed) setCancellingRunIds(next);
  }, [vm?.queuedRuns, cancellingRunIds]);

  useEffect(() => {
    props.draftCache.set(threadId, composer);
  }, [threadId, composer]);

  const pendingApproval = vm?.pendingApprovals[0] ?? null;
  const pendingQuestion = !pendingApproval ? (vm?.pendingQuestions[0] ?? null) : null;
  const hasBlockingCard = Boolean(pendingApproval || pendingQuestion);
  const showActivityRow = Boolean(vm?.isRunning && !hasBlockingCard);
  const hasAnimatingBlock = useMemo(
    () =>
      (vm?.blocks ?? []).some(
        (b) =>
          ((b.kind === "assistant" || b.kind === "thinking") && b.streaming) ||
          ((b.kind === "tool" || b.kind === "subagent") && b.status === "running"),
      ),
    [vm?.blocks],
  );
  const needsSpinner =
    showActivityRow || hasAnimatingBlock || syncStatus !== "live" || historyMeta.loading;

  useEffect(() => {
    if (!needsSpinner) return;
    const timer = setInterval(() => setTick((t) => t + 1), 180);
    return () => clearInterval(timer);
  }, [needsSpinner]);

  useEffect(() => {
    const throttler = createFrameThrottler<OrchestrationV2ThreadProjection>((projection) => {
      lastProjectionRef.current = projection;
      const nextVm = projectThreadToSessionView(projection, serverConfigRef.current);
      setVm(nextVm);
      props.onViewModelChange(nextVm);
    }, 33);

    const unsub = client.subscribeThread(
      threadId,
      (state) => {
        setSyncStatus(state.status);
        setHistoryMeta((prev) =>
          prev.hasMoreHistory === state.history.hasMoreHistory &&
          prev.loading === state.history.loading
            ? prev
            : { hasMoreHistory: state.history.hasMoreHistory, loading: state.history.loading },
        );
        if (state.data._tag === "Some") {
          throttler.push(state.data.value);
        }
        if (state.error._tag === "Some") {
          props.onSetStatus(state.error.value.message);
        }
      },
      (err) => {
        setSyncStatus("error");
        props.onSetStatus(err.message);
      },
    );

    return () => {
      unsub();
      throttler.cancel();
      lastProjectionRef.current = null;
      props.onViewModelChange(null);
    };
  }, [client, threadId]);

  useEffect(() => {
    if (!lastProjectionRef.current) return;
    const nextVm = projectThreadToSessionView(lastProjectionRef.current, props.serverConfig ?? null);
    setVm(nextVm);
    props.onViewModelChange(nextVm);
  }, [props.serverConfig]);

  const activeTrigger = useMemo(
    () => detectActiveTrigger(composer.text, composer.cursor),
    [composer.text, composer.cursor],
  );

  useEffect(() => {
    if (activeTrigger?.kind !== "file" || !props.projectCwd) {
      setFileEntries([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      client
        .searchProjectFiles(props.projectCwd!, activeTrigger.query, 8)
        .then((entries) => {
          if (!cancelled) setFileEntries(entries);
        })
        .catch(() => {
          if (!cancelled) setFileEntries([]);
        });
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTrigger?.kind, activeTrigger?.kind === "file" ? activeTrigger.query : "", props.projectCwd, client]);

  const crossSessionCandidates = useMemo(
    () =>
      rankCrossSessionTargets({
        threads: props.hubThreads,
        currentThreadId: threadId,
        aliases: props.aliases,
        recentTargetIds: props.recentTargetIds,
      }),
    [props.hubThreads, threadId, props.aliases, props.recentTargetIds],
  );

  const threadTargetSuggestions = useMemo(
    () =>
      activeTrigger?.kind === "threadTarget"
        ? filterCrossSessionCandidates(crossSessionCandidates, activeTrigger.query).slice(0, 7)
        : [],
    [activeTrigger, crossSessionCandidates],
  );

  const currentEffortSpec = useMemo(
    () =>
      vm
        ? findModelEffortSpec(props.serverConfig ?? null, vm.providerInstanceId, vm.model)
        : null,
    [props.serverConfig, vm?.providerInstanceId, vm?.model],
  );
  const currentEffortId = useMemo(
    () => getCurrentEffortValue(currentEffortSpec, vm?.modelSelection),
    [currentEffortSpec, vm?.modelSelection],
  );

  const effortSuggestions = useMemo(() => {
    if (activeTrigger?.kind !== "effort" || !currentEffortSpec) return [];
    const q = activeTrigger.query.trim().toLowerCase();
    return currentEffortSpec.choices.filter(
      (c) =>
        !q || c.id.toLowerCase().includes(q) || c.label.toLowerCase().includes(q),
    );
  }, [activeTrigger, currentEffortSpec]);

  const suggestions: readonly AutocompleteItem[] = useMemo(() => {
    if (!activeTrigger) return [];
    if (activeTrigger.kind === "slash") {
      return matchSlashCommands(activeTrigger.query).map((c) => {
        if (c.name === "/model" && vm?.model) {
          return { label: c.name, detail: `Switch model (currently ${vm.model})` };
        }
        if (c.name === "/effort" && currentEffortSpec && currentEffortId) {
          return { label: c.name, detail: `Set reasoning effort (currently ${currentEffortId})` };
        }
        return {
          label: c.name,
          detail: c.aliases.length > 0 ? `${c.description} (${c.aliases.join(", ")})` : c.description,
        };
      });
    }
    if (activeTrigger.kind === "threadTarget") {
      return threadTargetSuggestions.map((c) => ({
        label: c.token,
        detail: formatCandidateDetail(c),
      }));
    }
    if (activeTrigger.kind === "effort") {
      const total = currentEffortSpec?.choices.length ?? 0;
      return effortSuggestions.map((c, i) => ({
        label: c.id,
        detail: `${getEffortGlyph(c.id, i, total)} ${c.label}${c.id === currentEffortId ? ` ${CLAUDE_GLYPHS.check}` : ""}`,
      }));
    }
    return fileEntries.map((e) => ({
      label: `@${e.path}`,
      detail: e.kind,
    }));
  }, [
    activeTrigger,
    fileEntries,
    threadTargetSuggestions,
    effortSuggestions,
    currentEffortSpec,
    currentEffortId,
    vm?.model,
  ]);

  const clampedSuggestionIdx = Math.min(suggestionIdx, Math.max(0, suggestions.length - 1));

  const runAction = (promise: Promise<unknown>, okMsg?: string) => {
    promise
      .then(() => {
        if (okMsg) props.onSetStatus(okMsg);
      })
      .catch((err: unknown) => {
        props.onSetStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
      });
  };

  const applyCommittedComposer = (target: ComposerState, trailingDraft?: string) => {
    const committed = commitComposer(target);
    const nextState = trailingDraft
      ? insertText(committed.nextState, trailingDraft)
      : committed.nextState;
    composerRef.current = nextState;
    props.draftCache.set(threadId, nextState);
    setComposer(nextState);
    return committed.submitted;
  };

  const executeSlashCommand = (
    slash: { readonly canonical: string; readonly args: string },
    opts: { readonly commitTarget?: ComposerState; readonly trailingDraft?: string },
  ) => {
    const commitIfNeeded = () => {
      if (opts.commitTarget) applyCommittedComposer(opts.commitTarget, opts.trailingDraft);
    };

    if (slash.canonical === "/send" || slash.canonical === "/ask") {
      const mode: CrossSessionMode = slash.canonical === "/ask" ? "agent" : "direct";
      const parsed = parseCrossSessionArgs(slash.args);
      if (
        opts.commitTarget &&
        (!parsed || !parsed.message) &&
        activeTrigger?.kind === "threadTarget" &&
        (clampedSuggestionIdx > 0 || activeTrigger.query !== "")
      ) {
        const highlighted = threadTargetSuggestions[clampedSuggestionIdx];
        if (highlighted) {
          commitIfNeeded();
          props.onOpenCrossSession({
            initialMode: mode,
            initialTargetThreadId: highlighted.thread.id,
          });
          return;
        }
      }
      if (!parsed) {
        commitIfNeeded();
        props.onOpenCrossSession({ initialMode: mode });
        return;
      }
      if (!parsed.message) {
        const resolved = resolveCrossSessionTarget(parsed.targetSpec, crossSessionCandidates);
        commitIfNeeded();
        props.onOpenCrossSession(
          resolved.kind === "ok"
            ? { initialMode: mode, initialTargetThreadId: resolved.candidate.thread.id }
            : { initialMode: mode, initialFilter: parsed.targetSpec },
        );
        return;
      }
      const resolved = resolveCrossSessionTarget(parsed.targetSpec, crossSessionCandidates);
      if (resolved.kind === "ok") {
        commitIfNeeded();
        props.onCrossSessionSend({
          sourceThreadId: threadId,
          target: resolved.candidate.thread,
          mode,
          message: parsed.message,
          jumpToTarget: false,
        });
        return;
      }
      if (resolved.kind === "ambiguous") {
        props.onSetStatus(
          `Ambiguous target "${parsed.targetSpec}": ${resolved.matches
            .slice(0, 3)
            .map((m) => m.token)
            .join(", ")}`,
        );
        return;
      }
      props.onSetStatus(
        `No thread matched "${parsed.targetSpec}" (run ${slash.canonical} to pick)`,
      );
      return;
    }

    if (slash.canonical === "/effort") {
      if (!vm) return;
      if (!currentEffortSpec) {
        commitIfNeeded();
        props.onSetStatus(`Current model (${vm.model}) has no adjustable effort`);
        return;
      }
      if (!slash.args) {
        if (
          opts.commitTarget &&
          activeTrigger?.kind === "effort" &&
          clampedSuggestionIdx > 0 &&
          effortSuggestions[clampedSuggestionIdx]
        ) {
          const picked = effortSuggestions[clampedSuggestionIdx]!;
          const nextSelection = applyEffortToSelection({
            instanceId: vm.providerInstanceId as ProviderInstanceId,
            model: vm.model,
            baseOptions: vm.modelSelection.options,
            spec: currentEffortSpec,
            effortId: picked.id,
          });
          commitIfNeeded();
          runAction(
            client.setModelSelection(threadId, nextSelection, vm.providerInstanceId),
            `effort -> ${picked.label} (${picked.id})`,
          );
          return;
        }
        commitIfNeeded();
        props.onOpenEffortPicker(vm.modelSelection);
        return;
      }
      const picked = matchEffortChoice(currentEffortSpec, slash.args);
      if (!picked) {
        props.onSetStatus(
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
      runAction(
        client.setModelSelection(threadId, nextSelection, vm.providerInstanceId),
        `effort -> ${picked.label} (${picked.id})`,
      );
      return;
    }

    commitIfNeeded();
    switch (slash.canonical) {
      case "/hub":
        props.onReturnToHub();
        return;
      case "/new":
        props.onOpenNewThread();
        return;
      case "/clear":
        if (vm) props.onClearThread(vm);
        else props.onSetStatus("Thread is still loading");
        return;
      case "/model":
        props.onOpenModelPicker(
          vm?.providerInstanceId ?? "",
          vm?.model ?? "",
          vm?.modelSelection ?? null,
        );
        return;
      case "/mode": {
        const curIdx = RUNTIME_MODES.findIndex((m) => m.value === (vm?.runtimeMode ?? "approval-required"));
        const nextMode = RUNTIME_MODES[(curIdx + 1) % RUNTIME_MODES.length]!.value;
        props.onSetStatus(null);
        runAction(client.setRuntimeMode(threadId, nextMode));
        return;
      }
      case "/context":
        props.onOpenContext();
        return;
      case "/copy": {
        const n = slash.args ? Number(slash.args) : 1;
        if (slash.args && (!/^\d+$/.test(slash.args) || n < 1)) {
          props.onSetStatus(`Invalid /copy index "${slash.args}" (use positive integer)`);
          return;
        }
        const reply = getNthLatestAssistantText(vm?.blocks ?? [], n);
        if (!reply.text) {
          props.onSetStatus(
            reply.total === 0
              ? "No assistant response to copy"
              : `Only ${reply.total} assistant response(s) available`,
          );
          return;
        }
        const res = copyToClipboard(reply.text);
        props.onSetStatus(
          res.ok
            ? `Copied response #${n} (${reply.text.length} chars via ${res.method})`
            : "Clipboard unavailable",
        );
        return;
      }
      case "/export": {
        if (!vm) {
          props.onSetStatus("Thread is still loading");
          return;
        }
        const md = formatTranscriptMarkdown(vm);
        if (!slash.args) {
          const res = copyToClipboard(md);
          props.onSetStatus(
            res.ok
              ? `Exported transcript to clipboard (${md.length} chars via ${res.method})`
              : "Clipboard unavailable (pass /export <path>)",
          );
          return;
        }
        const expanded = slash.args.startsWith("~/")
          ? `${homedir()}/${slash.args.slice(2)}`
          : slash.args;
        const dest = resolve(props.projectCwd ?? process.cwd(), expanded);
        try {
          mkdirSync(dirname(dest), { recursive: true });
          writeFileSync(dest, md, "utf8");
          props.onSetStatus(`Exported transcript to ${dest}`);
        } catch (err) {
          props.onSetStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      case "/diff":
        props.onOpenDiff(vm?.title ?? props.fallbackTitle, vm?.turnCount ?? 0);
        return;
      case "/compact":
        runAction(
          client.sendMessage({ threadId, text: "/compact", activeRunId: vm?.activeRunId, mode: "auto" }),
          "compact requested",
        );
        return;
      case "/stop":
        runAction(client.stopThread(threadId, vm?.activeRunId), "stop requested");
        return;
      case "/theme":
        props.onOpenTheme(slash.args);
        return;
      case "/doctor": {
        const enabledProviders = (props.serverConfig?.providers ?? []).filter((p) => p.enabled).length;
        props.onSetStatus(
          `doctor: t3@${client.info.descriptor.serverVersion ?? "unknown"} (${client.info.discovery.origin}) · sync:${syncStatus} · ${enabledProviders} providers · theme:${theme.name}`,
        );
        return;
      }
      case "/help":
        props.onOpenHelp();
        return;
      case "/exit":
        props.onQuit();
        return;
    }
  };

  const executeSlashCommandRef = useRef<(cmd: string) => void>(() => {});
  executeSlashCommandRef.current = (command: string) => {
    const slash = resolveSlashCommand(command);
    if (slash) executeSlashCommand(slash, {});
  };

  useEffect(() => {
    if (!props.onRegisterCommandRunner) return;
    props.onRegisterCommandRunner((command) => executeSlashCommandRef.current(command));
    return () => {
      props.onRegisterCommandRunner?.(null);
    };
  }, [props.onRegisterCommandRunner]);

  const handleSubmit = (
    mode: "auto" | "queue" | "steer",
    overrideState?: ComposerState,
    trailingDraft?: string,
  ) => {
    const target = overrideState ?? composer;
    const trimmed = target.text.trim();
    if (!trimmed) {
      if (trailingDraft) {
        const nextState = insertText(target, trailingDraft);
        composerRef.current = nextState;
        props.draftCache.set(threadId, nextState);
        setComposer(nextState);
      }
      return;
    }

    const slash = resolveSlashCommand(trimmed);
    if (slash) {
      executeSlashCommand(slash, { commitTarget: target, trailingDraft });
      return;
    }

    const submitted = applyCommittedComposer(target, trailingDraft);
    setScrollRows(0);
    runAction(
      client.sendMessage({
        threadId,
        text: submitted,
        activeRunId: vm?.activeRunId,
        mode,
      }),
    );
  };

  const composerHasFocus = activeInput && !hasBlockingCard;
  const isComposerFocused = composerHasFocus && focusPane === "composer";
  const isTranscriptFocused = composerHasFocus && focusPane === "transcript";

  const visibleQueuedRuns = useMemo(
    () => (vm?.queuedRuns ?? []).filter((r) => !cancellingRunIds.has(r.runId)),
    [vm?.queuedRuns, cancellingRunIds],
  );

  const popQueuedRun = (mode: "edit" | "cancel") => {
    const target = visibleQueuedRuns[visibleQueuedRuns.length - 1];
    if (!target) return;
    setCancellingRunIds((prev) => {
      const next = new Set(prev);
      next.add(target.runId);
      return next;
    });
    if (mode === "edit") {
      const nextComposer = recallQueuedText(composerRef.current, target.text);
      composerRef.current = nextComposer;
      props.draftCache.set(threadId, nextComposer);
      setComposer(nextComposer);
      props.onSetStatus("Queued message recalled to input");
    }
    client
      .cancelQueuedRun(threadId, target.runId)
      .then(() => {
        if (mode === "cancel") props.onSetStatus("queued message cancelled");
      })
      .catch((err: unknown) => {
        setCancellingRunIds((prev) => {
          const next = new Set(prev);
          next.delete(target.runId);
          return next;
        });
        props.onSetStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
      });
  };

  const composerWidth = composerContentWidth(cols);
  const maxEditorRows = Math.max(1, Math.min(6, rows - 8));
  const composerLayout = useMemo(
    () => layoutComposerLines(composer.text, composer.cursor, composerWidth),
    [composer.text, composer.cursor, composerWidth],
  );
  const editorRows = Math.min(maxEditorRows, Math.max(1, composerLayout.rows.length));
  const innerCardWidth = Math.max(30, cols - 6);
  const maxCardRows = Math.max(10, Math.floor(rows * 0.5));
  const estimateLines = (text: string) =>
    text
      .split(/\r?\n/)
      .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / innerCardWidth)), 0);
  const approvalRows = pendingApproval
    ? Math.min(maxCardRows, 6 + estimateLines(pendingApproval.detail) + pendingApproval.options.length)
    : pendingQuestion
      ? (() => {
          const q = pendingQuestion.questions[0];
          return Math.min(
            maxCardRows,
            6 +
              estimateLines(q?.question ?? "") +
              (q?.options.length ?? 0) +
              (q?.allowCustomAnswer !== false ? 1 : 0),
          );
        })()
      : 0;
  const hudConfig = props.hudConfig ?? DEFAULT_HUD_CONFIG;
  const statusBarRows =
    focusPane === "transcript"
      ? 1
      : hasStatusBarHudRow(hudConfig, {
            model: vm?.model ?? "",
            effort: vm?.effort ?? null,
            contextPercent: vm?.contextPercent ?? null,
            usedTokens: vm?.usedTokens ?? null,
            branch: vm?.branch ?? props.fallbackBranch,
          })
        ? 2
        : 1;
  const activityRows = showActivityRow ? 1 : 0;
  const fixedBottomRows =
    statusBarRows +
    activityRows +
    approvalRows +
    (visibleQueuedRuns.length ? 1 : 0) +
    2 +
    editorRows;
  const availableForFooter = Math.max(0, rows - fixedBottomRows);
  const maxSuggestions = Math.min(7, availableForFooter);
  const footerRows =
    suggestions.length > 0
      ? Math.min(maxSuggestions, suggestions.length)
      : vm?.isRunning && availableForFooter >= 1
        ? 1
        : 0;
  const composerRows = (visibleQueuedRuns.length ? 1 : 0) + 2 + editorRows + footerRows;
  const hasInlineDrawer = Boolean(props.inlineDrawer);
  const streamMaxRows = hasInlineDrawer
    ? Math.max(0, rows - Math.min(drawerHeight || 14, Math.max(8, rows)))
    : Math.max(0, rows - statusBarRows - activityRows - composerRows - approvalRows);
  const scrollStep = Math.max(3, Math.floor(Math.max(4, streamMaxRows) / 2));

  useSessionInput({
    activeInput,
    composerContentWidth: composerWidth,
    streamMaxRows,
    scrollStep,
    maxScrollRef,
    mouseBus: props.mouseBus,
    specialKeyBus: props.specialKeyBus,
    hubKeybinding: props.hubKeybinding,
    vm,
    composer,
    hasBlockingCard,
    composerHasFocus,
    isComposerFocused,
    focusPane,
    activeTrigger,
    suggestions,
    clampedSuggestionIdx,
    visibleQueuedCount: visibleQueuedRuns.length,
    setComposer,
    setFocusPane,
    setScrollRows,
    setExpandedAll,
    setSuggestionIdx,
    onSetStatus: props.onSetStatus,
    onReturnToHub: props.onReturnToHub,
    onSubmit: handleSubmit,
    onPopQueuedRun: popQueuedRun,
    onCycleRuntimeMode: (nextMode) => {
      props.onSetStatus(null);
      runAction(client.setRuntimeMode(threadId, nextMode));
    },
    onStopRun: () => {
      if (vm?.isRunning) {
        runAction(client.stopThread(threadId, vm.activeRunId), "interrupt requested");
      }
    },
    onOpenModelPicker: () => {
      props.onOpenModelPicker(
        vm?.providerInstanceId ?? "",
        vm?.model ?? "",
        vm?.modelSelection ?? null,
      );
    },
    onStepEffort: (delta) => {
      if (!vm) return;
      if (!currentEffortSpec) {
        props.onSetStatus(`Current model (${vm.model}) has no adjustable effort`);
        return;
      }
      const nextEffort = stepEffortChoice(currentEffortSpec, currentEffortId, delta);
      if (nextEffort === null || nextEffort === currentEffortId) return;
      const nextSelection = applyEffortToSelection({
        instanceId: vm.providerInstanceId as ProviderInstanceId,
        model: vm.model,
        baseOptions: vm.modelSelection.options,
        spec: currentEffortSpec,
        effortId: nextEffort,
      });
      const label =
        currentEffortSpec.choices.find((c) => c.id === nextEffort)?.label ?? nextEffort;
      runAction(
        client.setModelSelection(threadId, nextSelection, vm.providerInstanceId),
        `effort -> ${label} (${nextEffort})`,
      );
    },
  });

  const runElapsedSec =
    vm?.isRunning && vm.runStartedAtMs
      ? Math.max(0, Math.floor((Date.now() - vm.runStartedAtMs) / 1000))
      : 0;

  const scrollLabel =
    scrollStats.clampedScroll > 0
      ? scrollStats.maxScroll > 0
        ? `↑ ${scrollStats.clampedScroll} rows (${Math.round(((scrollStats.maxScroll - scrollStats.clampedScroll) / scrollStats.maxScroll) * 100)}%)`
        : `↑ ${scrollStats.clampedScroll} rows`
      : isTranscriptFocused
        ? "SCROLL · bottom"
        : null;

  return (
    <Box flexDirection="column" width={cols} height={rows}>
      {streamMaxRows > 0 ? (
        <Box flexDirection="column" flexShrink={1}>
          <MessageStream
            theme={theme}
            cols={cols}
            maxRows={streamMaxRows}
            threadId={threadId}
            blocks={vm?.blocks ?? []}
            scrollRows={scrollRows}
            expandedAll={expandedAll}
            focused={isTranscriptFocused}
            tick={hasAnimatingBlock || syncStatus !== "live" || historyMeta.loading ? tick : 0}
            syncStatus={syncStatus}
            hasMoreHistory={historyMeta.hasMoreHistory}
            loadingEarlier={historyMeta.loading}
            onLoadEarlier={handleLoadEarlier}
            onScrollStatsChange={handleScrollStatsChange}
          />
        </Box>
      ) : null}

      {hasInlineDrawer ? (
        <Box ref={drawerRef} flexDirection="column" flexShrink={0} width={cols}>
          {props.inlineDrawer}
        </Box>
      ) : (
        <>
          {showActivityRow ? (
            <Box flexShrink={0} height={1} overflow="hidden" paddingX={1}>
              <Text color={theme.claude} wrap="truncate">
                {`${getShimmerFrame(tick)} Thinking…`}
              </Text>
              <Text color={theme.secondaryText} wrap="truncate">
                {` (${runElapsedSec}s · esc to interrupt)`}
              </Text>
            </Box>
          ) : null}

          {pendingApproval ? (
            <Box flexShrink={0} maxHeight={approvalRows} overflow="hidden" paddingX={1}>
              <InlineApproval
                key={pendingApproval.requestId}
                theme={theme}
                cols={cols}
                approval={pendingApproval}
                activeInput={activeInput}
                onRespond={(requestId, decision) => {
                  runAction(client.respondToRequest({ threadId, requestId, decision }));
                }}
              />
            </Box>
          ) : null}

          {pendingQuestion ? (
            <Box flexShrink={0} maxHeight={approvalRows} overflow="hidden" paddingX={1}>
              <InlineQuestion
                key={pendingQuestion.requestId}
                theme={theme}
                cols={cols}
                rows={rows}
                card={pendingQuestion}
                activeInput={activeInput}
                onSubmit={(requestId, answers) => {
                  runAction(client.respondToRequest({ threadId, requestId, answers }));
                }}
              />
            </Box>
          ) : null}

          <Box flexShrink={0}>
            <Composer
              theme={theme}
              cols={cols}
              rows={rows}
              maxEditorRows={maxEditorRows}
              maxSuggestions={maxSuggestions}
              state={composer}
              focused={isComposerFocused}
              isRunning={vm?.isRunning ?? false}
              queuedRuns={visibleQueuedRuns}
              suggestions={suggestions}
              suggestionIdx={clampedSuggestionIdx}
              topBadge={scrollLabel}
              placeholder="Ask anything, / for commands, @ for files"
            />
          </Box>

          <Box flexShrink={0}>
            <StatusBar
              theme={theme}
              cols={cols}
              hud={hudConfig}
              providerBadge={vm?.providerBadge ?? "…"}
              model={vm?.model ?? ""}
              effort={vm?.effort ?? null}
              runtimeMode={vm?.runtimeMode ?? "approval-required"}
              interactionMode={vm?.interactionMode ?? "default"}
              contextPercent={vm?.contextPercent ?? null}
              usedTokens={vm?.usedTokens ?? null}
              maxTokens={vm?.maxTokens ?? null}
              branch={vm?.branch ?? props.fallbackBranch}
              focusPane={focusPane}
              statusMessage={props.statusMessage}
              syncStatus={syncStatus}
              tick={syncStatus === "live" ? 0 : tick}
            />
          </Box>
        </>
      )}
    </Box>
  );
}
