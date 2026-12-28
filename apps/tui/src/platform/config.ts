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

export type HudItemKey = "model" | "effort" | "context" | "branch";

export interface HudConfig {
  readonly enabled: boolean;
  readonly items: readonly HudItemKey[];
  readonly contextBarWidth: number;
  readonly showTokenCounts: boolean;
}

export const DEFAULT_HUD_CONFIG: HudConfig = {
  enabled: true,
  items: ["model", "effort", "context"],
  contextBarWidth: 10,
  showTokenCounts: true,
};

export interface T3TuiConfig {
  readonly defaultView: "hub" | "lastSession";
  readonly copyOnSelect: boolean;
  readonly theme?: string;
  readonly keybindings?: Readonly<Record<string, string>>;
  readonly hud: HudConfig;
  readonly aliases?: Readonly<Record<string, string>>;
}

const DEFAULT_CONFIG: T3TuiConfig = {
  defaultView: "hub",
  copyOnSelect: false,
  hud: DEFAULT_HUD_CONFIG,
};

const ALLOWED_KEYS = new Set(["defaultView", "copyOnSelect", "theme", "keybindings", "hud", "aliases"]);
const ALIAS_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const ALLOWED_KEYBINDING_ACTIONS = new Set(["hub"]);
const ALLOWED_HUD_KEYS = new Set(["enabled", "items", "contextBarWidth", "showTokenCounts"]);
const ALLOWED_HUD_ITEMS = new Set<string>(["model", "effort", "context", "branch"]);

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

function getT3TuiConfigPath(env?: NodeJS.ProcessEnv, homeDir?: string): string {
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

  let hud: HudConfig = DEFAULT_HUD_CONFIG;
  if (obj.hud !== undefined) {
    if (typeof obj.hud !== "object" || obj.hud === null || Array.isArray(obj.hud)) {
      throw new Error(`Invalid config field "hud" in ${filePath}: expected object`);
    }
    const hudObj = obj.hud as Record<string, unknown>;
    for (const k of Object.keys(hudObj)) {
      if (!ALLOWED_HUD_KEYS.has(k)) {
        throw new Error(`Unknown config field "hud.${k}" in ${filePath}`);
      }
    }
    let enabled = DEFAULT_HUD_CONFIG.enabled;
    if (hudObj.enabled !== undefined) {
      if (typeof hudObj.enabled !== "boolean") {
        throw new Error(`Invalid config field "hud.enabled" in ${filePath}: expected boolean`);
      }
      enabled = hudObj.enabled;
    }
    let items: readonly HudItemKey[] = DEFAULT_HUD_CONFIG.items;
    if (hudObj.items !== undefined) {
      if (!Array.isArray(hudObj.items)) {
        throw new Error(
          `Invalid config field "hud.items" in ${filePath}: expected array of ${[...ALLOWED_HUD_ITEMS].join("|")}`,
        );
      }
      const nextItems: HudItemKey[] = [];
      for (const entry of hudObj.items) {
        if (typeof entry !== "string" || !ALLOWED_HUD_ITEMS.has(entry)) {
          throw new Error(
            `Invalid config field "hud.items" in ${filePath}: unexpected item "${String(entry)}" (expected ${[...ALLOWED_HUD_ITEMS].join("|")})`,
          );
        }
        nextItems.push(entry as HudItemKey);
      }
      items = nextItems;
    }
    let contextBarWidth = DEFAULT_HUD_CONFIG.contextBarWidth;
    if (hudObj.contextBarWidth !== undefined) {
      if (
        typeof hudObj.contextBarWidth !== "number" ||
        !Number.isInteger(hudObj.contextBarWidth) ||
        hudObj.contextBarWidth < 0 ||
        hudObj.contextBarWidth > 20
      ) {
        throw new Error(
          `Invalid config field "hud.contextBarWidth" in ${filePath}: expected integer 0..20`,
        );
      }
      contextBarWidth = hudObj.contextBarWidth;
    }
    let showTokenCounts = DEFAULT_HUD_CONFIG.showTokenCounts;
    if (hudObj.showTokenCounts !== undefined) {
      if (typeof hudObj.showTokenCounts !== "boolean") {
        throw new Error(
          `Invalid config field "hud.showTokenCounts" in ${filePath}: expected boolean`,
        );
      }
      showTokenCounts = hudObj.showTokenCounts;
    }
    hud = { enabled, items, contextBarWidth, showTokenCounts };
  }

  let aliases: Record<string, string> | undefined;
  if (obj.aliases !== undefined) {
    if (typeof obj.aliases !== "object" || obj.aliases === null || Array.isArray(obj.aliases)) {
      throw new Error(`Invalid config field "aliases" in ${filePath}: expected object`);
    }
    aliases = {};
    const seenLower = new Set<string>();
    for (const [k, v] of Object.entries(obj.aliases as Record<string, unknown>)) {
      if (!ALIAS_KEY_RE.test(k)) {
        throw new Error(
          `Invalid config field "aliases.${k}" in ${filePath}: expected 1-32 alphanumeric/._- chars starting with alphanumeric`,
        );
      }
      const lower = k.toLowerCase();
      if (seenLower.has(lower)) {
        throw new Error(`Duplicate config field "aliases.${k}" in ${filePath}`);
      }
      seenLower.add(lower);
      if (typeof v !== "string" || v.trim().length === 0) {
        throw new Error(
          `Invalid config field "aliases.${k}" in ${filePath}: expected non-empty thread id or prefix`,
        );
      }
      aliases[k] = v.trim();
    }
  }

  return { defaultView, copyOnSelect, theme, keybindings, hud, aliases };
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
