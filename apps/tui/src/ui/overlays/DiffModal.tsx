import { useEffect, useState } from "react";
import { Box, Text, useInput } from "ink";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import type { OrchestrationGetFullThreadDiffResult } from "../../t3-bridge/index.ts";
import type { T3AppClient } from "../../state/sessionClient.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";

export function DiffModal({
  theme,
  cols,
  rows,
  client,
  mouseBus,
  threadId,
  turnCount,
  threadTitle,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly client: T3AppClient;
  readonly mouseBus?: MouseEventBus;
  readonly threadId: string;
  readonly turnCount: number;
  readonly threadTitle: string;
  readonly onClose: () => void;
}) {
  const [lines, setLines] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    client
      .getFullThreadDiff(threadId, turnCount)
      .then((res: OrchestrationGetFullThreadDiffResult) => {
        if (!active) return;
        const chunks: string[] = [];
        if (res.diff.trim()) chunks.push(res.diff.trimEnd());
        if (res.repositories) {
          for (const repo of res.repositories) {
            if (repo.diff.trim()) {
              chunks.push(`=== ${repo.name} (${repo.relativePath}) ===\n${repo.diff.trimEnd()}`);
            }
          }
        }
        const combined = chunks.join("\n\n");
        setLines(combined ? combined.split("\n") : ["No git changes recorded for this thread."]);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, threadId, turnCount]);

  const maxVisible = Math.max(5, rows - 6);

  useEffect(() => {
    if (!mouseBus) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setOffset((o) =>
          ev.direction === "up"
            ? Math.max(0, o - 3)
            : Math.min(Math.max(0, lines.length - maxVisible), o + 3),
        );
      }
    });
  }, [mouseBus, lines.length, maxVisible]);

  useInput((input, key) => {
    if (key.escape || input === "q") {
      onClose();
      return;
    }
    if (key.downArrow || input === "j") {
      setOffset((o) => Math.min(Math.max(0, lines.length - maxVisible), o + 1));
    } else if (key.upArrow || input === "k") {
      setOffset((o) => Math.max(0, o - 1));
    } else if (key.pageDown || (key.ctrl && input === "d")) {
      setOffset((o) => Math.min(Math.max(0, lines.length - maxVisible), o + Math.floor(maxVisible / 2)));
    } else if (key.pageUp || (key.ctrl && input === "u")) {
      setOffset((o) => Math.max(0, o - Math.floor(maxVisible / 2)));
    } else if (input === "g") {
      setOffset(0);
    } else if (input === "G") {
      setOffset(Math.max(0, lines.length - maxVisible));
    }
  });

  const innerCols = Math.max(30, cols - 2);
  const visible = lines.slice(offset, offset + maxVisible);

  return (
    <Box flexDirection="column" width={cols} height={rows} paddingX={1}>
      <Box justifyContent="space-between">
        <Text color={theme.claude} bold wrap="truncate">
          {`${CLAUDE_GLYPHS.bullet} Diff · ${threadTitle}`}
        </Text>
        <Text color={theme.secondaryText}>
          {loading ? "loading…" : `${Math.min(lines.length, offset + 1)}-${Math.min(lines.length, offset + maxVisible)}/${lines.length}`}
        </Text>
      </Box>
      <Text color={theme.secondaryBorder}>{horizontalRule(innerCols)}</Text>

      <Box flexDirection="column" flexGrow={1}>
        {loading ? (
          <Text color={theme.secondaryText}>Fetching thread diff…</Text>
        ) : error ? (
          <Text color={theme.error}>{error}</Text>
        ) : (
          visible.map((line, i) => {
            const isHeader =
              line.startsWith("diff --git") ||
              line.startsWith("+++") ||
              line.startsWith("---") ||
              line.startsWith("===");
            const isHunk = line.startsWith("@@");
            const isAdd = !line.startsWith("+++") && line.startsWith("+");
            const isDel = !line.startsWith("---") && line.startsWith("-");
            return (
              <Text
                key={`d-${offset + i}`}
                wrap="truncate"
                color={
                  isHeader
                    ? theme.text
                    : isHunk
                      ? theme.inlineCode
                      : isAdd
                        ? theme.text
                        : isDel
                          ? theme.text
                          : theme.secondaryText
                }
                bold={isHeader}
                backgroundColor={isAdd ? theme.diffAdded : isDel ? theme.diffRemoved : undefined}
              >
                {line || " "}
              </Text>
            );
          })
        )}
      </Box>

      <Text color={theme.secondaryBorder}>{horizontalRule(innerCols)}</Text>
      <Text color={theme.secondaryText}>j/k/PgUp/PgDn scroll · g/G top/bottom · Esc/q close</Text>
    </Box>
  );
}
