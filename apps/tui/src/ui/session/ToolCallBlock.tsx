import { memo } from "react";
import { Box, Text } from "ink";
import {
  CLAUDE_GLYPHS,
  getShimmerFrame,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";
import type { ToolBlockStatus } from "../../state/sessionProjection.ts";
import { computeInlineDiffWords, type InlineDiffSplit } from "./codeHighlight.ts";

const isAddLine = (line: string) => line.startsWith("+") && !line.startsWith("+++");
const isDelLine = (line: string) => line.startsWith("-") && !line.startsWith("---");

function renderDiffContent(
  line: string,
  theme: ClaudeThemeTokens,
  wordSplit: InlineDiffSplit | null,
) {
  if (isAddLine(line)) {
    return (
      <Text color={theme.text} backgroundColor={theme.diffAdded}>
        {wordSplit ? (
          <>
            {`+${wordSplit.prefix}`}
            {wordSplit.changed ? (
              <Text backgroundColor={theme.diffAddedWord}>{wordSplit.changed}</Text>
            ) : null}
            {wordSplit.suffix}
          </>
        ) : (
          line
        )}
      </Text>
    );
  }
  if (isDelLine(line)) {
    return (
      <Text color={theme.text} backgroundColor={theme.diffRemoved}>
        {wordSplit ? (
          <>
            {`-${wordSplit.prefix}`}
            {wordSplit.changed ? (
              <Text backgroundColor={theme.diffRemovedWord}>{wordSplit.changed}</Text>
            ) : null}
            {wordSplit.suffix}
          </>
        ) : (
          line
        )}
      </Text>
    );
  }
  if (line.startsWith("@@")) {
    return <Text color={theme.inlineCode}>{line}</Text>;
  }
  if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff --git")) {
    return (
      <Text color={theme.secondaryText} bold>
        {line}
      </Text>
    );
  }
  return <Text color={theme.secondaryText}>{line}</Text>;
}

export const ToolCallBlock = memo(function ToolCallBlock({
  theme,
  toolName,
  summary,
  outputSummary,
  detail,
  status,
  expanded,
  isDiff = false,
  tick,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly toolName: string;
  readonly summary: string;
  readonly outputSummary: string | null;
  readonly detail: string | null;
  readonly status: ToolBlockStatus;
  readonly expanded: boolean;
  readonly isDiff?: boolean;
  readonly tick: number;
}) {
  const dot = status === "running" ? getShimmerFrame(tick) : CLAUDE_GLYPHS.bullet;
  const dotColor =
    status === "running"
      ? theme.claude
      : status === "error"
        ? theme.error
        : theme.success;

  const detailLines = expanded && detail ? detail.split(/\r?\n/).slice(0, 60) : [];

  return (
    <Box flexDirection="column" marginTop={0}>
      <Text wrap="truncate">
        <Text color={dotColor}>{`${dot} `}</Text>
        <Text color={theme.text} bold>
          {toolName}
        </Text>
        <Text color={theme.secondaryText}>{`(${summary})`}</Text>
      </Text>
      {expanded && detailLines.length > 0 ? (
        <Box flexDirection="column" marginLeft={2}>
          {detailLines.map((line, idx) => {
            const prefix = idx === 0 ? CLAUDE_GLYPHS.elbow : "   ";
            if (!isDiff) {
              return (
                <Text key={idx} color={status === "error" ? theme.error : theme.secondaryText} wrap="wrap">
                  {`${prefix}${line}`}
                </Text>
              );
            }
            const prev = idx > 0 ? detailLines[idx - 1]! : "";
            const next = idx + 1 < detailLines.length ? detailLines[idx + 1]! : "";
            const afterNext = idx + 2 < detailLines.length ? detailLines[idx + 2]! : "";
            const beforePrev = idx > 1 ? detailLines[idx - 2]! : "";
            let wordSplit: InlineDiffSplit | null = null;
            if (isDelLine(line) && isAddLine(next) && !isDelLine(prev) && !isAddLine(afterNext)) {
              wordSplit = computeInlineDiffWords(line.slice(1), next.slice(1))?.removed ?? null;
            } else if (isAddLine(line) && isDelLine(prev) && !isDelLine(beforePrev) && !isAddLine(next)) {
              wordSplit = computeInlineDiffWords(prev.slice(1), line.slice(1))?.added ?? null;
            }
            return (
              <Text key={idx} wrap="wrap">
                <Text color={theme.secondaryText}>{prefix}</Text>
                {renderDiffContent(line, theme, wordSplit)}
              </Text>
            );
          })}
        </Box>
      ) : outputSummary || status === "running" ? (
        <Text color={status === "error" ? theme.error : theme.secondaryText} wrap="truncate">
          {`  ${CLAUDE_GLYPHS.elbow}${outputSummary ?? "running…"}`}
          {!expanded && detail ? " (Ctrl+o to expand)" : ""}
        </Text>
      ) : null}
    </Box>
  );
});
