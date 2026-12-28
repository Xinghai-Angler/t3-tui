import { loadT3TuiConfig } from "./platform/config.ts";
import { discoverLocalT3Server } from "./platform/discovery.ts";
import { projectSnapshotToHubRows } from "./state/hubProjection.ts";
import { fetchShellSnapshotOnce, probeEnvironment } from "./state/sessionClient.ts";
import { loadClaudeTheme } from "./ui/theme/claudeTheme.ts";

export interface ParsedCli {
  readonly command: "ui" | "continue" | "attach" | "new" | "doctor" | "list" | "help";
  readonly json: boolean;
  readonly target?: string;
  readonly connectionArgv: readonly string[];
}

export function parseArgs(argv: readonly string[]): ParsedCli {
  const connectionArgv: string[] = [];
  let json = false;
  let command: ParsedCli["command"] = "ui";
  let commandSet = false;
  let target: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === "-h" || arg === "--help") {
      return { command: "help", json: false, connectionArgv };
    }
    if (arg === "-c" || arg === "--continue") {
      if (commandSet) throw new Error(`Unexpected flag "${arg}" after "${command}".`);
      command = "continue";
      commandSet = true;
      continue;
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
      if (arg === "doctor" || arg === "list" || arg === "help" || arg === "attach" || arg === "new") {
        command = arg;
        commandSet = true;
        continue;
      }
      throw new Error(`Unknown command "${arg}". Run "t3-tui --help" for usage.`);
    }
    if ((command === "attach" || command === "new") && target === undefined) {
      target = arg;
      continue;
    }
    throw new Error(`Unexpected argument "${arg}". Run "t3-tui --help" for usage.`);
  }

  if (command === "attach" && !target) {
    throw new Error('Command "attach" requires a thread id prefix or title query.');
  }

  return { command, json, target, connectionArgv };
}

export function printHelp(): void {
  console.log(`t3-tui - Claude Code style dual-view TUI for T3 Code

Usage:
  t3-tui [options]               Open multi-session Hub view (default)
  t3-tui -c | --continue         Open the most recently updated thread directly
  t3-tui attach <id|query>       Open matching thread in Claude Code Session view
  t3-tui new [project]           Start directly in the New Thread modal
  t3-tui doctor [options]        Check Node, server discovery, token, protocol, and theme
  t3-tui list [--json] [options] List threads from the T3 server

Options:
  --url <origin>              T3 server URL (default: auto-discover server-runtime.json)
  --token <token>             Bearer token override
  --token-file <path>         Read bearer token from file
  --base-dir <dir>            T3 base directory (default: ~/.t3)
  -h, --help                  Show this help`);
}

export async function runDoctor(connectionArgv: readonly string[]): Promise<number> {
  const { config, path: configPath, exists: configExists } = loadT3TuiConfig();
  const themeLoaded = loadClaudeTheme({ overrideThemeName: config.theme });

  console.log(`node          ${process.version}`);
  console.log(`config        ${configPath} (${configExists ? "loaded" : "defaults"})`);
  console.log(`copyOnSelect  ${config.copyOnSelect}`);
  console.log(
    `hubKey        ${
      config.keybindings?.hub
        ? `${config.keybindings.hub} (+ F2 / Ctrl+g / /hub)`
        : "F2 / Ctrl+g / /hub (default)"
    }`,
  );
  console.log(
    `hud           ${
      config.hud.enabled
        ? `on (${config.hud.items.join(", ")} · bar=${config.hud.contextBarWidth})`
        : "off"
    }`,
  );
  console.log(
    `aliases       ${
      config.aliases && Object.keys(config.aliases).length > 0
        ? Object.entries(config.aliases)
            .map(([k, v]) => `${k}→${v}`)
            .join(", ")
        : "(none)"
    }`,
  );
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
  const rows = projectSnapshotToHubRows(fetched.snapshot);
  console.log(
    `live sync     ok (status=${fetched.status}, projects=${fetched.snapshot.projects.length}, threads=${rows.length})`,
  );
  return 0;
}

export async function runList(connectionArgv: readonly string[], json: boolean): Promise<number> {
  const fetched = await fetchShellSnapshotOnce({ argv: connectionArgv });
  const rows = projectSnapshotToHubRows(fetched.snapshot).map((r) => ({
    id: r.id,
    shortId: r.shortId,
    title: r.title,
    project: r.projectTitle,
    branch: r.branch,
    provider: r.providerInstanceId,
    model: r.model,
    state: r.state,
    pinned: r.pinned,
    archived: r.archived,
    updatedAt: r.updatedAtIso,
  }));
  if (json) {
    console.log(JSON.stringify(rows, null, 2));
    return 0;
  }
  if (rows.length === 0) {
    console.log("No threads found.");
    return 0;
  }
  console.log(`${"ID".padEnd(10)} ${"STATE".padEnd(10)} ${"PROVIDER".padEnd(20)} ${"PROJECT".padEnd(16)} TITLE`);
  for (const r of rows) {
    console.log(
      `${r.shortId.padEnd(10)} ${r.state.padEnd(10)} ${r.provider.padEnd(20)} ${r.project.padEnd(16)} ${r.title}`,
    );
  }
  return 0;
}
