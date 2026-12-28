#!/usr/bin/env node
import { render } from "ink";
import { parseArgs, printHelp, runDoctor, runList } from "./cli.ts";
import { loadT3TuiConfig } from "./platform/config.ts";
import { createMouseAwareStdin } from "./platform/mouseInput.ts";
import { createScreenSelectionController } from "./platform/screenSelection.ts";
import { projectSnapshotToHubRows } from "./state/hubProjection.ts";
import type { RouteState } from "./state/router.ts";
import { createT3AppClient, waitForShellSnapshot, type T3AppClient } from "./state/sessionClient.ts";
import { App } from "./ui/App.tsx";
import { loadClaudeTheme } from "./ui/theme/claudeTheme.ts";

async function resolveInitialRoute(
  parsed: ReturnType<typeof parseArgs>,
  defaultView: "hub" | "lastSession",
  client: T3AppClient,
): Promise<RouteState | undefined> {
  if (parsed.command === "attach" && parsed.target) {
    const fetched = await waitForShellSnapshot(client);
    const rows = projectSnapshotToHubRows(fetched.snapshot);
    const q = parsed.target.toLowerCase();
    const match =
      rows.find((r) => r.id.toLowerCase() === q) ??
      rows.find((r) => r.shortId.toLowerCase().startsWith(q) || r.id.toLowerCase().startsWith(q)) ??
      rows.find((r) => r.title.toLowerCase().includes(q));
    if (!match) {
      throw new Error(`No thread matched "${parsed.target}". Run "t3-tui list" to inspect available threads.`);
    }
    return { view: "session", threadId: match.id };
  }

  if (parsed.command === "continue" || (parsed.command === "ui" && defaultView === "lastSession")) {
    const fetched = await waitForShellSnapshot(client);
    const rows = projectSnapshotToHubRows(fetched.snapshot).filter((r) => !r.archived);
    if (rows[0]) {
      return { view: "session", threadId: rows[0].id };
    }
  }

  return undefined;
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.command === "help") {
    printHelp();
    return;
  }
  if (parsed.command === "doctor") {
    process.exitCode = await runDoctor(parsed.connectionArgv);
    return;
  }
  if (parsed.command === "list") {
    process.exitCode = await runList(parsed.connectionArgv, parsed.json);
    return;
  }

  const { config } = loadT3TuiConfig();
  const themeLoaded = loadClaudeTheme({ overrideThemeName: config.theme });
  const client = await createT3AppClient({ argv: parsed.connectionArgv });
  let initialRoute: RouteState | undefined;
  try {
    initialRoute = await resolveInitialRoute(parsed, config.defaultView, client);
  } catch (err) {
    await client.dispose();
    throw err;
  }
  const mouse = createMouseAwareStdin(process.stdin, process.stdout);
  const selection = createScreenSelectionController({
    stdout: process.stdout,
    mouseBus: mouse.mouseBus,
    copyOnSelect: config.copyOnSelect,
  });

  const instance = render(
    <App
      initialTheme={themeLoaded.theme}
      client={client}
      mouseBus={selection.uiMouseBus}
      specialKeyBus={mouse.specialKeyBus}
      selection={selection}
      hubKeybinding={config.keybindings?.hub}
      hudConfig={config.hud}
      aliases={config.aliases}
      initialRoute={initialRoute}
      initialNewThreadProject={parsed.command === "new" ? (parsed.target ?? "") : undefined}
    />,
    {
      stdout: selection.inkStdout,
      stdin: mouse.stdin as unknown as NodeJS.ReadStream,
      exitOnCtrlC: false,
      alternateScreen: true,
      incrementalRendering: true,
      kittyKeyboard: { mode: "auto", flags: ["disambiguateEscapeCodes"] },
    },
  );

  try {
    await instance.waitUntilExit();
  } finally {
    selection.dispose();
    mouse.dispose();
    await client.dispose();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`t3-tui: ${message}`);
  process.exit(1);
});
