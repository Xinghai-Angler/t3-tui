import { useEffect, useMemo, useState } from "react";
import { Box, Text, useInput } from "ink";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { T3State } from "../../t3-bridge/index.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";

export function SnoozeModal({
  theme,
  cols,
  mouseBus,
  threadTitle,
  onSelect,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly mouseBus?: MouseEventBus;
  readonly threadTitle: string;
  readonly onSelect: (snoozedUntilIso: string) => void;
  readonly onClose: () => void;
}) {
  const presets = useMemo(() => T3State.ThreadSettled.resolveSnoozePresets(new Date()), []);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (!mouseBus) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setIdx((i) =>
          ev.direction === "up"
            ? Math.max(0, i - 1)
            : Math.min(Math.max(0, presets.length - 1), i + 1),
        );
      }
    });
  }, [mouseBus, presets.length]);

  useInput((input, key) => {
    if (key.escape || input === "q") {
      onClose();
      return;
    }
    if (key.downArrow || input === "j") {
      setIdx((i) => Math.min(Math.max(0, presets.length - 1), i + 1));
      return;
    }
    if (key.upArrow || input === "k") {
      setIdx((i) => Math.max(0, i - 1));
      return;
    }
    if (key.return) {
      const picked = presets[idx];
      if (picked) onSelect(picked.snoozedUntil);
    }
  });

  const width = Math.min(72, Math.max(44, cols - 6));

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text color={theme.planMode} bold wrap="truncate">
        {`${CLAUDE_GLYPHS.bullet} Snooze (稍后处理) · ${threadTitle}`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      <Box flexDirection="column" marginY={1}>
        {presets.map((preset, i) => {
          const selected = i === idx;
          const isIndef = preset.id === "indefinite";
          return (
            <Text
              key={preset.id}
              wrap="truncate"
              backgroundColor={selected ? theme.userMessageBackground : undefined}
            >
              <Text color={selected ? theme.claude : theme.secondaryText}>
                {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
              </Text>
              <Text color={theme.text} bold={selected}>
                {preset.label.padEnd(22)}
              </Text>
              <Text color={isIndef ? theme.planMode : theme.secondaryText}>
                {isIndef ? "∞ (until manually woken)" : preset.whenLabel}
              </Text>
            </Text>
          );
        })}
      </Box>
      <Text color={theme.secondaryText}>↑/↓ select · Enter snooze · Esc close</Text>
    </Box>
  );
}
