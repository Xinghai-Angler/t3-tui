import { useState } from "react";
import { Box, Text, useInput } from "ink";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";

export function ConfirmModal({
  theme,
  cols,
  title,
  message,
  onConfirm,
  onCancel,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly title: string;
  readonly message: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  const [idx, setIdx] = useState(1); // default to Cancel for safety

  useInput((input, key) => {
    if (key.escape || input === "n" || input === "N") {
      onCancel();
      return;
    }
    if (input === "y" || input === "Y" || input === "1") {
      onConfirm();
      return;
    }
    if (input === "2") {
      onCancel();
      return;
    }
    if (key.upArrow || input === "k" || key.downArrow || input === "j") {
      setIdx((cur) => (cur === 0 ? 1 : 0));
      return;
    }
    if (key.return) {
      if (idx === 0) onConfirm();
      else onCancel();
    }
  });

  const width = Math.min(72, Math.max(40, cols - 6));

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text color={theme.error} bold>
        {`${CLAUDE_GLYPHS.bullet} ${title}`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      <Box marginY={1} flexDirection="column">
        <Text color={theme.text} wrap="wrap">
          {message}
        </Text>
      </Box>
      <Text color={idx === 0 ? theme.error : theme.text}>
        {`${idx === 0 ? CLAUDE_GLYPHS.prompt : " "} 1. Delete permanently`}
      </Text>
      <Text color={idx === 1 ? theme.text : theme.secondaryText} bold={idx === 1}>
        {`${idx === 1 ? CLAUDE_GLYPHS.prompt : " "} 2. Cancel`}
      </Text>
    </Box>
  );
}
