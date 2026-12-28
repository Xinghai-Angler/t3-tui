import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveT3TuiConfigDir } from "./discovery.ts";

export interface T3TuiConfig {
  readonly defaultView: "hub" | "lastSession";
  readonly copyOnSelect: boolean;
  readonly theme?: string;
  readonly serverUrl?: string;
  readonly keybindings?: Readonly<Record<string, string>>;
}

const DEFAULT_CONFIG: T3TuiConfig = {
  defaultView: "hub",
  copyOnSelect: false,
};

const ALLOWED_KEYS = new Set(["defaultView", "copyOnSelect", "theme", "serverUrl", "keybindings"]);

export function getT3TuiConfigPath(env?: NodeJS.ProcessEnv, homeDir?: string): string {
  return join(resolveT3TuiConfigDir(env, homeDir), "config.json");
}

export function parseT3TuiConfig(rawJson: string, filePath: string): T3TuiConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`Failed to parse ${filePath}: ${(err as Error).message}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid config in ${filePath}: expected JSON object`);
  }
  const obj = parsed as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw new Error(`Unknown config field "${key}" in ${filePath}`);
    }
  }

  let defaultView: T3TuiConfig["defaultView"] = "hub";
  if (obj.defaultView !== undefined) {
    if (obj.defaultView !== "hub" && obj.defaultView !== "lastSession") {
      throw new Error(
        `Invalid config field "defaultView" in ${filePath}: expected "hub" or "lastSession"`,
      );
    }
    defaultView = obj.defaultView;
  }

  let copyOnSelect = false;
  if (obj.copyOnSelect !== undefined) {
    if (typeof obj.copyOnSelect !== "boolean") {
      throw new Error(`Invalid config field "copyOnSelect" in ${filePath}: expected boolean`);
    }
    copyOnSelect = obj.copyOnSelect;
  }

  let theme: string | undefined;
  if (obj.theme !== undefined) {
    if (typeof obj.theme !== "string" || obj.theme.trim().length === 0) {
      throw new Error(`Invalid config field "theme" in ${filePath}: expected non-empty string`);
    }
    theme = obj.theme.trim();
  }

  let serverUrl: string | undefined;
  if (obj.serverUrl !== undefined) {
    if (typeof obj.serverUrl !== "string" || obj.serverUrl.trim().length === 0) {
      throw new Error(`Invalid config field "serverUrl" in ${filePath}: expected non-empty string`);
    }
    try {
      new URL(obj.serverUrl.trim());
    } catch {
      throw new Error(`Invalid config field "serverUrl" in ${filePath}: "${obj.serverUrl}" is not a valid URL`);
    }
    serverUrl = obj.serverUrl.trim();
  }

  let keybindings: Record<string, string> | undefined;
  if (obj.keybindings !== undefined) {
    if (
      typeof obj.keybindings !== "object" ||
      obj.keybindings === null ||
      Array.isArray(obj.keybindings)
    ) {
      throw new Error(`Invalid config field "keybindings" in ${filePath}: expected object`);
    }
    keybindings = {};
    for (const [k, v] of Object.entries(obj.keybindings as Record<string, unknown>)) {
      if (typeof v !== "string" || v.trim().length === 0) {
        throw new Error(
          `Invalid config field "keybindings.${k}" in ${filePath}: expected non-empty string`,
        );
      }
      keybindings[k] = v.trim();
    }
  }

  return { defaultView, copyOnSelect, theme, serverUrl, keybindings };
}

export function loadT3TuiConfig(options?: {
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
}): { readonly config: T3TuiConfig; readonly path: string; readonly exists: boolean } {
  const path = getT3TuiConfigPath(options?.env, options?.homeDir);
  if (!existsSync(path)) {
    return { config: DEFAULT_CONFIG, path, exists: false };
  }
  return {
    config: parseT3TuiConfig(readFileSync(path, "utf8"), path),
    path,
    exists: true,
  };
}
