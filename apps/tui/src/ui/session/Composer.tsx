import { Box, Text } from "ink";
import {
  CLAUDE_GLYPHS,
  horizontalRule,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";
import { lineAndColumn, type ComposerState } from "../../state/composerBuffer.ts";
import type { QueuedMessageRow } from "../../state/sessionProjection.ts";

export interface AutocompleteItem {
  readonly label: string;
  readonly detail: string;
}

export function Composer({
  theme,
  cols,
  state,
  focused,
  isRunning,
  queuedRuns,
  suggestions,
  suggestionIdx,
  placeholder,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly state: ComposerState;
  readonly focused: boolean;
  readonly isRunning: boolean;
  readonly queuedRuns: readonly QueuedMessageRow[];
  readonly suggestions: readonly AutocompleteItem[];
  readonly suggestionIdx: number;
  readonly placeholder: string;
}) {
  const innerCols = Math.max(30, cols - 2);
  const isBashMode = state.text.startsWith("!");
  const ruleColor = isBashMode ? theme.bashBorder : theme.secondaryBorder;
  const promptColor = isBashMode
    ? theme.bashBorder
    : focused
      ? theme.text
      : theme.secondaryText;
  const displayPlaceholder = focused ? placeholder : "Press i, Enter, or Tab to return to input";

  const { lineIndex, colChars, lines } = lineAndColumn(state.text, state.cursor);
  const maxVisibleLines = 6;
  const startLine = Math.max(0, lineIndex - maxVisibleLines + 1);
  const visibleLines = lines.slice(startLine, startLine + maxVisibleLines);
  const editorRows = Math.min(maxVisibleLines, Math.max(1, visibleLines.length));

  return (
    <Box flexDirection="column" flexShrink={0} width={cols} paddingX={1}>
      {queuedRuns.length > 0 ? (
        <Text color={theme.secondaryText} wrap="truncate">
          {queuedRuns.length === 1
            ? `${CLAUDE_GLYPHS.collapsed} Queued: "${queuedRuns[0]?.text ?? ""}"  (↑ edit · Ctrl+x cancel)`
            : `${CLAUDE_GLYPHS.collapsed} Queued (${queuedRuns.length}): "${queuedRuns[queuedRuns.length - 1]?.text ?? ""}"  (↑ edit · Ctrl+x cancel)`}
        </Text>
      ) : null}

      <Text color={ruleColor}>{horizontalRule(innerCols)}</Text>

      <Box flexDirection="column" height={editorRows} overflow="hidden">
        {visibleLines.map((line, i) => {
          const absLine = startLine + i;
          const prefix = absLine === 0 ? `${CLAUDE_GLYPHS.prompt} ` : "  ";
          if (state.text.length === 0 && absLine === 0) {
            return (
              <Text key="empty" wrap="truncate">
                <Text color={promptColor}>{prefix}</Text>
                {focused ? <Text inverse>{" "}</Text> : null}
                <Text color={theme.secondaryText}>{displayPlaceholder}</Text>
              </Text>
            );
          }
          if (absLine === lineIndex) {
            const before = line.slice(0, colChars);
            const at = line.slice(colChars, colChars + 1) || " ";
            const after = line.slice(colChars + 1);
            return (
              <Text key={`l-${absLine}`} wrap="wrap">
                <Text color={promptColor}>{prefix}</Text>
                <Text color={focused ? theme.text : theme.secondaryText}>{before}</Text>
                {focused ? (
                  <Text inverse>{at}</Text>
                ) : (
                  <Text color={theme.secondaryText}>{at}</Text>
                )}
                <Text color={focused ? theme.text : theme.secondaryText}>{after}</Text>
              </Text>
            );
          }
          return (
            <Text key={`l-${absLine}`} wrap="wrap">
              <Text color={focused ? theme.text : theme.secondaryText}>{prefix + line}</Text>
            </Text>
          );
        })}
      </Box>

      <Text color={ruleColor}>{horizontalRule(innerCols)}</Text>

      {suggestions.length > 0 ? (
        <Box flexDirection="column" marginBottom={0}>
          {suggestions.slice(0, 7).map((item, i) => {
            const selected = i === suggestionIdx;
            return (
              <Text key={`${item.label}-${i}`} wrap="truncate">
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
      ) : isRunning ? (
        <Text color={theme.secondaryText}>
          {"Enter queue · Alt+Enter steer mid-turn · Esc interrupt"}
        </Text>
      ) : null}
    </Box>
  );
}
