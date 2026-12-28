import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, usePaste, type DOMElement } from "ink";
import stringWidth from "string-width";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { TerminalCursorAnchor } from "../hooks/TerminalCursorAnchor.tsx";
import type { MouseEventBus } from "../../platform/mouseInput.ts";
import {
  composerContentWidth,
  computeEditorViewport,
  createComposerState,
  deleteBackward,
  deleteForward,
  deleteWordBackward,
  extractBracketedPaste,
  insertText,
  killToLineEnd,
  killToLineStart,
  layoutComposerLines,
  moveDownVisualOrHistory,
  moveLeft,
  moveLineEnd,
  moveLineStart,
  moveRight,
  moveUpVisualOrHistory,
  splitCoalescedReturn,
  type ComposerState,
} from "../../state/composerBuffer.ts";
import {
  filterCrossSessionCandidates,
  type CrossSessionCandidate,
  type CrossSessionMode,
} from "../../state/crossSession.ts";
import type { HubThreadRow } from "../../state/hubProjection.ts";

export function CrossSessionModal({
  theme,
  cols,
  rows,
  mouseBus,
  candidates,
  initialMode,
  initialFilter,
  initialTargetThreadId,
  onSend,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly mouseBus?: MouseEventBus;
  readonly candidates: readonly CrossSessionCandidate[];
  readonly initialMode: CrossSessionMode;
  readonly initialFilter?: string;
  readonly initialTargetThreadId?: string;
  readonly onSend: (input: {
    readonly target: HubThreadRow;
    readonly mode: CrossSessionMode;
    readonly message: string;
    readonly jumpToTarget: boolean;
  }) => void;
  readonly onClose: () => void;
}) {
  const initialTarget = initialTargetThreadId
    ? (candidates.find((c) => c.thread.id === initialTargetThreadId) ?? null)
    : null;

  const [mode, setMode] = useState<CrossSessionMode>(initialMode);
  const [jumpAfterSend, setJumpAfterSend] = useState(false);
  const [step, setStep] = useState<"select" | "compose">(initialTarget ? "compose" : "select");
  const [filter, setFilter] = useState(initialFilter ?? "");
  const [idx, setIdx] = useState(0);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(
    initialTarget?.thread.id ?? null,
  );
  const [composer, setComposer] = useState<ComposerState>(() => createComposerState());
  const filterRef = useRef<DOMElement>(null);
  const editorRef = useRef<DOMElement>(null);
  const scrollStartRef = useRef(0);

  const width = Math.min(92, Math.max(48, cols - 6));
  const editorContentWidth = composerContentWidth(width, 2, 2);

  const selectedTarget = selectedTargetId
    ? (candidates.find((c) => c.thread.id === selectedTargetId) ?? null)
    : null;

  const filtered = useMemo(
    () => filterCrossSessionCandidates(candidates, filter),
    [candidates, filter],
  );

  const clampedIdx = Math.min(idx, Math.max(0, filtered.length - 1));
  const highlighted = filtered[clampedIdx] ?? null;

  useEffect(() => {
    if (!mouseBus || step !== "select") return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setIdx((i) =>
          ev.direction === "up"
            ? Math.max(0, i - 1)
            : Math.min(Math.max(0, filtered.length - 1), i + 1),
        );
      }
    });
  }, [mouseBus, step, filtered.length]);

  usePaste(
    (text) => {
      setComposer((c) => insertText(c, text));
    },
    { isActive: step === "compose" },
  );

  const submitCompose = (state: ComposerState, jumpToTarget: boolean, trailing?: string) => {
    const trimmed = state.text.trim();
    if (!trimmed || !selectedTarget) {
      if (trailing) setComposer(insertText(state, trailing));
      return;
    }
    onSend({
      target: selectedTarget.thread,
      mode,
      message: trimmed,
      jumpToTarget,
    });
  };

  useInput((rawInput, key) => {
    if (key.tab) {
      setMode((m) => (m === "direct" ? "agent" : "direct"));
      return;
    }

    if (step === "select") {
      if (key.escape) {
        if (filter) {
          setFilter("");
          setIdx(0);
        } else {
          onClose();
        }
        return;
      }
      if (key.downArrow) {
        setIdx(Math.min(Math.max(0, filtered.length - 1), clampedIdx + 1));
        return;
      }
      if (key.upArrow) {
        setIdx(Math.max(0, clampedIdx - 1));
        return;
      }
      if (key.return) {
        if (highlighted) {
          setSelectedTargetId(highlighted.thread.id);
          setStep("compose");
        }
        return;
      }
      if (key.backspace || key.delete) {
        setFilter((f) => f.slice(0, -1));
        setIdx(0);
        return;
      }
      if (!key.ctrl && !key.meta && rawInput) {
        setFilter((f) => f + rawInput);
        setIdx(0);
      }
      return;
    }

    // compose step
    const paste = extractBracketedPaste(rawInput);
    if (paste.pasted) {
      setComposer((c) => insertText(c, paste.content));
      return;
    }
    if (key.escape) {
      const backIdx = selectedTargetId
        ? filtered.findIndex((c) => c.thread.id === selectedTargetId)
        : -1;
      if (backIdx >= 0) setIdx(backIdx);
      setStep("select");
      return;
    }
    if (key.ctrl && rawInput === "o") {
      setJumpAfterSend((v) => !v);
      return;
    }
    if ((key.ctrl && rawInput === "j") || (key.shift && key.return) || rawInput === "\n") {
      setComposer((c) => insertText(c, "\n"));
      return;
    }
    if (key.meta && key.return) {
      submitCompose(composer, true);
      return;
    }
    if (key.return) {
      if (composer.cursor > 0 && composer.text[composer.cursor - 1] === "\\") {
        setComposer((c) => insertText(deleteBackward(c), "\n"));
        return;
      }
      submitCompose(composer, jumpAfterSend);
      return;
    }
    if (!key.ctrl && !key.meta) {
      const split = splitCoalescedReturn(rawInput);
      if (split) {
        const merged = split.before ? insertText(composer, split.before) : composer;
        if (merged.cursor > 0 && merged.text[merged.cursor - 1] === "\\") {
          setComposer(insertText(deleteBackward(merged), `\n${split.after}`));
          return;
        }
        submitCompose(merged, jumpAfterSend, split.after);
        return;
      }
    }

    if (key.leftArrow) {
      setComposer((c) => moveLeft(c));
    } else if (key.rightArrow) {
      setComposer((c) => moveRight(c));
    } else if (key.upArrow) {
      setComposer((c) => moveUpVisualOrHistory(c, editorContentWidth));
    } else if (key.downArrow) {
      setComposer((c) => moveDownVisualOrHistory(c, editorContentWidth));
    } else if (key.ctrl && rawInput === "a") {
      setComposer((c) => moveLineStart(c));
    } else if (key.ctrl && rawInput === "e") {
      setComposer((c) => moveLineEnd(c));
    } else if (key.ctrl && rawInput === "k") {
      setComposer((c) => killToLineEnd(c));
    } else if (key.ctrl && rawInput === "u") {
      setComposer((c) => killToLineStart(c));
    } else if (key.ctrl && rawInput === "w") {
      setComposer((c) => deleteWordBackward(c));
    } else if (key.backspace) {
      setComposer((c) => deleteBackward(c));
    } else if (key.delete) {
      setComposer((c) => deleteForward(c));
    } else if (!key.ctrl && !key.meta && rawInput) {
      setComposer((c) => insertText(c, rawInput));
    }
  });

  const modeLabel = mode === "direct" ? "Direct RPC" : "Via Agent (MCP)";
  const modeColor = mode === "direct" ? theme.claude : theme.planMode;

  if (step === "select") {
    const maxVisible = Math.max(5, rows - 13);
    const start = Math.max(0, clampedIdx - Math.floor(maxVisible / 2));
    const visible = filtered.slice(start, start + maxVisible);

    return (
      <Box flexDirection="column" width={width} paddingX={1}>
        <Text wrap="truncate">
          <Text color={theme.claude} bold>{`${CLAUDE_GLYPHS.bullet} Cross-Session Send`}</Text>
          <Text color={theme.secondaryText}>{"  ·  "}</Text>
          <Text color={modeColor} bold>{modeLabel}</Text>
        </Text>
        <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
        <Box ref={filterRef}>
          <Text color={theme.secondaryText}>{"Filter: "}</Text>
          <Text color={theme.text}>{filter}</Text>
        </Box>
        <TerminalCursorAnchor
          containerRef={filterRef}
          relX={"Filter: ".length + stringWidth(filter)}
          relY={0}
          maxCols={cols}
          maxRows={rows}
        />
        <Box flexDirection="column" marginY={1}>
          {visible.length === 0 ? (
            <Text color={theme.secondaryText}>No matching target threads.</Text>
          ) : (
            visible.map((c, i) => {
              const absIdx = start + i;
              const selected = absIdx === clampedIdx;
              const stateGlyph =
                c.thread.state === "needs-you" ? "[!]" : c.thread.state === "running" ? "●" : "○";
              const stateColor =
                c.thread.state === "needs-you"
                  ? theme.warning
                  : c.thread.state === "running"
                    ? theme.success
                    : theme.secondaryText;
              return (
                <Text
                  key={c.thread.id}
                  wrap="truncate"
                  backgroundColor={selected ? theme.userMessageBackground : undefined}
                >
                  <Text color={selected ? theme.claude : theme.secondaryText}>
                    {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                  </Text>
                  {c.alias ? <Text color={theme.permission} bold>{`${c.alias} `}</Text> : null}
                  <Text color={theme.secondaryText}>{`[${c.thread.shortId}] `}</Text>
                  {c.recentRank >= 0 ? <Text color={theme.planMode}>{"↻ "}</Text> : null}
                  {c.thread.pinned ? <Text color={theme.warning}>{"★ "}</Text> : null}
                  <Text color={stateColor}>{`${stateGlyph} `}</Text>
                  <Text color={theme.text} bold={selected}>{c.thread.title}</Text>
                  <Text color={theme.secondaryText}>
                    {` · ${c.thread.projectTitle} [${c.thread.providerBadge}]`}
                  </Text>
                </Text>
              );
            })
          )}
        </Box>
        {highlighted ? (
          <Box flexDirection="column" marginBottom={1}>
            <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
            <Text color={theme.secondaryText} wrap="truncate">
              {`ID: ${highlighted.thread.id} · ${highlighted.thread.title}`}
            </Text>
            <Text color={theme.secondaryText} wrap="truncate">
              {`Project: ${highlighted.thread.projectTitle}${highlighted.thread.branch ? ` (${highlighted.thread.branch})` : ""} · ${highlighted.thread.providerBadge} / ${highlighted.thread.model}`}
            </Text>
          </Box>
        ) : null}
        <Text color={theme.secondaryText}>↑/↓ select · Enter compose · Tab mode · Esc close</Text>
      </Box>
    );
  }

  const target = selectedTarget?.thread;
  const maxEditorLines = 5;
  const layout = layoutComposerLines(composer.text, composer.cursor, editorContentWidth);
  const viewport = computeEditorViewport(
    layout.rows.length,
    layout.cursorRow,
    maxEditorLines,
    scrollStartRef.current,
  );
  scrollStartRef.current = viewport.startRow;
  const visibleLines = layout.rows.slice(viewport.startRow, viewport.startRow + viewport.visibleRows);

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text wrap="truncate">
        <Text color={theme.claude} bold>{`${CLAUDE_GLYPHS.bullet} Cross-Session Send`}</Text>
        <Text color={theme.secondaryText}>{"  ·  "}</Text>
        <Text color={modeColor} bold>{modeLabel}</Text>
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      {target ? (
        <Box flexDirection="column" marginY={1}>
          <Text wrap="truncate">
            <Text color={theme.secondaryText}>{"Target : "}</Text>
            {selectedTarget?.alias ? (
              <Text color={theme.permission} bold>{`${selectedTarget.alias} · `}</Text>
            ) : null}
            <Text color={theme.text} bold>{target.title}</Text>
          </Text>
          <Text color={theme.secondaryText} wrap="truncate">
            {`Thread : ${target.id} (${target.shortId}) · ${target.projectTitle} · [${target.providerBadge}]`}
          </Text>
          <Text wrap="truncate">
            <Text color={theme.secondaryText}>{"After  : "}</Text>
            <Text color={jumpAfterSend ? theme.claude : theme.success}>
              {jumpAfterSend ? "Jump to target session" : "Stay in current session"}
            </Text>
          </Text>
        </Box>
      ) : null}
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      <Box ref={editorRef} flexDirection="column" height={viewport.visibleRows} overflow="hidden">
        {composer.text.length === 0 ? (
          <Text key="empty" wrap="truncate">
            <Text color={theme.text}>{`${CLAUDE_GLYPHS.prompt} `}</Text>
            <Text color={theme.secondaryText}>
              {mode === "direct"
                ? "Message to dispatch directly to target thread..."
                : "Ask current agent to coordinate with target thread..."}
            </Text>
          </Text>
        ) : (
          visibleLines.map((row, i) => {
            const absRow = viewport.startRow + i;
            const prefix = absRow === 0 ? `${CLAUDE_GLYPHS.prompt} ` : "  ";
            return (
              <Text key={`r-${absRow}`} wrap="truncate">
                <Text color={theme.text}>{prefix + row.text}</Text>
              </Text>
            );
          })
        )}
      </Box>
      <TerminalCursorAnchor
        containerRef={editorRef}
        relX={2 + layout.cursorCol}
        relY={layout.cursorRow - viewport.startRow}
        maxCols={cols}
        maxRows={rows}
      />
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      <Text color={theme.secondaryText} wrap="truncate">
        Enter send · Alt+Enter send+jump · Shift+Enter/Ctrl+j newline · Tab mode · Ctrl+o stay/jump · Esc back
      </Text>
    </Box>
  );
}
