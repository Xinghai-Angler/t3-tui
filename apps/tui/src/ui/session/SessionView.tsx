import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, usePaste } from "ink";
import { getShimmerFrame, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { copyToClipboard } from "../../platform/clipboard.ts";
import { matchesInkKeybinding, parseKeybinding } from "../../platform/config.ts";
import type { MouseEventBus, SpecialKeyBus } from "../../platform/mouseInput.ts";
import {
  applyTriggerReplacement,
  commitComposer,
  createComposerState,
  deleteBackward,
  deleteForward,
  deleteWordBackward,
  detectActiveTrigger,
  extractBracketedPaste,
  insertText,
  killToLineEnd,
  killToLineStart,
  lineAndColumn,
  matchSlashCommands,
  moveDownOrHistory,
  moveLeft,
  moveLineEnd,
  moveLineStart,
  moveRight,
  moveUpOrHistory,
  recallQueuedText,
  resolveSlashCommand,
  type ComposerState,
} from "../../state/composerBuffer.ts";
import { createFrameThrottler, projectThreadToSessionView, type SessionViewModel } from "../../state/sessionProjection.ts";
import type { T3AppClient } from "../../state/sessionClient.ts";
import type { OrchestrationV2ThreadProjection, ProjectEntry, RunId, RuntimeMode } from "../../t3-bridge/index.ts";
import { SessionHeader } from "./SessionHeader.tsx";
import { MessageStream, type ScrollStats } from "./MessageStream.tsx";
import { InlineApproval } from "./InlineApproval.tsx";
import { InlineQuestion } from "./InlineQuestion.tsx";
import { Composer, type AutocompleteItem } from "./Composer.tsx";
import { StatusBar } from "./StatusBar.tsx";

const RUNTIME_CYCLE: readonly RuntimeMode[] = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
];

export interface SessionViewProps {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly client: T3AppClient;
  readonly mouseBus?: MouseEventBus;
  readonly specialKeyBus?: SpecialKeyBus;
  readonly hubKeybinding?: string;
  readonly threadId: string;
  readonly projectTitle: string;
  readonly projectCwd: string | null;
  readonly fallbackTitle: string;
  readonly fallbackBranch: string | null;
  readonly draftCache: Map<string, ComposerState>;
  readonly activeInput: boolean;
  readonly statusMessage: string | null;
  readonly onSetStatus: (msg: string | null) => void;
  readonly onReturnToHub: () => void;
  readonly onOpenNewThread: () => void;
  readonly onOpenModelPicker: (currentInstanceId: string, currentModel: string) => void;
  readonly onOpenDiff: (title: string, turnCount: number) => void;
  readonly onOpenHelp: () => void;
  readonly onOpenTheme: (themeName?: string) => void;
  readonly onViewModelChange: (vm: SessionViewModel | null) => void;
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

  // Persist draft across Hub <-> Session transitions.
  useEffect(() => {
    setComposer(props.draftCache.get(threadId) ?? createComposerState());
    setFocusPane("composer");
    setScrollRows(0);
    setExpandedAll(false);
    setHistoryMeta({ hasMoreHistory: false, loading: false });
    setCancellingRunIds(new Set());
    return () => {
      props.draftCache.set(threadId, composerRef.current);
    };
  }, [threadId]);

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

  // Spinner animation timer (only runs when there is active work or sync/history loading).
  useEffect(() => {
    if (!needsSpinner) return;
    const timer = setInterval(() => setTick((t) => t + 1), 180);
    return () => clearInterval(timer);
  }, [needsSpinner]);

  // Subscribe to official EnvironmentThreads projection with 30fps coalescing throttle.
  useEffect(() => {
    const throttler = createFrameThrottler<OrchestrationV2ThreadProjection>((projection) => {
      const nextVm = projectThreadToSessionView(projection);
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
      props.onViewModelChange(null);
    };
  }, [client, threadId]);

  const activeTrigger = useMemo(
    () => detectActiveTrigger(composer.text, composer.cursor),
    [composer.text, composer.cursor],
  );

  // Query project files when typing @...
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

  const suggestions: readonly AutocompleteItem[] = useMemo(() => {
    if (!activeTrigger) return [];
    if (activeTrigger.kind === "slash") {
      return matchSlashCommands(activeTrigger.query).map((c) => ({
        label: c.name,
        detail: c.aliases.length > 0 ? `${c.description} (${c.aliases.join(", ")})` : c.description,
      }));
    }
    return fileEntries.map((e) => ({
      label: `@${e.path}`,
      detail: e.kind,
    }));
  }, [activeTrigger, fileEntries]);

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

  const handleSubmit = (mode: "auto" | "queue" | "steer", overrideState?: ComposerState) => {
    const target = overrideState ?? composer;
    const raw = target.text;
    const trimmed = raw.trim();
    if (!trimmed) return;

    const slash = resolveSlashCommand(trimmed);
    if (slash) {
      const { nextState } = commitComposer(target);
      composerRef.current = nextState;
      props.draftCache.set(threadId, nextState);
      setComposer(nextState);
      switch (slash.canonical) {
        case "/hub":
          props.onReturnToHub();
          return;
        case "/new":
          props.onOpenNewThread();
          return;
        case "/model":
          props.onOpenModelPicker(vm?.providerInstanceId ?? "", vm?.model ?? "");
          return;
        case "/mode": {
          const curIdx = RUNTIME_CYCLE.indexOf(vm?.runtimeMode ?? "approval-required");
          const nextMode = RUNTIME_CYCLE[(curIdx + 1) % RUNTIME_CYCLE.length]!;
          props.onSetStatus(null);
          runAction(client.setRuntimeMode(threadId, nextMode));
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
        case "/help":
          props.onOpenHelp();
          return;
      }
    }

    const { submitted, nextState } = commitComposer(target);
    composerRef.current = nextState;
    props.draftCache.set(threadId, nextState);
    setComposer(nextState);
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

  const editorRows = Math.min(6, Math.max(1, composer.text.split("\n").length));
  const footerRows = suggestions.length > 0 ? Math.min(7, suggestions.length) : vm?.isRunning ? 1 : 0;
  const composerRows = (visibleQueuedRuns.length ? 1 : 0) + 2 + editorRows + footerRows;
  const approvalRows = pendingApproval ? 9 : pendingQuestion ? 10 : 0;
  const activityRows = showActivityRow ? 1 : 0;
  const streamMaxRows = Math.max(4, rows - 3 - activityRows - composerRows - approvalRows);
  const scrollStep = Math.max(3, Math.floor(streamMaxRows / 2));

  useEffect(() => {
    const bus = props.mouseBus;
    if (!bus || !activeInput) return;
    return bus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        if (ev.direction === "up") {
          setScrollRows((s) => Math.min(maxScrollRef.current, s + 3));
        } else {
          setScrollRows((s) => Math.max(0, s - 3));
        }
      } else if (ev.kind === "click" && ev.button === "left") {
        if (ev.row === 1 && ev.col >= cols - 6) {
          props.onReturnToHub();
        } else if (!hasBlockingCard) {
          if (ev.row >= 3 && ev.row <= 2 + streamMaxRows) {
            setFocusPane("transcript");
          } else if (ev.row > 2 + streamMaxRows) {
            setFocusPane("composer");
          }
        }
      }
    });
  }, [props.mouseBus, activeInput, hasBlockingCard, streamMaxRows, cols, props.onReturnToHub]);

  usePaste(
    (text) => {
      setComposer((c) => insertText(c, text));
    },
    { isActive: isComposerFocused },
  );

  const parsedHubKey = useMemo(
    () => (props.hubKeybinding ? parseKeybinding(props.hubKeybinding, "keybindings.hub") : undefined),
    [props.hubKeybinding],
  );

  useEffect(() => {
    const bus = props.specialKeyBus;
    if (!bus || !activeInput) return;
    return bus.subscribe((fnKey) => {
      if (fnKey === "f2" || (parsedHubKey?.kind === "fn" && parsedHubKey.fnKey === fnKey)) {
        props.onReturnToHub();
      }
    });
  }, [props.specialKeyBus, activeInput, parsedHubKey, props.onReturnToHub]);

  useInput(
    (rawInput, key) => {
      if (!activeInput) return;

      // Global session shortcuts that work even when approval/question cards are shown.
      if (
        (key.ctrl && rawInput === "g") ||
        matchesInkKeybinding(parsedHubKey, rawInput, key)
      ) {
        props.onReturnToHub();
        return;
      }
      if (key.ctrl && rawInput === "o") {
        setExpandedAll((v) => !v);
        return;
      }
      if (key.ctrl && rawInput === "x" && visibleQueuedRuns.length) {
        popQueuedRun("cancel");
        return;
      }

      if (!composerHasFocus) return;

      // Transcript focus mode: full keyboard scrolling, jump, and copy without fighting composer input.
      if (focusPane === "transcript") {
        if (key.escape || key.tab || key.return || rawInput === "i") {
          setFocusPane("composer");
          return;
        }
        if (key.upArrow || rawInput === "k") {
          setScrollRows((s) => Math.min(maxScrollRef.current, s + 1));
          return;
        }
        if (key.downArrow || rawInput === "j") {
          setScrollRows((s) => Math.max(0, s - 1));
          return;
        }
        if (key.pageUp || (key.ctrl && rawInput === "u") || rawInput === "b") {
          setScrollRows((s) => Math.min(maxScrollRef.current, s + scrollStep));
          return;
        }
        if (key.pageDown || (key.ctrl && rawInput === "d") || rawInput === " ") {
          setScrollRows((s) => Math.max(0, s - scrollStep));
          return;
        }
        if (key.home || rawInput === "g") {
          setScrollRows(Math.max(1, maxScrollRef.current));
          return;
        }
        if (key.end || rawInput === "G") {
          setScrollRows(0);
          return;
        }
        if (rawInput === "y") {
          const lastAssistant = vm?.blocks
            .slice()
            .reverse()
            .find((b) => b.kind === "assistant");
          if (lastAssistant && lastAssistant.kind === "assistant") {
            const res = copyToClipboard(lastAssistant.text);
            props.onSetStatus(res.ok ? `Copied latest response (${res.method})` : "Clipboard unavailable");
          } else {
            props.onSetStatus("No assistant response to copy");
          }
          return;
        }
        return;
      }

      // Detect bracketed paste first so multi-line pastes insert verbatim without sending.
      const paste = extractBracketedPaste(rawInput);
      if (paste.pasted) {
        setComposer((c) => insertText(c, paste.content));
        return;
      }

      if (key.shift && key.tab) {
        const curIdx = RUNTIME_CYCLE.indexOf(vm?.runtimeMode ?? "approval-required");
        const nextMode = RUNTIME_CYCLE[(curIdx + 1) % RUNTIME_CYCLE.length]!;
        props.onSetStatus(null);
        runAction(client.setRuntimeMode(threadId, nextMode));
        return;
      }

      if (key.escape) {
        if (suggestions.length > 0 && activeTrigger) {
          setComposer((c) => applyTriggerReplacement(c, activeTrigger, ""));
        } else if (vm?.isRunning) {
          runAction(client.stopThread(threadId, vm.activeRunId), "interrupt requested");
        }
        return;
      }

      if (key.pageUp || (key.shift && key.upArrow) || (key.ctrl && rawInput === "u")) {
        if (key.ctrl && rawInput === "u" && composer.text.length > 0) {
          setComposer((c) => killToLineStart(c));
        } else {
          setScrollRows((s) => Math.min(maxScrollRef.current, s + scrollStep));
        }
        return;
      }
      if (key.pageDown || (key.shift && key.downArrow) || (key.ctrl && rawInput === "d")) {
        setScrollRows((s) => Math.max(0, s - scrollStep));
        return;
      }

      // Autocomplete navigation
      if (suggestions.length > 0 && activeTrigger) {
        if (key.tab) {
          const picked = suggestions[clampedSuggestionIdx];
          if (picked) {
            const suffix = activeTrigger.kind === "slash" ? "" : " ";
            setComposer((c) => applyTriggerReplacement(c, activeTrigger, picked.label + suffix));
            setSuggestionIdx(0);
          }
          return;
        }
        if (key.downArrow) {
          setSuggestionIdx((i) => Math.min(suggestions.length - 1, i + 1));
          return;
        }
        if (key.upArrow) {
          setSuggestionIdx((i) => Math.max(0, i - 1));
          return;
        }
        if (key.return && activeTrigger.kind === "slash" && !resolveSlashCommand(composer.text)) {
          const picked = suggestions[clampedSuggestionIdx];
          if (picked) {
            setComposer((c) => applyTriggerReplacement(c, activeTrigger, picked.label));
            setSuggestionIdx(0);
          }
          return;
        }
      }

      if (key.tab) {
        setFocusPane("transcript");
        return;
      }

      if (key.upArrow) {
        const { lineIndex } = lineAndColumn(composer.text, composer.cursor);
        if (lineIndex === 0 && visibleQueuedRuns.length > 0) {
          popQueuedRun("edit");
          return;
        }
        if (composer.text === "" && composer.history.length === 0) {
          setFocusPane("transcript");
          setScrollRows((s) => Math.min(maxScrollRef.current, s + 3));
          return;
        }
        setComposer((c) => moveUpOrHistory(c));
        return;
      }

      // Newline shortcuts: Ctrl+j, Shift+Enter (Kitty / modifyOtherKeys), or raw LF.
      if ((key.ctrl && rawInput === "j") || (key.shift && key.return) || rawInput === "\n") {
        setComposer((c) => insertText(c, "\n"));
        return;
      }
      // Alt+Enter (\x1b\r): steer when running, newline when idle (matches Claude Code /terminal-setup).
      if (key.meta && key.return) {
        if (vm?.isRunning) handleSubmit("steer");
        else setComposer((c) => insertText(c, "\n"));
        return;
      }
      if (key.return) {
        // Universal Claude Code fallback: backslash + Enter inserts a newline.
        if (composer.cursor > 0 && composer.text[composer.cursor - 1] === "\\") {
          setComposer((c) => insertText(deleteBackward(c), "\n"));
          return;
        }
        handleSubmit(vm?.isRunning ? "queue" : "auto");
        return;
      }

      // Fast typing or stream coalescing can merge printable text with CR into a single chunk (e.g. "b\r").
      if (!key.ctrl && !key.meta && rawInput.includes("\r")) {
        const crIdx = rawInput.indexOf("\r");
        const before = rawInput.slice(0, crIdx);
        const merged = before ? insertText(composer, before) : composer;
        if (merged.cursor > 0 && merged.text[merged.cursor - 1] === "\\") {
          setComposer(insertText(deleteBackward(merged), "\n"));
          return;
        }
        handleSubmit(vm?.isRunning ? "queue" : "auto", merged);
        return;
      }

      if (key.leftArrow) {
        setComposer((c) => moveLeft(c));
      } else if (key.rightArrow) {
        setComposer((c) => moveRight(c));
      } else if (key.downArrow) {
        setComposer((c) => moveDownOrHistory(c));
      } else if (key.ctrl && rawInput === "a") {
        setComposer((c) => moveLineStart(c));
      } else if (key.ctrl && rawInput === "e") {
        setComposer((c) => moveLineEnd(c));
      } else if (key.ctrl && rawInput === "k") {
        setComposer((c) => killToLineEnd(c));
      } else if (key.ctrl && rawInput === "w") {
        setComposer((c) => deleteWordBackward(c));
      } else if (key.backspace) {
        setComposer((c) => deleteBackward(c));
      } else if (key.delete) {
        setComposer((c) => deleteForward(c));
      } else if (!key.ctrl && !key.meta && rawInput) {
        setComposer((c) => insertText(c, rawInput));
      }
    },
    { isActive: activeInput },
  );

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
      <Box flexShrink={0}>
        <SessionHeader
          theme={theme}
          cols={cols}
          projectTitle={props.projectTitle}
          branch={vm?.branch ?? props.fallbackBranch}
          title={vm?.title ?? props.fallbackTitle}
          syncStatus={syncStatus}
          focusPane={focusPane}
          scrollLabel={scrollLabel}
          tick={syncStatus === "live" ? 0 : tick}
        />
      </Box>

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
        <Box flexShrink={0} paddingX={1}>
          <InlineApproval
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
        <Box flexShrink={0} paddingX={1}>
          <InlineQuestion
            theme={theme}
            cols={cols}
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
          state={composer}
          focused={isComposerFocused}
          isRunning={vm?.isRunning ?? false}
          queuedRuns={visibleQueuedRuns}
          suggestions={suggestions}
          suggestionIdx={clampedSuggestionIdx}
          placeholder="Ask anything, / for commands, @ for files"
        />
      </Box>

      <Box flexShrink={0}>
        <StatusBar
          theme={theme}
          cols={cols}
          providerBadge={vm?.providerBadge ?? "…"}
          model={vm?.model ?? ""}
          runtimeMode={vm?.runtimeMode ?? "approval-required"}
          interactionMode={vm?.interactionMode ?? "default"}
          contextPercent={vm?.contextPercent ?? null}
          focusPane={focusPane}
          statusMessage={props.statusMessage}
        />
      </Box>
    </Box>
  );
}
