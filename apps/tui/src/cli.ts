import { loadT3cConfig } from "./platform/config.ts";
import { discoverLocalT3Server } from "./platform/discovery.ts";
import { extractThreadSummaries, fetchShellSnapshotOnce, probeEnvironment } from "./state/sessionClient.ts";
import { loadClaudeTheme } from "./ui/theme/claudeTheme.ts";

export interface ParsedCli {
  readonly command: "ui" | "doctor" | "list" | "help";
  readonly json: boolean;
  readonly connectionArgv: readonly string[];
}

export function parseArgs(argv: readonly string[]): ParsedCli {
  const connectionArgv: string[] = [];
  let json = false;
  let command: ParsedCli["command"] = "ui";
  let commandSet = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === "-h" || arg === "--help") {
      return { command: "help", json: false, connectionArgv };
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--url" || arg === "--token" || arg === "--token-file" || arg === "--base-dir") {
      connectionArgv.push(arg);
      const next = argv[i + 1];
      if (next !== undefined) {
        connectionArgv.push(next);
        i += 1;
      }
      continue;
    }
    if (
      arg.startsWith("--url=") ||
      arg.startsWith("--token=") ||
      arg.startsWith("--token-file=") ||
      arg.startsWith("--base-dir=")
    ) {
      connectionArgv.push(arg);
      continue;
    }
    if (!commandSet) {
      if (arg === "doctor" || arg === "list" || arg === "help") {
        command = arg;
        commandSet = true;
        continue;
      }
      throw new Error(`Unknown command "${arg}". Run "t3c --help" for usage.`);
    }
    throw new Error(`Unexpected argument "${arg}". Run "t3c --help" for usage.`);
  }

  return { command, json, connectionArgv };
}

export function printHelp(): void {
  console.log(`t3c - Claude Code style dual-view TUI for T3 Code (Phase 0)

Usage:
  t3c [options]               Open live Hub smoke view (q / Ctrl+c to exit)
  t3c doctor [options]        Check Node, server discovery, token, protocol, and theme
  t3c list [--json] [options] List threads from the T3 server

Options:
  --url <origin>              T3 server URL (default: auto-discover server-runtime.json)
  --token <token>             Bearer token override
  --token-file <path>         Read bearer token from file
  --base-dir <dir>            T3 base directory (default: ~/.t3)
  -h, --help                  Show this help`);
}

export async function runDoctor(connectionArgv: readonly string[]): Promise<number> {
  const { config, path: configPath, exists: configExists } = loadT3cConfig();
  const themeLoaded = loadClaudeTheme({ overrideThemeName: config.theme });

  console.log(`node          ${process.version}`);
  console.log(`config        ${configPath} (${configExists ? "loaded" : "defaults"})`);
  console.log(`theme         ${themeLoaded.theme.name} (${themeLoaded.source})`);
  console.log(`accent        ${themeLoaded.theme.claude} / shimmer ${themeLoaded.theme.claudeShimmer}`);

  const discovery = discoverLocalT3Server({ argv: connectionArgv });
  console.log(`discovery     ${discovery.origin} (${discovery.source}, loopback=${discovery.isLoopback})`);
  if (discovery.runtime) {
    console.log(`runtime pid   ${discovery.runtime.pid} (serverVersion=${discovery.runtime.serverVersion ?? "unknown"})`);
  }

  const probed = await probeEnvironment({ argv: connectionArgv });
  console.log(`token         ok (${probed.tokenSource})`);
  console.log(`environment   ${probed.descriptor.environmentId} (${probed.descriptor.label})`);
  console.log(
    `protocol      v${probed.descriptor.orchestrationProtocolVersion ?? 1} / server ${probed.descriptor.serverVersion ?? "unknown"} (compatible)`,
  );

  const fetched = await fetchShellSnapshotOnce({ argv: connectionArgv });
  const summaries = extractThreadSummaries(fetched.snapshot);
  console.log(
    `live sync     ok (status=${fetched.status}, projects=${fetched.snapshot.projects.length}, threads=${summaries.length})`,
  );
  return 0;
}

export async function runList(connectionArgv: readonly string[], json: boolean): Promise<number> {
  const fetched = await fetchShellSnapshotOnce({ argv: connectionArgv });
  const rows = extractThreadSummaries(fetched.snapshot);
  if (json) {
    console.log(JSON.stringify(rows, null, 2));
    return 0;
  }
  if (rows.length === 0) {
    console.log("No threads found.");
    return 0;
  }
  console.log(`${"ID".padEnd(10)} ${"STATE".padEnd(10)} ${"PROVIDER".padEnd(16)} ${"PROJECT".padEnd(16)} TITLE`);
  for (const r of rows) {
    console.log(
      `${r.shortId.padEnd(10)} ${r.state.padEnd(10)} ${r.provider.padEnd(16)} ${r.project.padEnd(16)} ${r.title}`,
    );
  }
  return 0;
}
