import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveT3TuiConfigDir } from "./discovery.ts";

export type ParsedKeybinding =
  | { readonly kind: "fn"; readonly fnKey: string; readonly label: string }
  | {
      readonly kind: "combo";
      readonly ctrl: boolean;
      readonly alt: boolean;
      readonly key: string;
      readonly label: string;
    };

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
const ALLOWED_KEYBINDING_ACTIONS = new Set(["hub"]);

export function parseKeybinding(spec: string, fieldPath = "keybinding", filePath?: string): ParsedKeybinding {
  const trimmed = spec.trim();
  const where = filePath ? `Invalid config field "${fieldPath}" in ${filePath}` : `Invalid keybinding "${spec}"`;
  const fnMatch = trimmed.match(/^f([1-9]|1[0-2])$/i);
  if (fnMatch) {
    return { kind: "fn", fnKey: `f${fnMatch[1]}`, label: `F${fnMatch[1]}` };
  }
  const parts = trimmed.split("+");
  if (parts.length < 2) {
    throw new Error(`${where}: expected F1-F12 or Ctrl/Alt+<key>`);
  }
  const keyPart = parts.pop()!;
  if (!/^[!-~]$/.test(keyPart)) {
    throw new Error(`${where}: expected F1-F12 or Ctrl/Alt+<key>`);
  }
  let ctrl = false;
  let alt = false;
  for (const mod of parts) {
    const lower = mod.toLowerCase();
    if (lower === "ctrl") ctrl = true;
    else if (lower === "alt" || lower === "meta") alt = true;
    else throw new Error(`${where}: expected F1-F12 or Ctrl/Alt+<key>`);
  }
  if (!ctrl && !alt) {
    throw new Error(`${where}: expected F1-F12 or Ctrl/Alt+<key>`);
  }
  const labels: string[] = [];
  if (ctrl) labels.push("Ctrl");
  if (alt) labels.push("Alt");
  labels.push(keyPart.toLowerCase());
  return {
    kind: "combo",
    ctrl,
    alt,
    key: keyPart.toLowerCase(),
    label: labels.join("+"),
  };
}

export function matchesInkKeybinding(
  binding: ParsedKeybinding | undefined,
  rawInput: string,
  key: { readonly ctrl?: boolean; readonly meta?: boolean },
): boolean {
  if (!binding || binding.kind !== "combo") return false;
  return (
    Boolean(key.ctrl) === binding.ctrl &&
    Boolean(key.meta) === binding.alt &&
    rawInput.toLowerCase() === binding.key
  );
}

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
      if (!ALLOWED_KEYBINDING_ACTIONS.has(k)) {
        throw new Error(`Unknown config field "keybindings.${k}" in ${filePath}`);
      }
      if (typeof v !== "string" || v.trim().length === 0) {
        throw new Error(
          `Invalid config field "keybindings.${k}" in ${filePath}: expected non-empty string`,
        );
      }
      keybindings[k] = parseKeybinding(v, `keybindings.${k}`, filePath).label;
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
