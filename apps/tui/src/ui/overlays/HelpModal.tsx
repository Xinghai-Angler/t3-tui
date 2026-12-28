import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, type DOMElement } from "ink";
import stringWidth from "string-width";
import { matchSlashCommands, SLASH_COMMANDS } from "../../state/composerBuffer.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";
import { TerminalCursorAnchor } from "../hooks/TerminalCursorAnchor.tsx";
import { CLAUDE_GLYPHS, topRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";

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
            <Text color={theme.text} bold>{k.padEnd(20)}</Text>
            <Text color={theme.secondaryText}>{desc}</Text>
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
        <Text color={theme.text} bold>{k}</Text>
        <Text color={theme.secondaryText}>{`${pad}${shortDesc}`}</Text>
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
  rows,
  mouseBus,
  view,
  hubKeybinding,
  inline = false,
  onRunCommand,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows?: number;
  readonly mouseBus?: MouseEventBus;
  readonly view: "hub" | "session";
  readonly hubKeybinding?: string;
  readonly inline?: boolean;
  readonly onRunCommand?: (commandName: string) => void;
  readonly onClose: () => void;
}) {
  const [tab, setTab] = useState<HelpTab>("shortcuts");
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIdx, setCmdIdx] = useState(0);
  const searchRef = useRef<DOMElement>(null);

  const filteredCommands = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return SLASH_COMMANDS;
    const byName = matchSlashCommands(q);
    const seen = new Set(byName.map((c) => c.name));
    const byDesc = SLASH_COMMANDS.filter(
      (c) => !seen.has(c.name) && c.description.toLowerCase().includes(q),
    );
    return [...byName, ...byDesc];
  }, [cmdQuery]);

  const clampedCmdIdx = Math.min(cmdIdx, Math.max(0, filteredCommands.length - 1));
  const isCommandsTab = view === "session" && tab === "commands";

  useEffect(() => {
    if (!mouseBus || !isCommandsTab) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setCmdIdx((i) =>
          ev.direction === "up"
            ? Math.max(0, i - 1)
            : Math.min(Math.max(0, filteredCommands.length - 1), i + 1),
        );
      }
    });
  }, [mouseBus, isCommandsTab, filteredCommands.length]);

  useInput((input, key) => {
    if (view === "session" && (key.leftArrow || key.rightArrow || key.tab)) {
      setTab((t) => (t === "shortcuts" ? "commands" : "shortcuts"));
      return;
    }

    if (isCommandsTab) {
      if (key.escape) {
        if (cmdQuery) {
          setCmdQuery("");
          setCmdIdx(0);
        } else {
          onClose();
        }
        return;
      }
      if (key.downArrow) {
        setCmdIdx(Math.min(Math.max(0, filteredCommands.length - 1), clampedCmdIdx + 1));
        return;
      }
      if (key.upArrow) {
        setCmdIdx(Math.max(0, clampedCmdIdx - 1));
        return;
      }
      if (key.return) {
        const picked = filteredCommands[clampedCmdIdx];
        if (picked && onRunCommand) onRunCommand(picked.name);
        else onClose();
        return;
      }
      if (key.backspace || key.delete) {
        setCmdQuery((q) => q.slice(0, -1));
        setCmdIdx(0);
        return;
      }
      if (!key.ctrl && !key.meta && input) {
        setCmdQuery((q) => q + input);
        setCmdIdx(0);
      }
      return;
    }

    if (key.escape || key.return || input === "q" || input === "?") {
      onClose();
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
    ["Alt+p", "Switch model"],
    ["Shift+↑ / ↓", "Adjust effort"],
    ["Enter / Alt+Enter", "Send / steer mid-turn"],
    ["Shift+Enter / ^j", "Insert newline"],
    ["Esc ×2", "Clear input"],
    ["^s", "Stash / restore draft"],
    ["^_", "Undo input edit"],
    ["↑ (queued) / ^x", "Edit / cancel queued"],
    ["^o", "Expand / collapse"],
    ["1 / 2 / 3", "Quick approve"],
    ["Tab / PgUp / PgDn", "Focus / scroll transcript"],
    ["y (transcript)", "Copy latest reply"],
    ["Esc (running)", "Stop running turn"],
    ["^c ×2", "Quit t3-tui"],
  ];

  const width = inline || view === "session" ? cols : Math.min(82, Math.max(40, cols - 6));
  const innerWidth = Math.max(30, width - 4);
  const pillFg = theme.base.startsWith("light") ? "white" : "black";

  const maxVisibleCmds = Math.min(10, Math.max(4, (rows ?? 30) - 10));
  const cmdStart = Math.max(
    0,
    Math.min(
      Math.max(0, filteredCommands.length - maxVisibleCmds),
      clampedCmdIdx - Math.floor(maxVisibleCmds / 2),
    ),
  );
  const visibleCmds = filteredCommands.slice(cmdStart, cmdStart + maxVisibleCmds);
  const hiddenAbove = cmdStart;
  const hiddenBelow = Math.max(0, filteredCommands.length - (cmdStart + visibleCmds.length));

  return (
    <Box flexDirection="column" width={width}>
      <Text color={theme.secondaryBorder}>{topRule(width)}</Text>
      <Box flexDirection="column" paddingX={2}>
        {view === "session" ? (
          <Text wrap="truncate">
            <Text color={theme.text} bold>
              Help
            </Text>
            <Text color={theme.secondaryText}>{"  "}</Text>
            <Text
              backgroundColor={tab === "shortcuts" ? theme.permission : undefined}
              color={tab === "shortcuts" ? pillFg : theme.secondaryText}
              bold={tab === "shortcuts"}
            >
              {" Shortcuts "}
            </Text>
            <Text color={theme.secondaryText}>{"  "}</Text>
            <Text
              backgroundColor={tab === "commands" ? theme.permission : undefined}
              color={tab === "commands" ? pillFg : theme.secondaryText}
              bold={tab === "commands"}
            >
              {" Commands "}
            </Text>
          </Text>
        ) : (
          <Text color={theme.text} bold>
            Help
          </Text>
        )}

        {isCommandsTab ? (
          <Box flexDirection="column" marginTop={1}>
            <Box ref={searchRef}>
              <Text color={theme.secondaryText}>{"⌕ "}</Text>
              <Text color={cmdQuery ? theme.text : theme.secondaryText}>
                {cmdQuery || "type to search"}
              </Text>
            </Box>
            {rows !== undefined ? (
              <TerminalCursorAnchor
                containerRef={searchRef}
                relX={2 + stringWidth(cmdQuery)}
                relY={0}
                maxCols={cols}
                maxRows={rows}
              />
            ) : null}
            <Box flexDirection="column" marginTop={1}>
              {visibleCmds.length === 0 ? (
                <Text color={theme.secondaryText}>{`No commands matching "${cmdQuery}".`}</Text>
              ) : (
                <>
                  {hiddenAbove > 0 ? (
                    <Text color={theme.secondaryText}>{`  ↑ ${hiddenAbove} more`}</Text>
                  ) : null}
                  {visibleCmds.map((cmd, i) => {
                    const selected = cmdStart + i === clampedCmdIdx;
                    const desc = cmd.description.replace(/\s*\([^)]*\)\s*$/, "");
                    return (
                      <Text key={cmd.name} wrap="truncate">
                        <Text color={selected ? theme.permission : theme.secondaryText} bold={selected}>
                          {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                        </Text>
                        <Text color={theme.text} bold={selected}>
                          {cmd.name.padEnd(14)}
                        </Text>
                        <Text color={theme.secondaryText}>{desc}</Text>
                      </Text>
                    );
                  })}
                  {hiddenBelow > 0 ? (
                    <Text color={theme.secondaryText}>{`  ↓ ${hiddenBelow} more`}</Text>
                  ) : null}
                </>
              )}
            </Box>
          </Box>
        ) : (
          <Box flexDirection="column" marginTop={1}>
            <TwoColumnGrid
              entries={view === "hub" ? hubEntries : sessionShortcuts}
              theme={theme}
              width={innerWidth}
            />
          </Box>
        )}

        <Box marginTop={1}>
          <Text color={theme.secondaryText}>
            {isCommandsTab
              ? `↑/↓ select · enter run · ←/→ switch · esc ${cmdQuery ? "clear" : "close"}`
              : view === "session"
                ? "←/→ to switch · esc to close"
                : "esc to close"}
          </Text>
        </Box>
      </Box>
    </Box>
  );
}
