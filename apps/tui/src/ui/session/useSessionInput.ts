import { useEffect, useMemo, useRef } from "react";
import { useInput, usePaste } from "ink";
import { copyToClipboard } from "../../platform/clipboard.ts";
import { matchesInkKeybinding, parseKeybinding } from "../../platform/config.ts";
import type { MouseEventBus, SpecialKeyBus } from "../../platform/mouseInput.ts";
import {
  applyTriggerReplacement,
  clearComposer,
  deleteBackward,
  deleteForward,
  deleteWordBackward,
  extractBracketedPaste,
  insertText,
  killToLineEnd,
  killToLineStart,
  layoutComposerLines,
  matchSlashCommands,
  moveDownVisualOrHistory,
  moveLeft,
  moveLineEnd,
  moveLineStart,
  moveRight,
  moveUpVisualOrHistory,
  resolveSlashCommand,
  splitCoalescedReturn,
  togglePromptStash,
  undoComposer,
  type ActiveTrigger,
  type ComposerState,
} from "../../state/composerBuffer.ts";
import { RUNTIME_MODES, type SessionViewModel } from "../../state/sessionProjection.ts";
import type { RuntimeMode } from "../../t3-bridge/index.ts";
import type { AutocompleteItem } from "./Composer.tsx";

export interface UseSessionInputParams {
  readonly activeInput: boolean;
  readonly composerContentWidth: number;
  readonly streamMaxRows: number;
  readonly scrollStep: number;
  readonly maxScrollRef: React.MutableRefObject<number>;
  readonly mouseBus?: MouseEventBus;
  readonly specialKeyBus?: SpecialKeyBus;
  readonly hubKeybinding?: string;
  readonly vm: SessionViewModel | null;
  readonly composer: ComposerState;
  readonly hasBlockingCard: boolean;
  readonly composerHasFocus: boolean;
  readonly isComposerFocused: boolean;
  readonly focusPane: "composer" | "transcript";
  readonly activeTrigger: ActiveTrigger;
  readonly suggestions: readonly AutocompleteItem[];
  readonly clampedSuggestionIdx: number;
  readonly visibleQueuedCount: number;
  readonly setComposer: React.Dispatch<React.SetStateAction<ComposerState>>;
  readonly setFocusPane: React.Dispatch<React.SetStateAction<"composer" | "transcript">>;
  readonly setScrollRows: React.Dispatch<React.SetStateAction<number>>;
  readonly setExpandedAll: React.Dispatch<React.SetStateAction<boolean>>;
  readonly setSuggestionIdx: React.Dispatch<React.SetStateAction<number>>;
  readonly onSetStatus: (msg: string | null) => void;
  readonly onReturnToHub: () => void;
  readonly onSubmit: (
    mode: "auto" | "queue" | "steer",
    overrideState?: ComposerState,
    trailingDraft?: string,
  ) => void;
  readonly onPopQueuedRun: (mode: "edit" | "cancel") => void;
  readonly onCycleRuntimeMode: (nextMode: RuntimeMode) => void;
  readonly onStopRun: () => void;
  readonly onOpenModelPicker: () => void;
  readonly onStepEffort: (delta: 1 | -1) => void;
}

export function useSessionInput(p: UseSessionInputParams): void {
  const {
    activeInput,
    composerContentWidth,
    streamMaxRows,
    scrollStep,
    maxScrollRef,
    mouseBus,
    specialKeyBus,
    hubKeybinding,
    vm,
    composer,
    hasBlockingCard,
    composerHasFocus,
    isComposerFocused,
    focusPane,
    activeTrigger,
    suggestions,
    clampedSuggestionIdx,
    visibleQueuedCount,
    setComposer,
    setFocusPane,
    setScrollRows,
    setExpandedAll,
    setSuggestionIdx,
    onSetStatus,
    onReturnToHub,
    onSubmit,
    onPopQueuedRun,
    onCycleRuntimeMode,
    onStopRun,
    onOpenModelPicker,
    onStepEffort,
  } = p;

  const lastEscAtRef = useRef(0);

  useEffect(() => {
    if (!mouseBus || !activeInput) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        if (ev.direction === "up") {
          setScrollRows((s) => Math.min(maxScrollRef.current, s + 3));
        } else {
          setScrollRows((s) => Math.max(0, s - 3));
        }
      } else if (ev.kind === "click" && ev.button === "left" && !hasBlockingCard) {
        if (ev.row >= 1 && ev.row <= streamMaxRows) {
          setFocusPane("transcript");
        } else if (ev.row > streamMaxRows) {
          setFocusPane("composer");
        }
      }
    });
  }, [mouseBus, activeInput, hasBlockingCard, streamMaxRows]);

  const parsedHubKey = useMemo(
    () => (hubKeybinding ? parseKeybinding(hubKeybinding, "keybindings.hub") : undefined),
    [hubKeybinding],
  );

  useEffect(() => {
    if (!specialKeyBus || !activeInput) return;
    return specialKeyBus.subscribe((fnKey) => {
      if (fnKey === "f2" || (parsedHubKey?.kind === "fn" && parsedHubKey.fnKey === fnKey)) {
        onReturnToHub();
      }
    });
  }, [specialKeyBus, activeInput, parsedHubKey, onReturnToHub]);

  usePaste(
    (text) => {
      setComposer((c) => insertText(c, text));
    },
    { isActive: isComposerFocused },
  );

  useInput(
    (rawInput, key) => {
      if (!activeInput) return;

      // Global session shortcuts that work even when approval/question cards are shown.
      if ((key.ctrl && rawInput === "g") || matchesInkKeybinding(parsedHubKey, rawInput, key)) {
        onReturnToHub();
        return;
      }
      if (key.ctrl && rawInput === "o") {
        setExpandedAll((v) => !v);
        return;
      }
      if (key.ctrl && rawInput === "x" && visibleQueuedCount > 0) {
        onPopQueuedRun("cancel");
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
            onSetStatus(res.ok ? `Copied latest response (${res.method})` : "Clipboard unavailable");
          } else {
            onSetStatus("No assistant response to copy");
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

      if (!key.escape) {
        lastEscAtRef.current = 0;
      }

      if (key.shift && key.tab) {
        const curIdx = RUNTIME_MODES.findIndex((m) => m.value === (vm?.runtimeMode ?? "approval-required"));
        const nextMode = RUNTIME_MODES[(curIdx + 1) % RUNTIME_MODES.length]!.value;
        onCycleRuntimeMode(nextMode);
        return;
      }

      if (key.meta && (rawInput === "p" || rawInput === "P")) {
        onOpenModelPicker();
        return;
      }
      if (key.ctrl && rawInput === "s") {
        const res = togglePromptStash(composer);
        if (res.action !== "empty") setComposer(res.state);
        onSetStatus(
          res.action === "stashed"
            ? "Prompt stashed (Ctrl+s to restore)"
            : res.action === "restored"
              ? "Stashed prompt restored"
              : res.action === "swapped"
                ? "Swapped draft with stashed prompt"
                : "Nothing to stash",
        );
        return;
      }
      if ((key.ctrl && (rawInput === "_" || (key.shift && rawInput === "-"))) || rawInput === "\x1f") {
        const res = undoComposer(composer);
        if (res.undone) {
          setComposer(res.state);
          onSetStatus("Undone");
        } else {
          onSetStatus("Nothing to undo");
        }
        return;
      }

      if (key.escape) {
        if (suggestions.length > 0 && activeTrigger) {
          lastEscAtRef.current = 0;
          if (
            activeTrigger.query === "" &&
            (activeTrigger.kind === "effort" || activeTrigger.kind === "threadTarget")
          ) {
            setComposer((c) => ({ ...c, text: "", cursor: 0, historyIndex: -1 }));
          } else {
            setComposer((c) => applyTriggerReplacement(c, activeTrigger, ""));
          }
        } else if (vm?.isRunning) {
          lastEscAtRef.current = 0;
          onStopRun();
        } else if (composer.text.length > 0) {
          const now = Date.now();
          if (now - lastEscAtRef.current < 1500) {
            lastEscAtRef.current = 0;
            setComposer((c) => clearComposer(c));
            onSetStatus("Input cleared");
          } else {
            lastEscAtRef.current = now;
            onSetStatus("Press Esc again to clear input");
          }
        }
        return;
      }

      if (key.shift && key.upArrow) {
        onStepEffort(1);
        return;
      }
      if (key.shift && key.downArrow) {
        onStepEffort(-1);
        return;
      }

      if (key.pageUp || (key.ctrl && rawInput === "u")) {
        if (key.ctrl && rawInput === "u" && composer.text.length > 0) {
          setComposer((c) => killToLineStart(c));
        } else {
          setScrollRows((s) => Math.min(maxScrollRef.current, s + scrollStep));
        }
        return;
      }
      if (key.pageDown || (key.ctrl && rawInput === "d")) {
        setScrollRows((s) => Math.max(0, s - scrollStep));
        return;
      }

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
        if (key.return && activeTrigger.kind === "slash") {
          const picked = suggestions[clampedSuggestionIdx];
          if (picked) {
            const completed = applyTriggerReplacement(composer, activeTrigger, picked.label);
            setSuggestionIdx(0);
            onSubmit("auto", completed);
            return;
          }
        }
        if (key.return && activeTrigger.kind === "file") {
          const picked = suggestions[clampedSuggestionIdx];
          if (picked) {
            setComposer((c) => applyTriggerReplacement(c, activeTrigger, `${picked.label} `));
            setSuggestionIdx(0);
            return;
          }
        }
      }

      if (key.tab) {
        setFocusPane("transcript");
        return;
      }

      if (key.upArrow) {
        const { cursorRow } = layoutComposerLines(composer.text, composer.cursor, composerContentWidth);
        if (cursorRow === 0 && visibleQueuedCount > 0) {
          onPopQueuedRun("edit");
          return;
        }
        if (composer.text === "" && composer.history.length === 0) {
          setFocusPane("transcript");
          setScrollRows((s) => Math.min(maxScrollRef.current, s + 3));
          return;
        }
        setComposer((c) => moveUpVisualOrHistory(c, composerContentWidth));
        return;
      }

      if ((key.ctrl && rawInput === "j") || (key.shift && key.return) || rawInput === "\n") {
        setComposer((c) => insertText(c, "\n"));
        return;
      }
      if (key.meta && key.return) {
        if (vm?.isRunning) onSubmit("steer");
        else setComposer((c) => insertText(c, "\n"));
        return;
      }
      if (key.return) {
        if (composer.cursor > 0 && composer.text[composer.cursor - 1] === "\\") {
          setComposer((c) => insertText(deleteBackward(c), "\n"));
          return;
        }
        onSubmit(vm?.isRunning ? "queue" : "auto");
        return;
      }

      // Fast typing or stream coalescing can merge printable text with CR (e.g. "b\r" or "hi\rbye").
      if (!key.ctrl && !key.meta) {
        const split = splitCoalescedReturn(rawInput);
        if (split) {
          const merged = split.before ? insertText(composer, split.before) : composer;
          if (merged.cursor > 0 && merged.text[merged.cursor - 1] === "\\") {
            setComposer(insertText(deleteBackward(merged), `\n${split.after}`));
            return;
          }
          if (!split.after && merged.text.startsWith("/") && !/\s/.test(merged.text)) {
            if (!resolveSlashCommand(merged.text)) {
              const matches = matchSlashCommands(merged.text.slice(1));
              if (matches.length > 0) {
                const completed = { ...merged, text: matches[0]!.name, cursor: matches[0]!.name.length };
                setSuggestionIdx(0);
                onSubmit("auto", completed);
                return;
              }
            }
          }
          onSubmit(vm?.isRunning ? "queue" : "auto", merged, split.after);
          return;
        }
      }

      if (key.leftArrow) {
        setComposer((c) => moveLeft(c));
      } else if (key.rightArrow) {
        setComposer((c) => moveRight(c));
      } else if (key.downArrow) {
        setComposer((c) => moveDownVisualOrHistory(c, composerContentWidth));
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
}
