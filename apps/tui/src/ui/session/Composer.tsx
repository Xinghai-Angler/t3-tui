import { useRef } from "react";
import { Box, Text, type DOMElement } from "ink";
import {
  CLAUDE_GLYPHS,
  horizontalRule,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";
import {
  composerContentWidth,
  computeEditorViewport,
  layoutComposerLines,
  type ComposerState,
} from "../../state/composerBuffer.ts";
import type { QueuedMessageRow } from "../../state/sessionProjection.ts";
import { TerminalCursorAnchor } from "../hooks/TerminalCursorAnchor.tsx";

export interface AutocompleteItem {
  readonly label: string;
  readonly detail: string;
}

function renderRule(width: number, badge: string | null, ruleColor: string, badgeColor: string | undefined) {
  if (!badge || width <= badge.length + 4) {
    return <Text color={ruleColor}>{horizontalRule(width)}</Text>;
  }
  const leftLen = Math.max(1, width - badge.length - 2);
  return (
    <Text wrap="truncate">
      <Text color={ruleColor}>{horizontalRule(leftLen)}</Text>
      <Text color={badgeColor}>{badge}</Text>
      <Text color={ruleColor}>{"──"}</Text>
    </Text>
  );
}

export function Composer({
  theme,
  cols,
  rows,
  maxEditorRows,
  maxSuggestions = 7,
  state,
  focused,
  isRunning,
  queuedRuns,
  suggestions,
  suggestionIdx,
  topBadge,
  placeholder,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly maxEditorRows: number;
  readonly maxSuggestions?: number;
  readonly state: ComposerState;
  readonly focused: boolean;
  readonly isRunning: boolean;
  readonly queuedRuns: readonly QueuedMessageRow[];
  readonly suggestions: readonly AutocompleteItem[];
  readonly suggestionIdx: number;
  readonly topBadge?: string | null;
  readonly placeholder: string;
}) {
  const editorRef = useRef<DOMElement>(null);
  const scrollStartRef = useRef(0);

  const innerCols = Math.max(30, cols - 2);
  const isBashMode = state.text.startsWith("!");
  const ruleColor = isBashMode ? theme.bashBorder : theme.secondaryBorder;
  const promptColor = isBashMode
    ? theme.bashBorder
    : focused
      ? theme.text
      : theme.secondaryText;
  const displayPlaceholder = focused ? placeholder : "Press i, Enter, or Tab to return to input";

  const contentWidth = composerContentWidth(cols);
  const layout = layoutComposerLines(state.text, state.cursor, contentWidth);
  const viewport = computeEditorViewport(
    layout.rows.length,
    layout.cursorRow,
    maxEditorRows,
    scrollStartRef.current,
  );
  scrollStartRef.current = viewport.startRow;
  const visibleRows = layout.rows.slice(viewport.startRow, viewport.startRow + viewport.visibleRows);
  const sugStart =
    maxSuggestions > 0 && suggestions.length > maxSuggestions
      ? Math.max(
          0,
          Math.min(suggestions.length - maxSuggestions, suggestionIdx - maxSuggestions + 1),
        )
      : 0;
  const shownSuggestions =
    maxSuggestions > 0 ? suggestions.slice(sugStart, sugStart + maxSuggestions) : [];

  const resolvedTopBadge =
    viewport.hiddenAbove > 0 ? ` ↑ ${viewport.hiddenAbove} ` : topBadge ? ` ${topBadge} ` : null;
  const resolvedTopBadgeColor = viewport.hiddenAbove > 0 ? theme.secondaryText : theme.text;

  return (
    <Box flexDirection="column" flexShrink={0} width={cols} paddingX={1}>
      {queuedRuns.length > 0 ? (
        <Text color={theme.secondaryText} wrap="truncate">
          {queuedRuns.length === 1
            ? `${CLAUDE_GLYPHS.collapsed} Queued: "${queuedRuns[0]?.text ?? ""}"  (↑ edit · Ctrl+x cancel)`
            : `${CLAUDE_GLYPHS.collapsed} Queued (${queuedRuns.length}): "${queuedRuns[queuedRuns.length - 1]?.text ?? ""}"  (↑ edit · Ctrl+x cancel)`}
        </Text>
      ) : null}

      {renderRule(
        innerCols,
        resolvedTopBadge,
        ruleColor,
        resolvedTopBadgeColor,
      )}

      <Box ref={editorRef} flexDirection="column" height={viewport.visibleRows} overflow="hidden">
        {state.text.length === 0 ? (
          <Text key="empty" wrap="truncate">
            <Text color={promptColor}>{`${CLAUDE_GLYPHS.prompt} `}</Text>
            <Text color={theme.secondaryText}>{displayPlaceholder}</Text>
          </Text>
        ) : (
          visibleRows.map((row, i) => {
            const absRow = viewport.startRow + i;
            const prefix = absRow === 0 ? `${CLAUDE_GLYPHS.prompt} ` : "  ";
            return (
              <Text key={`r-${absRow}`} wrap="truncate">
                <Text color={promptColor}>{prefix}</Text>
                <Text color={focused ? theme.text : theme.secondaryText}>{row.text}</Text>
              </Text>
            );
          })
        )}
      </Box>

      {focused ? (
        <TerminalCursorAnchor
          containerRef={editorRef}
          relX={2 + layout.cursorCol}
          relY={layout.cursorRow - viewport.startRow}
          maxCols={cols}
          maxRows={rows}
        />
      ) : null}

      {renderRule(
        innerCols,
        viewport.hiddenBelow > 0 ? ` ↓ ${viewport.hiddenBelow} ` : null,
        ruleColor,
        theme.secondaryText,
      )}

      {shownSuggestions.length > 0 ? (
        <Box flexDirection="column" marginBottom={0}>
          {shownSuggestions.map((item, i) => {
            const selected = sugStart + i === suggestionIdx;
            return (
              <Text key={`${item.label}-${sugStart + i}`} wrap="truncate">
                <Text color={selected ? theme.suggestion : theme.secondaryText}>
                  {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                </Text>
                <Text color={selected ? theme.suggestion : theme.text} bold={selected}>
                  {item.label.padEnd(22)}
                </Text>
                <Text color={theme.secondaryText}>{item.detail}</Text>
              </Text>
            );
          })}
        </Box>
      ) : isRunning && maxSuggestions > 0 ? (
        <Text color={theme.secondaryText}>
          {"Enter queue · Alt+Enter steer mid-turn · Esc interrupt"}
        </Text>
      ) : null}
    </Box>
  );
}
