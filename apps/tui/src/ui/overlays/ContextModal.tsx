import { Box, Text, useInput } from "ink";
import {
  summarizeContextBlocks,
  type SessionViewModel,
} from "../../state/sessionProjection.ts";
import {
  contextColor,
  formatTokenCount,
  renderContextBar,
} from "../session/StatusBar.tsx";
import { topRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";

export function ContextModal({
  theme,
  cols,
  vm,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly vm: SessionViewModel | null;
  readonly onClose: () => void;
}) {
  useInput((input, key) => {
    if (key.escape || key.return || input === "q") {
      onClose();
    }
  });

  const stats = summarizeContextBlocks(vm?.blocks ?? []);
  const rows: readonly (readonly [string, number, number])[] = [
    ["User messages", stats.user.count, stats.user.chars],
    ["Assistant replies", stats.assistant.count, stats.assistant.chars],
    ["Tools & subagents", stats.tool.count, stats.tool.chars],
    ["Thinking blocks", stats.thinking.count, stats.thinking.chars],
    ["Compactions", stats.compaction.count, stats.compaction.chars],
  ];

  return (
    <Box flexDirection="column" width={cols}>
      <Text color={theme.secondaryBorder}>{topRule(cols)}</Text>
      <Box flexDirection="column" paddingX={2}>
        <Text color={theme.text} bold>
          Context Usage
        </Text>
        <Text color={theme.secondaryText} wrap="truncate">
          {vm
            ? `${vm.model} · ${vm.providerBadge}${vm.effort ? ` · ${vm.effort}` : ""}`
            : "Loading thread context…"}
        </Text>

        <Box marginTop={1}>
          {vm && vm.contextPercent !== null ? (
            <Text color={contextColor(vm.contextPercent, theme)} wrap="truncate">
              {`${renderContextBar(vm.contextPercent, 24)} ${vm.contextPercent}%`}
              {vm.usedTokens !== null && vm.maxTokens !== null
                ? ` (${formatTokenCount(vm.usedTokens)}/${formatTokenCount(vm.maxTokens)} tokens)`
                : ""}
            </Text>
          ) : vm && vm.usedTokens !== null ? (
            <Text color={theme.secondaryText}>
              {`${formatTokenCount(vm.usedTokens)} tokens used (window limit not reported)`}
            </Text>
          ) : (
            <Text color={theme.secondaryText}>
              Context usage not reported by this provider yet.
            </Text>
          )}
        </Box>

        <Box flexDirection="column" marginTop={1}>
          {rows.map(([label, count, chars]) => (
            <Text key={label} wrap="truncate">
              <Text color={theme.text}>{label.padEnd(20)}</Text>
              <Text color={theme.secondaryText}>
                {`${String(count).padStart(4)} items · ${formatTokenCount(chars)} chars`}
              </Text>
            </Text>
          ))}
        </Box>

        <Box marginTop={1}>
          <Text color={theme.secondaryText}>
            /compact to free context · esc or enter to close
          </Text>
        </Box>
      </Box>
    </Box>
  );
}
