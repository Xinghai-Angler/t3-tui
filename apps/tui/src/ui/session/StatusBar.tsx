import { Fragment, type ReactNode } from "react";
import { Box, Text } from "ink";
import type { HudConfig } from "../../platform/config.ts";
import { getEffortGlyph } from "../../state/modelOptions.ts";
import { RUNTIME_MODES } from "../../state/sessionProjection.ts";
import { getShimmerFrame, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import type { RuntimeMode } from "../../t3-bridge/index.ts";

function modePresentation(mode: RuntimeMode, interactionMode: string, theme: ClaudeThemeTokens) {
  if (interactionMode === "plan") {
    return { label: "⏸ plan mode on (shift+tab to cycle)", color: theme.planMode };
  }
  const entry = RUNTIME_MODES.find((m) => m.value === mode) ?? RUNTIME_MODES[0]!;
  return { label: entry.statusLabel, color: theme[entry.tone] };
}

export function contextColor(percent: number, theme: ClaudeThemeTokens): string {
  if (percent <= 70) return theme.success;
  if (percent <= 85) return theme.warning;
  if (percent <= 95) return theme.claude;
  return theme.error;
}

export function formatTokenCount(tokens: number): string {
  const n = Math.max(0, Math.round(tokens));
  if (n >= 1_000_000) {
    const m = Math.round((n / 1_000_000) * 10) / 10;
    return Number.isInteger(m) ? `${m}M` : `${m.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    return `${Math.round(n / 1_000)}k`;
  }
  return String(n);
}

export function renderContextBar(percent: number, width: number): string {
  if (width <= 0) return "";
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round((clamped / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

export function hasStatusBarHudRow(
  hud: HudConfig,
  info: {
    readonly model: string;
    readonly effort: string | null;
    readonly contextPercent: number | null;
    readonly usedTokens: number | null;
    readonly branch: string | null;
  },
): boolean {
  if (!hud.enabled) return false;
  return hud.items.some((item) => {
    if (item === "model") return true;
    if (item === "effort") return Boolean(info.effort);
    if (item === "context") return info.contextPercent !== null || info.usedTokens !== null;
    if (item === "branch") return Boolean(info.branch);
    return false;
  });
}

export function StatusBar({
  theme,
  cols,
  hud,
  providerBadge,
  model,
  effort,
  runtimeMode,
  interactionMode,
  contextPercent,
  usedTokens,
  maxTokens,
  branch,
  focusPane,
  statusMessage,
  syncStatus = "live",
  tick = 0,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly hud: HudConfig;
  readonly providerBadge: string;
  readonly model: string;
  readonly effort: string | null;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: string;
  readonly contextPercent: number | null;
  readonly usedTokens: number | null;
  readonly maxTokens: number | null;
  readonly branch: string | null;
  readonly focusPane: "composer" | "transcript";
  readonly statusMessage: string | null;
  readonly syncStatus?: string;
  readonly tick?: number;
}) {
  if (focusPane === "transcript") {
    return (
      <Box width={cols} justifyContent="space-between" paddingX={1}>
        <Text wrap="truncate">
          <Text color={theme.text} bold>SCROLL</Text>
          <Text color={theme.secondaryText}>
            {" · ↑↓/jk scroll · PgUp/Dn page · g/G top/bottom · y copy · i/Tab input"}
          </Text>
        </Text>
        {statusMessage ? (
          <Text color={theme.text} wrap="truncate">{` ${statusMessage}`}</Text>
        ) : null}
      </Box>
    );
  }

  const mode = modePresentation(runtimeMode, interactionMode, theme);
  const segments: ReactNode[] = [];
  if (hud.enabled) {
    for (const item of hud.items) {
      if (item === "model") {
        segments.push(
          <Text key="model">
            <Text color={theme.claude}>{`[${providerBadge}`}</Text>
            {model ? <Text color={theme.text}>{` · ${model}`}</Text> : null}
            <Text color={theme.claude}>{"]"}</Text>
          </Text>,
        );
      } else if (item === "effort" && effort) {
        segments.push(
          <Text key="effort" color={theme.planMode}>
            {`${getEffortGlyph(effort)} ${effort}`}
          </Text>,
        );
      } else if (item === "context") {
        if (contextPercent !== null) {
          const barWidth = cols < 75 ? Math.min(hud.contextBarWidth, 6) : hud.contextBarWidth;
          const bar = renderContextBar(contextPercent, barWidth);
          const counts =
            hud.showTokenCounts && usedTokens !== null && maxTokens !== null
              ? ` (${formatTokenCount(usedTokens)}/${formatTokenCount(maxTokens)})`
              : "";
          segments.push(
            <Text key="context" color={contextColor(contextPercent, theme)}>
              {`${bar ? `${bar} ` : ""}${contextPercent}%${counts}`}
            </Text>,
          );
        } else if (usedTokens !== null) {
          segments.push(
            <Text key="context" color={theme.secondaryText}>
              {`ctx ${formatTokenCount(usedTokens)}`}
            </Text>,
          );
        }
      } else if (item === "branch" && branch) {
        segments.push(
          <Text key="branch" color={theme.secondaryText}>
            {`⎇ ${branch}`}
          </Text>,
        );
      }
    }
  }

  return (
    <Box flexDirection="column" width={cols}>
      <Box width={cols} height={1} overflow="hidden" justifyContent="space-between" paddingX={1}>
        <Box flexShrink={1} overflow="hidden">
          {statusMessage ? (
            <Text
              color={statusMessage.startsWith("Error:") ? theme.error : theme.secondaryText}
              wrap="truncate"
            >
              {statusMessage}
            </Text>
          ) : (
            <Text color={mode.color} wrap="truncate">
              {mode.label}
            </Text>
          )}
        </Box>
        {cols >= 60 ? (
          <Box flexShrink={0} marginLeft={2}>
            {syncStatus && syncStatus !== "live" ? (
              <Text color={theme.claude}>{`${getShimmerFrame(tick)} ${syncStatus}`}</Text>
            ) : (
              <Text color={theme.secondaryText}>{"? help"}</Text>
            )}
          </Box>
        ) : null}
      </Box>
      {segments.length > 0 ? (
        <Box width={cols} height={1} overflow="hidden" paddingX={1}>
          <Text wrap="truncate">
            {segments.map((seg, i) => (
              <Fragment key={i}>
                {i > 0 ? <Text color={theme.secondaryText}>{" · "}</Text> : null}
                {seg}
              </Fragment>
            ))}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
