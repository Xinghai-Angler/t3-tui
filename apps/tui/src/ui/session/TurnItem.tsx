import { memo } from "react";
import { Box, Text } from "ink";
import {
  CLAUDE_GLYPHS,
  getShimmerFrame,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";
import type { SessionDisplayBlock } from "../../state/sessionProjection.ts";
import { MarkdownBlock } from "./markdown.tsx";
import { ToolCallBlock } from "./ToolCallBlock.tsx";

export const TurnItem = memo(function TurnItem({
  block,
  theme,
  cols,
  expanded,
  tick,
}: {
  readonly block: SessionDisplayBlock;
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly expanded: boolean;
  readonly tick: number;
}) {
  switch (block.kind) {
    case "user": {
      const innerWidth = Math.max(20, cols - 2);
      return (
        <Box width={innerWidth} backgroundColor={theme.userMessageBackground} marginTop={1} paddingX={1}>
          <Text color={theme.secondaryText}>{`${CLAUDE_GLYPHS.prompt} `}</Text>
          <Box flexShrink={1}>
            <Text color={theme.text} wrap="wrap">
              {block.text}
            </Text>
          </Box>
        </Box>
      );
    }
    case "assistant": {
      return (
        <Box marginTop={1} flexDirection="row">
          <Text color={block.streaming ? theme.claude : theme.text}>
            {`${block.streaming ? getShimmerFrame(tick) : CLAUDE_GLYPHS.bullet} `}
          </Text>
          <Box flexDirection="column" flexShrink={1}>
            <MarkdownBlock text={block.text} theme={theme} maxWidth={Math.max(30, cols - 4)} />
          </Box>
        </Box>
      );
    }
    case "thinking": {
      if (!expanded) {
        const label = block.streaming
          ? `  ${getShimmerFrame(tick)} Thinking… (ctrl+o to expand)`
          : block.durationSec !== null
            ? `  ∴ Thought for ${block.durationSec}s (ctrl+o to expand)`
            : "  ∴ Thinking (ctrl+o to expand)";
        return (
          <Box marginTop={0}>
            <Text color={theme.secondaryText} italic wrap="truncate">
              {label}
            </Text>
          </Box>
        );
      }
      return (
        <Box flexDirection="column" marginLeft={2}>
          <Text color={theme.secondaryText} italic>
            {block.durationSec !== null ? `∴ Thought for ${block.durationSec}s:` : "∴ Thinking:"}
          </Text>
          <Text color={theme.secondaryText} italic wrap="wrap">
            {block.text}
          </Text>
        </Box>
      );
    }
    case "tool": {
      return (
        <ToolCallBlock
          theme={theme}
          toolName={block.toolName}
          summary={block.summary}
          outputSummary={block.outputSummary}
          detail={block.detail}
          status={block.status}
          expanded={expanded}
          isDiff={block.isDiff}
          tick={tick}
        />
      );
    }
    case "subagent": {
      const dot = block.status === "running" ? getShimmerFrame(tick) : CLAUDE_GLYPHS.bullet;
      const dotColor =
        block.status === "running"
          ? theme.claude
          : block.status === "error"
            ? theme.error
            : theme.success;
      return (
        <Box flexDirection="column">
          <Text wrap="truncate">
            <Text color={dotColor}>{`${dot} `}</Text>
            <Text color={theme.text} bold>
              {`Subagent[${block.providerBadge}]`}
            </Text>
            <Text color={theme.secondaryText}>{`(${block.prompt})`}</Text>
          </Text>
          {block.progress || block.result ? (
            <Text color={theme.secondaryText} wrap="truncate">
              {`  ${CLAUDE_GLYPHS.elbow}${expanded ? (block.result ?? block.progress ?? "") : (block.progress ?? block.result ?? "").slice(0, 100)}`}
            </Text>
          ) : null}
        </Box>
      );
    }
    case "compaction": {
      return (
        <Box marginTop={1}>
          <Text color={theme.secondaryText} wrap="wrap">
            {`${CLAUDE_GLYPHS.rule.repeat(3)} ${block.summary}`}
          </Text>
        </Box>
      );
    }
    case "notice": {
      const color =
        block.level === "error"
          ? theme.error
          : block.level === "warning"
            ? theme.warning
            : theme.secondaryText;
      return (
        <Box marginTop={0}>
          <Text color={color} wrap="wrap">
            {`${CLAUDE_GLYPHS.bullet} ${block.message}`}
          </Text>
        </Box>
      );
    }
  }
});
