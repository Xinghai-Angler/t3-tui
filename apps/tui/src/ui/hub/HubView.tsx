import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, type DOMElement } from "ink";
import stringWidth from "string-width";
import {
  CLAUDE_GLYPHS,
  getShimmerFrame,
  horizontalRule,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";
import { TerminalCursorAnchor } from "../hooks/TerminalCursorAnchor.tsx";
import {
  formatRelativeTime,
  getHubDisplayLineKey,
  groupHubRows,
  type HubDisplayLine,
  type HubThreadRow,
} from "../../state/hubProjection.ts";
import type { HubGroupKey, HubRouteState } from "../../state/router.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";

export interface HubViewProps {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly mouseBus?: MouseEventBus;
  readonly connectionStatus: string;
  readonly serverVersion: string;
  readonly connectOn: boolean;
  readonly error: string | null;
  readonly statusMessage: string | null;
  readonly threads: readonly HubThreadRow[];
  readonly hubState: HubRouteState;
  readonly activeInput: boolean;
  readonly onUpdateHub: (patch: Partial<Omit<HubRouteState, "view">>) => void;
  readonly onToggleGroup: (group: HubGroupKey) => void;
  readonly onEnterThread: (threadId: string) => void;
  readonly onOpenNewThread: () => void;
  readonly onOpenHelp: () => void;
  readonly onStopThread: (thread: HubThreadRow) => void;
  readonly onTogglePin: (thread: HubThreadRow) => void;
  readonly onOpenSnooze: (thread: HubThreadRow) => void;
  readonly onUnsnoozeThread: (thread: HubThreadRow) => void;
  readonly onToggleSettle: (thread: HubThreadRow) => void;
  readonly onToggleArchive: (thread: HubThreadRow) => void;
  readonly onRequestDelete: (thread: HubThreadRow) => void;
  readonly onRefresh: () => void;
  readonly onQuit: () => void;
}

export function HubView(props: HubViewProps) {
  const {
    theme,
    cols,
    rows,
    connectionStatus,
    serverVersion,
    connectOn,
    error,
    statusMessage,
    threads,
    hubState,
    activeInput,
  } = props;

  const [searching, setSearching] = useState(false);
  const [tick, setTick] = useState(0);
  const lastIdxRef = useRef(0);
  const searchRef = useRef<DOMElement>(null);

  const { displayLines, counts } = useMemo(
    () => groupHubRows(threads, hubState.filter, hubState.collapsedGroups),
    [threads, hubState.filter, hubState.collapsedGroups],
  );
  const badgeWidth = useMemo(() => {
    let width = 10;
    for (const row of threads) {
      const w = row.providerBadge.length + 3;
      if (w > width) width = w;
    }
    return Math.min(24, width);
  }, [threads]);

  const needsSpinner = connectionStatus !== "live" || counts.running > 0;
  useEffect(() => {
    if (!needsSpinner) return;
    const timer = setInterval(() => setTick((t) => t + 1), 180);
    return () => clearInterval(timer);
  }, [needsSpinner]);

  // Derive cursor index synchronously from stable cursorKey so list updates never snap/flicker.
  const targetKey =
    hubState.cursorKey ?? (hubState.cursorThreadId ? `thread:${hubState.cursorThreadId}` : undefined);
  let selectedLineIdx = 0;
  if (displayLines.length > 0) {
    if (targetKey) {
      const idx = displayLines.findIndex((line) => getHubDisplayLineKey(line) === targetKey);
      selectedLineIdx = idx >= 0 ? idx : Math.min(lastIdxRef.current, displayLines.length - 1);
    } else {
      selectedLineIdx = Math.min(lastIdxRef.current, displayLines.length - 1);
    }
  }
  lastIdxRef.current = selectedLineIdx;

  const currentLine: HubDisplayLine | undefined = displayLines[selectedLineIdx];

  const selectIndex = (nextIdx: number) => {
    if (displayLines.length === 0) return;
    const clamped = Math.max(0, Math.min(displayLines.length - 1, nextIdx));
    lastIdxRef.current = clamped;
    const target = displayLines[clamped]!;
    props.onUpdateHub({
      cursorKey: getHubDisplayLineKey(target),
      cursorThreadId: target.kind === "thread" ? target.thread.id : undefined,
    });
  };

  useEffect(() => {
    const bus = props.mouseBus;
    if (!bus || !activeInput) return;
    return bus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        selectIndex(selectedLineIdx + (ev.direction === "up" ? -1 : 1));
      }
    });
  }, [props.mouseBus, activeInput, displayLines, selectedLineIdx]);

  useInput(
    (input, key) => {
      if (!activeInput) return;

      if (searching) {
        if (key.escape) {
          setSearching(false);
          if (hubState.filter) props.onUpdateHub({ filter: "" });
          return;
        }
        if (key.return) {
          setSearching(false);
          return;
        }
        if (key.backspace || key.delete) {
          props.onUpdateHub({ filter: hubState.filter.slice(0, -1) });
          return;
        }
        if (!key.ctrl && !key.meta && input) {
          props.onUpdateHub({ filter: hubState.filter + input });
        }
        return;
      }

      if (input === "q") {
        props.onQuit();
        return;
      }
      if (input === "/") {
        setSearching(true);
        return;
      }
      if (key.escape && hubState.filter) {
        props.onUpdateHub({ filter: "" });
        return;
      }
      if (key.downArrow || input === "j") {
        selectIndex(selectedLineIdx + 1);
        return;
      }
      if (key.upArrow || input === "k") {
        selectIndex(selectedLineIdx - 1);
        return;
      }
      if (input === "g") {
        selectIndex(0);
        return;
      }
      if (input === "G") {
        selectIndex(displayLines.length - 1);
        return;
      }
      if (key.tab) {
        if (currentLine?.kind === "group") {
          props.onToggleGroup(currentLine.group.key);
        } else if (currentLine?.kind === "thread") {
          props.onToggleGroup(currentLine.groupKey);
        }
        return;
      }
      if (key.return) {
        if (currentLine?.kind === "thread") {
          props.onEnterThread(currentLine.thread.id);
        } else if (currentLine?.kind === "group") {
          props.onToggleGroup(currentLine.group.key);
        }
        return;
      }
      if (input === "n") {
        props.onOpenNewThread();
        return;
      }
      if (input === "?") {
        props.onOpenHelp();
        return;
      }
      if (input === "r") {
        props.onRefresh();
        return;
      }
      if (currentLine?.kind === "thread") {
        if (input === "s") props.onStopThread(currentLine.thread);
        else if (input === "p") props.onTogglePin(currentLine.thread);
        else if (input === "z") {
          if (currentLine.thread.snoozed) props.onUnsnoozeThread(currentLine.thread);
          else props.onOpenSnooze(currentLine.thread);
        } else if (input === "e") props.onToggleSettle(currentLine.thread);
        else if (input === "a") props.onToggleArchive(currentLine.thread);
        else if (input === "x") props.onRequestDelete(currentLine.thread);
      }
    },
    { isActive: activeInput },
  );

  // Viewport windowing so Hub fits neatly in any terminal height.
  const reservedRows = 6 + (error ? 1 : 0) + (statusMessage ? 1 : 0);
  const maxBodyRows = Math.max(4, rows - reservedRows);
  const half = Math.floor(maxBodyRows / 2);
  let startIdx = Math.max(0, selectedLineIdx - half);
  if (startIdx + maxBodyRows > displayLines.length) {
    startIdx = Math.max(0, displayLines.length - maxBodyRows);
  }
  const visibleLines = displayLines.slice(startIdx, startIdx + maxBodyRows);

  const statusColor =
    connectionStatus === "live"
      ? theme.success
      : error
        ? theme.error
        : theme.claude;

  const innerCols = Math.max(30, cols - 2);
  const nowMs = Date.now();

  return (
    <Box flexDirection="column" width={cols} height={rows} paddingX={1}>
      <Box justifyContent="space-between">
        <Text wrap="truncate">
          <Text color={theme.claude} bold>
            {CLAUDE_GLYPHS.bullet} T3 Hub
          </Text>
          <Text color={theme.secondaryText}> · </Text>
          <Text color={statusColor}>
            {connectionStatus === "live" ? CLAUDE_GLYPHS.bullet : getShimmerFrame(tick)}{" "}
            {connectionStatus}
          </Text>
          <Text color={theme.secondaryText}>
            {` (t3@${serverVersion})${connectOn ? " · T3 Connect: on" : ""}`}
          </Text>
        </Text>
        <Text>
          {counts.needsYou > 0 ? (
            <Text color={theme.warning} bold>{`${CLAUDE_GLYPHS.needsYou} ${counts.needsYou}  `}</Text>
          ) : null}
          {counts.running > 0 ? (
            <Text color={theme.claude}>{`${CLAUDE_GLYPHS.bullet} ${counts.running}  `}</Text>
          ) : null}
          {counts.snoozed > 0 ? (
            <Text color={theme.planMode}>{`☾ ${counts.snoozed}  `}</Text>
          ) : null}
          <Text color={theme.secondaryText}>{`Σ ${counts.total}`}</Text>
        </Text>
      </Box>

      <Text color={theme.secondaryBorder}>{horizontalRule(innerCols)}</Text>

      <Box ref={searchRef}>
        <Text color={searching ? theme.text : theme.secondaryText} bold={searching}>
          {searching ? `${CLAUDE_GLYPHS.prompt} Filter: ` : "Search (/): "}
        </Text>
        <Text color={hubState.filter ? theme.text : theme.secondaryText}>
          {hubState.filter || (searching ? "" : "all threads")}
        </Text>
      </Box>
      {activeInput && searching ? (
        <TerminalCursorAnchor
          containerRef={searchRef}
          relX={stringWidth(`${CLAUDE_GLYPHS.prompt} Filter: `) + stringWidth(hubState.filter)}
          relY={0}
          maxCols={cols}
          maxRows={rows}
        />
      ) : null}

      {error ? (
        <Text color={theme.error} wrap="truncate">
          {CLAUDE_GLYPHS.bullet} {error}
        </Text>
      ) : null}

      <Box flexDirection="column" height={maxBodyRows} overflow="hidden" marginTop={1}>
        {visibleLines.length === 0 ? (
          <Text color={theme.secondaryText}>
            {connectionStatus === "live"
              ? hubState.filter
                ? `No threads match "${hubState.filter}". Press Esc to clear.`
                : "No threads yet. Press n to create one."
              : `${getShimmerFrame(tick)} Connecting to T3 server...`}
          </Text>
        ) : (
          visibleLines.map((line, i) => {
            const absIdx = startIdx + i;
            const selected = absIdx === selectedLineIdx;

            if (line.kind === "group") {
              const g = line.group;
              const chevron = g.collapsed ? CLAUDE_GLYPHS.collapsed : CLAUDE_GLYPHS.expanded;
              const headerColor =
                g.key === "needs-you"
                  ? theme.warning
                  : g.key === "running"
                    ? theme.claude
                    : g.key === "pinned"
                      ? theme.text
                      : g.key === "snoozed"
                        ? theme.planMode
                        : theme.secondaryText;
              return (
                <Text key={`g-${g.key}`} wrap="truncate">
                  <Text color={selected ? theme.claude : headerColor}>
                    {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                  </Text>
                  <Text color={headerColor} bold>
                    {`${chevron} ${g.label} (${g.items.length})`}
                  </Text>
                </Text>
              );
            }

            const t = line.thread;
            const stateGlyph =
              t.state === "needs-you"
                ? CLAUDE_GLYPHS.needsYou
                : t.snoozed
                  ? "☾"
                  : t.state === "running"
                    ? getShimmerFrame(tick)
                    : t.state === "failed"
                      ? "!"
                      : t.pinned
                        ? CLAUDE_GLYPHS.pinned
                        : CLAUDE_GLYPHS.idle;
            const stateColor =
              t.state === "needs-you"
                ? theme.warning
                : t.snoozed
                  ? theme.planMode
                  : t.state === "running"
                    ? theme.claude
                    : t.state === "failed"
                      ? theme.error
                      : t.pinned
                        ? theme.warning
                        : theme.secondaryText;
            const rightLabel =
              t.snoozed && t.snoozeLabel
                ? `☾ ${t.snoozeLabel}`
                : formatRelativeTime(t.activityAtMs || t.updatedAtMs, nowMs);
            const rightColor = t.snoozed ? theme.planMode : theme.secondaryText;
            const projLabel = t.branch ? `${t.projectTitle} (${t.branch})` : t.projectTitle;

            return (
              <Box key={`t-${t.id}`} flexDirection="column">
                <Box justifyContent="space-between">
                  <Text
                    wrap="truncate"
                    backgroundColor={selected ? theme.userMessageBackground : undefined}
                  >
                    <Text color={selected ? theme.claude : theme.secondaryText}>
                      {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                    </Text>
                    <Text color={stateColor}>{stateGlyph.padEnd(4)}</Text>
                    <Text color={theme.secondaryText}>{`[${t.providerBadge}]`.padEnd(badgeWidth)}</Text>
                    <Text color={theme.secondaryText}>
                      {projLabel.length > 26 ? `${projLabel.slice(0, 25)}…  ` : `${projLabel.padEnd(26)}  `}
                    </Text>
                    <Text color={theme.text} bold={selected}>
                      {t.title}
                    </Text>
                  </Text>
                  <Text color={rightColor}>{` ${rightLabel}`}</Text>
                </Box>
                {t.state === "needs-you" && t.pendingKind ? (
                  <Text color={theme.permission} wrap="truncate">
                    {`      ${CLAUDE_GLYPHS.elbow}waiting for ${t.pendingKind} approval`}
                  </Text>
                ) : null}
              </Box>
            );
          })
        )}
      </Box>

      {statusMessage ? (
        <Text
          color={statusMessage.startsWith("Error:") ? theme.error : theme.secondaryText}
          wrap="truncate"
        >
          {CLAUDE_GLYPHS.bullet} {statusMessage}
        </Text>
      ) : null}

      <Text color={theme.secondaryBorder}>{horizontalRule(innerCols)}</Text>
      <Text color={theme.secondaryText} wrap="truncate">
        <Text color={theme.text}>Enter</Text> open  <Text color={theme.text}>n</Text> new  <Text color={theme.text}>/</Text> search  <Text color={theme.text}>z</Text> snooze  <Text color={theme.text}>e</Text> settle  <Text color={theme.text}>s</Text> stop  <Text color={theme.text}>p</Text> pin  <Text color={theme.text}>a</Text> archive  <Text color={theme.text}>x</Text> del  <Text color={theme.text}>Tab</Text> fold  <Text color={theme.text}>?</Text> help  <Text color={theme.text}>q</Text> quit
      </Text>
    </Box>
  );
}
