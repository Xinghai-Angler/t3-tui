import { useState } from "react";
import { Box, Text, useInput } from "ink";
import { SLASH_COMMANDS } from "../../state/composerBuffer.ts";
import { topRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";

type HelpTab = "shortcuts" | "commands";

type HelpEntry = readonly [key: string, desc: string];

function TwoColumnGrid({
  entries,
  theme,
  width,
}: {
  readonly entries: readonly HelpEntry[];
  readonly theme: ClaudeThemeTokens;
  readonly width: number;
}) {
  const twoCol = width >= 72;
  if (!twoCol) {
    return (
      <Box flexDirection="column">
        {entries.map(([k, desc]) => (
          <Text key={k} wrap="truncate">
            <Text color={theme.permission}>{k.padEnd(20)}</Text>
            <Text color={theme.text}>{desc}</Text>
          </Text>
        ))}
      </Box>
    );
  }

  const colWidth = Math.floor((width - 2) / 2);
  const keyWidth = Math.min(20, Math.max(14, Math.floor(colWidth * 0.44)));
  const rowCount = Math.ceil(entries.length / 2);
  const rows: Array<readonly [HelpEntry | undefined, HelpEntry | undefined]> = [];
  for (let i = 0; i < rowCount; i += 1) {
    rows.push([entries[i], entries[i + rowCount]]);
  }

  const formatCell = (entry: HelpEntry | undefined) => {
    if (!entry) return null;
    const [k, desc] = entry;
    const maxDesc = Math.max(8, colWidth - keyWidth - 1);
    const shortDesc = desc.length > maxDesc ? `${desc.slice(0, maxDesc - 1)}…` : desc;
    const pad = " ".repeat(Math.max(1, keyWidth - k.length));
    return (
      <Text wrap="truncate">
        <Text color={theme.permission}>{k}</Text>
        <Text color={theme.text}>{`${pad}${shortDesc}`}</Text>
      </Text>
    );
  };

  return (
    <Box flexDirection="column">
      {rows.map(([left, right], i) => (
        <Box key={i} width={width}>
          <Box width={colWidth} marginRight={2}>
            {formatCell(left)}
          </Box>
          <Box width={colWidth}>{formatCell(right)}</Box>
        </Box>
      ))}
    </Box>
  );
}

export function HelpModal({
  theme,
  cols,
  view,
  hubKeybinding,
  inline = false,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly view: "hub" | "session";
  readonly hubKeybinding?: string;
  readonly inline?: boolean;
  readonly onClose: () => void;
}) {
  const [tab, setTab] = useState<HelpTab>("shortcuts");

  useInput((input, key) => {
    if (key.escape || key.return || input === "q" || input === "?") {
      onClose();
      return;
    }
    if (view === "session" && (key.leftArrow || key.rightArrow || key.tab)) {
      setTab((t) => (t === "shortcuts" ? "commands" : "shortcuts"));
    }
  });

  const hubHint =
    hubKeybinding && hubKeybinding !== "F2" && hubKeybinding !== "Ctrl+g"
      ? `${hubKeybinding} / F2 / ^g`
      : "F2 / ^g";

  const hubEntries: readonly HelpEntry[] = [
    ["j / k / ↑ / ↓", "Move selection"],
    ["g / G", "Jump top / bottom"],
    ["Enter", "Open thread"],
    ["/", "Filter threads"],
    ["Tab", "Expand / collapse group"],
    ["n", "New thread"],
    ["s", "Stop running thread"],
    ["p", "Pin / unpin"],
    ["z", "Snooze / wake"],
    ["e", "Settle / unsettle"],
    ["a", "Archive / unarchive"],
    ["x", "Delete thread"],
    ["r", "Refresh state"],
    ["q / ^c ×2", "Quit t3-tui"],
  ];

  const sessionShortcuts: readonly HelpEntry[] = [
    [hubHint, "Return to Hub"],
    ["Shift+Tab", "Cycle mode"],
    ["Enter", "Send / queue"],
    ["Alt+Enter", "Steer mid-turn"],
    ["Shift+Enter / ^j", "Insert newline"],
    ["\\ + Enter", "Continue line"],
    ["↑ (queued) / ^x", "Edit / cancel queued"],
    ["^o", "Expand / collapse"],
    ["1 / 2 / 3", "Quick approve"],
    ["Tab (no popup)", "Toggle focus"],
    ["PgUp/Dn / ^u/^d", "Scroll transcript"],
    ["y (transcript)", "Copy latest reply"],
    ["Esc", "Stop running turn"],
    ["^c ×2", "Quit t3-tui"],
  ];

  const commandEntries: readonly HelpEntry[] = SLASH_COMMANDS.map((cmd) => [
    cmd.name,
    cmd.description.replace(/\s*\([^)]*\)\s*$/, ""),
  ]);

  const width = inline || view === "session" ? cols : Math.min(82, Math.max(40, cols - 6));
  const innerWidth = Math.max(30, width - 4);

  return (
    <Box flexDirection="column" width={width}>
      <Text color={theme.secondaryBorder}>{topRule(width)}</Text>
      <Box flexDirection="column" paddingX={2}>
        {view === "session" ? (
          <Text wrap="truncate">
            <Text color={theme.text} bold>
              Help
            </Text>
            <Text color={theme.secondaryText}>{"   "}</Text>
            <Text
              color={tab === "shortcuts" ? theme.permission : theme.secondaryText}
              bold={tab === "shortcuts"}
              underline={tab === "shortcuts"}
            >
              Shortcuts
            </Text>
            <Text color={theme.secondaryText}>{"   "}</Text>
            <Text
              color={tab === "commands" ? theme.permission : theme.secondaryText}
              bold={tab === "commands"}
              underline={tab === "commands"}
            >
              Commands
            </Text>
          </Text>
        ) : (
          <Text color={theme.text} bold>
            Help
          </Text>
        )}

        <Box flexDirection="column" marginTop={1}>
          <TwoColumnGrid
            entries={
              view === "hub"
                ? hubEntries
                : tab === "shortcuts"
                  ? sessionShortcuts
                  : commandEntries
            }
            theme={theme}
            width={innerWidth}
          />
        </Box>

        <Box marginTop={1}>
          <Text color={theme.secondaryText}>
            {view === "session" ? "←/→ to switch · esc to close" : "esc to close"}
          </Text>
        </Box>
      </Box>
    </Box>
  );
}
