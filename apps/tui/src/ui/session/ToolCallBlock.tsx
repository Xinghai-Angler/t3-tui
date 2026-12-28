import { memo } from "react";
import { Box, Text } from "ink";
import {
  CLAUDE_GLYPHS,
  getShimmerColor,
  getShimmerFrame,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";
import type { ToolBlockStatus } from "../../state/sessionProjection.ts";

export const ToolCallBlock = memo(function ToolCallBlock({
  theme,
  toolName,
  summary,
  outputSummary,
  detail,
  status,
  expanded,
  tick,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly toolName: string;
  readonly summary: string;
  readonly outputSummary: string | null;
  readonly detail: string | null;
  readonly status: ToolBlockStatus;
  readonly expanded: boolean;
  readonly tick: number;
}) {
  const dot = status === "running" ? getShimmerFrame(tick) : CLAUDE_GLYPHS.bullet;
  const dotColor =
    status === "running"
      ? getShimmerColor(theme, tick)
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
          {detailLines.map((line, idx) => (
            <Text key={idx} color={status === "error" ? theme.error : theme.secondaryText} wrap="wrap">
              {idx === 0 ? `${CLAUDE_GLYPHS.elbow}${line}` : `   ${line}`}
            </Text>
          ))}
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
