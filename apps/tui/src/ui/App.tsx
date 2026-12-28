import { useEffect, useState } from "react";
import { Box, Text, useApp, useInput, useStdout } from "ink";
import {
  CLAUDE_GLYPHS,
  getShimmerColor,
  getShimmerFrame,
  horizontalRule,
  type ClaudeThemeTokens,
} from "./theme/claudeTheme.ts";
import type { LiveShellSession, ThreadSummaryRow } from "../state/sessionClient.ts";
import { extractThreadSummaries } from "../state/sessionClient.ts";

export interface AppProps {
  readonly theme: ClaudeThemeTokens;
  readonly themeSource: string;
  readonly session: LiveShellSession;
}

export function App({ theme, themeSource, session }: AppProps) {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const cols = (stdout as NodeJS.WriteStream).columns || 80;

  const [status, setStatus] = useState<string>("synchronizing");
  const [rows, setRows] = useState<readonly ThreadSummaryRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 160);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsub = session.subscribe(
      (state) => {
        setStatus(state.status);
        if (state.snapshot._tag === "Some") {
          setRows(extractThreadSummaries(state.snapshot.value));
        }
        if (state.error._tag === "Some") {
          setError(String(state.error.value._tag));
        } else {
          setError(null);
        }
      },
      (err) => {
        setError(err.message);
      },
    );
    return unsub;
  }, [session]);

  useInput((input, key) => {
    if (input === "q" || (key.ctrl && input === "c")) {
      exit();
    }
  });

  const needsYou = rows.filter((r) => r.state === "needs-you").length;
  const running = rows.filter((r) => r.state === "running").length;
  const serverVersion = session.info.descriptor.serverVersion ?? "unknown";
  const statusDotColor =
    status === "live" ? theme.success : error ? theme.error : getShimmerColor(theme, tick);

  return (
    <Box flexDirection="column" width="100%" paddingX={1}>
      <Box justifyContent="space-between">
        <Text>
          <Text color={theme.claude} bold>
            {CLAUDE_GLYPHS.bullet} T3 Hub
          </Text>
          <Text color={theme.secondaryText}> · </Text>
          <Text color={statusDotColor}>
            {status === "live" ? CLAUDE_GLYPHS.bullet : getShimmerFrame(tick)} {status}
          </Text>
          <Text color={theme.secondaryText}> (t3@{serverVersion})</Text>
        </Text>
        <Text color={theme.secondaryText}>
          {needsYou > 0 ? `${CLAUDE_GLYPHS.needsYou} ${needsYou}  ` : ""}
          {running > 0 ? `${CLAUDE_GLYPHS.bullet} ${running}  ` : ""}
          {`Σ ${rows.length}`}
        </Text>
      </Box>

      <Text color={theme.secondaryBorder}>{horizontalRule(Math.max(20, cols - 2))}</Text>

      {error ? (
        <Box marginTop={1}>
          <Text color={theme.error}>
            {CLAUDE_GLYPHS.bullet} Error: {error}
          </Text>
        </Box>
      ) : null}

      <Box flexDirection="column" marginTop={1}>
        {rows.length === 0 ? (
          <Text color={theme.secondaryText}>
            {status === "live"
              ? "No threads found on this T3 server."
              : `${getShimmerFrame(tick)} Syncing official EnvironmentShells state from ${session.info.discovery.origin}...`}
          </Text>
        ) : (
          rows.slice(0, 18).map((row) => {
            const color =
              row.state === "needs-you"
                ? theme.warning
                : row.state === "running"
                  ? theme.claude
                  : row.state === "failed"
                    ? theme.error
                    : theme.secondaryText;
            const icon =
              row.state === "needs-you"
                ? CLAUDE_GLYPHS.needsYou
                : row.state === "running"
                  ? getShimmerFrame(tick)
                  : CLAUDE_GLYPHS.idle;
            return (
              <Text key={row.id} wrap="truncate">
                <Text color={color}>{icon.padEnd(4)}</Text>
                <Text color={theme.inlineCode}>{`[${row.provider}]`.padEnd(16)}</Text>
                <Text color={theme.secondaryText}>{row.project.padEnd(16)}</Text>
                <Text color={theme.text}>{row.title}</Text>
              </Text>
            );
          })
        )}
      </Box>

      <Box marginTop={1} flexDirection="column">
        <Text color={theme.secondaryBorder}>{horizontalRule(Math.max(20, cols - 2))}</Text>
        <Text color={theme.secondaryText}>
          {CLAUDE_GLYPHS.prompt} Phase 0 live bridge ready · theme: {theme.name} ({themeSource}) ·{" "}
          <Text color={theme.permission}>q</Text> exit
        </Text>
      </Box>
    </Box>
  );
}
