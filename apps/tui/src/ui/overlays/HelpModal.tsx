import { Box, Text, useInput } from "ink";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";

export function HelpModal({
  theme,
  cols,
  view,
  hubKeybinding,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly view: "hub" | "session";
  readonly hubKeybinding?: string;
  readonly onClose: () => void;
}) {
  useInput((input, key) => {
    if (key.escape || key.return || input === "q" || input === "?") {
      onClose();
    }
  });

  const width = Math.min(76, Math.max(40, cols - 6));
  const hubKeys =
    hubKeybinding && hubKeybinding !== "F2" && hubKeybinding !== "Ctrl+g"
      ? `/hub (/list) · ${hubKeybinding} · F2 · Ctrl+g`
      : "/hub (/list) · F2 · Ctrl+g · click /hub";
  const entries =
    view === "hub"
      ? [
          ["j / k / ↑ / ↓", "Move selection"],
          ["g / G", "Jump to top / bottom"],
          ["Enter", "Open selected thread in Claude Code Session view"],
          ["/", "Filter threads by title / project / branch / provider"],
          ["Tab", "Expand / collapse current group (e.g. Settled)"],
          ["n", "New thread (project / branch / provider / model / mode)"],
          ["s", "Stop running thread"],
          ["p", "Pin / unpin thread"],
          ["z", "Snooze (稍后处理) / wake thread"],
          ["e", "Settle / unsettle thread"],
          ["a", "Archive / unarchive thread"],
          ["x", "Delete thread (with confirmation)"],
          ["r", "Refresh connection state"],
          ["q / Ctrl+c ×2", "Quit t3-tui (background server keeps running)"],
        ]
      : [
          [hubKeys, "Return to Hub multi-session view"],
          ["/new", "Create a new thread"],
          ["/model", "Switch provider / model"],
          ["/mode · Shift+Tab", "Cycle permission mode"],
          ["/diff", "Open read-only git diff viewer"],
          ["/compact", "Compact thread context"],
          ["/stop · Esc", "Interrupt running turn"],
          ["Enter", "Send message (queues if running)"],
          ["Alt+Enter", "Steer active run mid-turn (newline if idle)"],
          ["Shift+Enter / Ctrl+j / \\+Enter", "Insert newline in composer"],
          ["Ctrl+o", "Expand / collapse tool outputs & thinking blocks"],
          ["↑ (with queue) / Ctrl+x", "Recall queued message to edit / cancel last"],
          ["1 / 2 / 3", "Quick-respond to inline permission approval"],
          ["Mouse wheel / click", "Scroll transcript / click pane to focus"],
          ["Tab (no popup)", "Toggle focus between Input and Transcript"],
          ["j/k/↑/↓ · g/G · y (Transcript)", "Scroll line, jump top/bottom, copy reply"],
          ["i / Enter / Tab / Esc (Transcript)", "Return focus to Composer input"],
          ["PgUp / PgDn / Shift+↑↓ / Ctrl+u/d", "Scroll transcript viewport directly"],
          ["Ctrl+c ×2", "Quit t3-tui (background server keeps running)"],
        ];

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text color={theme.claude} bold>
        {`${CLAUDE_GLYPHS.bullet} Keyboard Shortcuts (${view === "hub" ? "Hub View" : "Session View"})`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      <Box flexDirection="column" marginY={1}>
        {entries.map(([k, desc]) => (
          <Text key={k} wrap="truncate">
            <Text color={theme.permission}>{k!.padEnd(36)}</Text>
            <Text color={theme.text}>{desc}</Text>
          </Text>
        ))}
      </Box>
      <Text color={theme.secondaryText}>Press Esc, Enter, or q to close.</Text>
    </Box>
  );
}
