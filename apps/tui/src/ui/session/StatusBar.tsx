import { Box, Text } from "ink";
import type { ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import type { RuntimeMode } from "../../t3-bridge/index.ts";

function modePresentation(mode: RuntimeMode, interactionMode: string, theme: ClaudeThemeTokens) {
  if (interactionMode === "plan") {
    return { label: "⏸ plan mode on (shift+tab to cycle)", color: theme.planMode };
  }
  switch (mode) {
    case "full-access":
      return { label: "⏵⏵ bypass permissions on (shift+tab to cycle)", color: theme.autoAccept };
    case "auto-accept-edits":
      return { label: "⏵⏵ accept edits on (shift+tab to cycle)", color: theme.autoAccept };
    case "auto":
      return { label: "⏵ auto mode on (shift+tab to cycle)", color: theme.planMode };
    case "approval-required":
    default:
      return { label: "supervised (shift+tab to cycle)", color: theme.secondaryText };
  }
}

function contextColor(percent: number, theme: ClaudeThemeTokens): string {
  if (percent <= 70) return theme.success;
  if (percent <= 85) return theme.warning;
  if (percent <= 95) return theme.claude;
  return theme.error;
}

export function StatusBar({
  theme,
  cols,
  providerBadge,
  model,
  runtimeMode,
  interactionMode,
  contextPercent,
  focusPane,
  statusMessage,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly providerBadge: string;
  readonly model: string;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: string;
  readonly contextPercent: number | null;
  readonly focusPane: "composer" | "transcript";
  readonly statusMessage: string | null;
}) {
  if (focusPane === "transcript") {
    return (
      <Box width={cols} justifyContent="space-between" paddingX={1}>
        <Text color={theme.permission} wrap="truncate">
          <Text bold>SCROLL</Text>
          {" · ↑↓/jk scroll · PgUp/Dn page · g/G top/bottom · y copy · i/Tab input"}
        </Text>
        {statusMessage ? (
          <Text color={theme.text} wrap="truncate">{` ${statusMessage}`}</Text>
        ) : null}
      </Box>
    );
  }

  const mode = modePresentation(runtimeMode, interactionMode, theme);
  return (
    <Box width={cols} height={1} overflow="hidden" justifyContent="space-between" paddingX={1}>
      <Box flexShrink={1} overflow="hidden">
        {statusMessage ? (
          <Text color={theme.permission} wrap="truncate">
            {statusMessage}
          </Text>
        ) : (
          <Text color={mode.color} wrap="truncate">
            {mode.label}
          </Text>
        )}
      </Box>
      <Box flexShrink={0} marginLeft={2}>
        <Text wrap="truncate">
          <Text color={theme.secondaryText}>{`${providerBadge}`}</Text>
          {model ? <Text color={theme.secondaryText}>{` / ${model}`}</Text> : null}
          {contextPercent !== null ? (
            <Text color={contextColor(contextPercent, theme)}>{` · ctx ${contextPercent}%`}</Text>
          ) : null}
          <Text color={theme.secondaryText}>{" · Tab scroll · ? help"}</Text>
        </Text>
      </Box>
    </Box>
  );
}
