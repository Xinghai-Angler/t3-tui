import { useEffect, useState } from "react";
import { Box, Text, useInput } from "ink";
import {
  BUILTIN_THEMES,
  BUILTIN_THEME_NAMES,
  CLAUDE_GLYPHS,
  dashedRule,
  topRule,
  type ClaudeThemeTokens,
  type ThemeBaseName,
} from "../theme/claudeTheme.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";
import {
  codeTokenColor,
  computeInlineDiffWords,
  tokenizeCodeLine,
} from "../session/codeHighlight.ts";

const THEME_LABELS: Readonly<Record<ThemeBaseName, string>> = {
  dark: "Dark mode",
  light: "Light mode",
  "dark-daltonized": "Dark mode (colorblind-friendly)",
  "light-daltonized": "Light mode (colorblind-friendly)",
  "dark-ansi": "Dark mode (ANSI colors only)",
  "light-ansi": "Light mode (ANSI colors only)",
};

export function ThemePickerModal({
  theme,
  cols,
  rows,
  mouseBus,
  currentBase,
  onSelect,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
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
    const num = Number(input);
    if (Number.isInteger(num) && num >= 1 && num <= BUILTIN_THEME_NAMES.length) {
      setIdx(num - 1);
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

  const highlightedBase = BUILTIN_THEME_NAMES[idx] ?? currentBase;
  const previewTheme = BUILTIN_THEMES[highlightedBase] ?? theme;
  const innerWidth = Math.max(20, cols - 4);
  const showPreview = rows >= 24;

  return (
    <Box flexDirection="column" width={cols}>
      <Text color={theme.secondaryBorder}>{topRule(cols)}</Text>
      <Box flexDirection="column" paddingX={2}>
        <Text color={theme.text} bold>
          Theme
        </Text>
        <Text color={theme.secondaryText} wrap="truncate">
          Choose the text style that looks best with your terminal
        </Text>

        <Box flexDirection="column" marginTop={1}>
          {BUILTIN_THEME_NAMES.map((name, i) => {
            const selected = i === idx;
            const isCurrent = name === currentBase;
            return (
              <Text key={name} wrap="truncate">
                <Text color={selected ? previewTheme.permission : theme.secondaryText} bold={selected}>
                  {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                </Text>
                <Text color={isCurrent ? previewTheme.success : theme.secondaryText}>
                  {isCurrent ? `${CLAUDE_GLYPHS.check} ` : "  "}
                </Text>
                <Text color={selected ? previewTheme.permission : theme.text} bold={selected}>
                  {THEME_LABELS[name]}
                </Text>
              </Text>
            );
          })}
        </Box>

        {showPreview ? (() => {
          const line1Tokens = tokenizeCodeLine("function greet() {", "js");
          const line3Tokens = tokenizeCodeLine("}", "js");
          const diffPair = computeInlineDiffWords(
            '  console.log("Hello, World!");',
            '  console.log("Hello, Claude!");',
          );
          return (
            <Box flexDirection="column" marginTop={1}>
              <Text color={previewTheme.secondaryBorder}>{dashedRule(innerWidth)}</Text>
              <Text wrap="truncate">
                <Text color={previewTheme.secondaryText}>{" 1  "}</Text>
                {line1Tokens.map((tok, ti) => (
                  <Text key={`l1-${ti}`} color={codeTokenColor(tok.kind, previewTheme).color}>
                    {tok.text}
                  </Text>
                ))}
              </Text>
              <Text color={previewTheme.text} backgroundColor={previewTheme.diffRemoved} wrap="truncate">
                {diffPair ? (
                  <>
                    {` 2 -${diffPair.removed.prefix}`}
                    <Text backgroundColor={previewTheme.diffRemovedWord}>{diffPair.removed.changed}</Text>
                    {diffPair.removed.suffix}
                  </>
                ) : (
                  ' 2 -  console.log("Hello, World!");'
                )}
              </Text>
              <Text color={previewTheme.text} backgroundColor={previewTheme.diffAdded} wrap="truncate">
                {diffPair ? (
                  <>
                    {` 2 +${diffPair.added.prefix}`}
                    <Text backgroundColor={previewTheme.diffAddedWord}>{diffPair.added.changed}</Text>
                    {diffPair.added.suffix}
                  </>
                ) : (
                  ' 2 +  console.log("Hello, Claude!");'
                )}
              </Text>
              <Text wrap="truncate">
                <Text color={previewTheme.secondaryText}>{" 3  "}</Text>
                {line3Tokens.map((tok, ti) => (
                  <Text key={`l3-${ti}`} color={codeTokenColor(tok.kind, previewTheme).color}>
                    {tok.text}
                  </Text>
                ))}
              </Text>
              <Text color={previewTheme.secondaryBorder}>{dashedRule(innerWidth)}</Text>
            </Box>
          );
        })() : null}

        <Box marginTop={1}>
          <Text color={theme.secondaryText} wrap="truncate">
            {"↑/↓ to navigate · enter to select · esc to cancel"}
          </Text>
        </Box>
      </Box>
    </Box>
  );
}
