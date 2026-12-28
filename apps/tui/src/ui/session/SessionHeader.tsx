import { memo } from "react";
import { Box, Text } from "ink";
import {
  CLAUDE_GLYPHS,
  getShimmerFrame,
  horizontalRule,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";

export const SessionHeader = memo(function SessionHeader({
  theme,
  cols,
  projectTitle,
  branch,
  title,
  syncStatus,
  focusPane,
  scrollLabel,
  tick,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly projectTitle: string;
  readonly branch: string | null;
  readonly title: string;
  readonly syncStatus: string;
  readonly focusPane: "composer" | "transcript";
  readonly scrollLabel: string | null;
  readonly tick: number;
}) {
  const innerCols = Math.max(30, cols - 2);
  const synced = syncStatus === "live";
  const statusColor = synced ? theme.success : theme.claude;
  const isScrollFocus = focusPane === "transcript";
  const ruleColor = isScrollFocus ? theme.permission : theme.secondaryBorder;
  const badgeText = scrollLabel ? ` ${scrollLabel} ` : "";
  const leftRuleLen = Math.max(1, innerCols - badgeText.length - (badgeText ? 2 : 0));

  return (
    <Box flexDirection="column" width={cols}>
      <Box justifyContent="space-between" paddingX={1}>
        <Text wrap="truncate">
          <Text color={theme.claude} bold>
            {projectTitle}
          </Text>
          {branch ? <Text color={theme.secondaryText}>{` (${branch})`}</Text> : null}
          <Text color={theme.secondaryText}>{" · "}</Text>
          <Text color={theme.text}>{title}</Text>
        </Text>
        <Text>
          <Text color={statusColor}>
            {synced ? `${CLAUDE_GLYPHS.bullet} Synced` : `${getShimmerFrame(tick)} ${syncStatus}`}
          </Text>
          <Text color={theme.secondaryText}>{"  /hub"}</Text>
        </Text>
      </Box>
      <Box paddingX={1}>
        {badgeText ? (
          <Text wrap="truncate">
            <Text color={ruleColor}>{horizontalRule(leftRuleLen)}</Text>
            <Text color={theme.permission} bold={isScrollFocus}>
              {badgeText}
            </Text>
            <Text color={ruleColor}>{"──"}</Text>
          </Text>
        ) : (
          <Text color={ruleColor}>{horizontalRule(innerCols)}</Text>
        )}
      </Box>
    </Box>
  );
});
