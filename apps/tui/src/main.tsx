#!/usr/bin/env node
import { render } from "ink";
import { parseArgs, printHelp, runDoctor, runList } from "./cli.ts";
import { loadT3cConfig } from "./platform/config.ts";
import { createLiveShellSession } from "./state/sessionClient.ts";
import { App } from "./ui/App.tsx";
import { loadClaudeTheme } from "./ui/theme/claudeTheme.ts";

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

  const { config } = loadT3cConfig();
  const themeLoaded = loadClaudeTheme({ overrideThemeName: config.theme });
  const session = await createLiveShellSession({ argv: parsed.connectionArgv });

  const instance = render(
    <App theme={themeLoaded.theme} themeSource={themeLoaded.source} session={session} />,
    {
      alternateScreen: true,
      incrementalRendering: true,
    },
  );

  try {
    await instance.waitUntilExit();
  } finally {
    await session.dispose();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`t3c: ${message}`);
  process.exit(1);
});
