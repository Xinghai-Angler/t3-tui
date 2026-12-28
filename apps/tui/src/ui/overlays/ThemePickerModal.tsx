import { useEffect, useState } from "react";
import { Box, Text, useInput } from "ink";
import {
  BUILTIN_THEME_NAMES,
  CLAUDE_GLYPHS,
  horizontalRule,
  type ClaudeThemeTokens,
  type ThemeBaseName,
} from "../theme/claudeTheme.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";

const THEME_DESCRIPTIONS: Readonly<Record<ThemeBaseName, string>> = {
  dark: "Dark mode (default, terminal foreground prose)",
  light: "Light mode for bright terminal backgrounds",
  "dark-daltonized": "Dark mode (colorblind-friendly palette)",
  "light-daltonized": "Light mode (colorblind-friendly palette)",
  "dark-ansi": "Dark mode using terminal 16-color ANSI palette",
  "light-ansi": "Light mode using terminal 16-color ANSI palette",
};

export function ThemePickerModal({
  theme,
  cols,
  mouseBus,
  currentBase,
  onSelect,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly mouseBus?: MouseEventBus;
  readonly currentBase: ThemeBaseName;
  readonly onSelect: (base: ThemeBaseName) => void;
  readonly onClose: () => void;
}) {
  const initialIdx = Math.max(0, BUILTIN_THEME_NAMES.indexOf(currentBase));
  const [idx, setIdx] = useState(initialIdx);

  useEffect(() => {
    if (!mouseBus) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setIdx((i) =>
          ev.direction === "up"
            ? Math.max(0, i - 1)
            : Math.min(BUILTIN_THEME_NAMES.length - 1, i + 1),
        );
      }
    });
  }, [mouseBus]);

  useInput((input, key) => {
    if (key.escape || input === "q") {
      onClose();
      return;
    }
    if (key.downArrow || input === "j") {
      setIdx((i) => Math.min(BUILTIN_THEME_NAMES.length - 1, i + 1));
      return;
    }
    if (key.upArrow || input === "k") {
      setIdx((i) => Math.max(0, i - 1));
      return;
    }
    if (key.return) {
      const picked = BUILTIN_THEME_NAMES[idx];
      if (picked) onSelect(picked);
    }
  });

  const width = Math.min(78, Math.max(44, cols - 6));

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text color={theme.claude} bold>
        {`${CLAUDE_GLYPHS.bullet} Select Theme`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      <Box flexDirection="column" marginY={1}>
        {BUILTIN_THEME_NAMES.map((name, i) => {
          const selected = i === idx;
          const isCurrent = name === currentBase;
          return (
            <Text
              key={name}
              wrap="truncate"
              backgroundColor={selected ? theme.userMessageBackground : undefined}
            >
              <Text color={selected ? theme.claude : theme.secondaryText}>
                {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
              </Text>
              <Text color={theme.text} bold={selected}>
                {name.padEnd(18)}
              </Text>
              <Text color={theme.secondaryText}>{THEME_DESCRIPTIONS[name]}</Text>
              {isCurrent ? <Text color={theme.success}>{"  ● current"}</Text> : null}
            </Text>
          );
        })}
      </Box>
      <Text color={theme.secondaryText}>↑/↓ select · Enter apply · Esc close</Text>
    </Box>
  );
}
