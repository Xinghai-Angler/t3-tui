import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type ThemeBaseName =
  | "dark"
  | "light"
  | "dark-daltonized"
  | "light-daltonized"
  | "dark-ansi"
  | "light-ansi";

export const BUILTIN_THEME_NAMES: readonly ThemeBaseName[] = [
  "dark",
  "light",
  "dark-daltonized",
  "light-daltonized",
  "dark-ansi",
  "light-ansi",
];

export interface ClaudeThemeTokens {
  readonly name: string;
  readonly base: ThemeBaseName;
  readonly claude: string;
  readonly claudeShimmer: string;
  readonly permission: string;
  readonly suggestion: string;
  readonly inlineCode: string;
  readonly bashBorder: string;
  readonly userMessageBackground: string;
  // Undefined uses the terminal's own default foreground color, matching Claude Code.
  readonly text: string | undefined;
  readonly secondaryText: string;
  readonly secondaryBorder: string;
  readonly success: string;
  readonly error: string;
  readonly warning: string;
  readonly autoAccept: string;
  readonly planMode: string;
  readonly diffAdded: string;
  readonly diffRemoved: string;
  readonly diffAddedWord: string;
  readonly diffRemovedWord: string;
}

export type ThemeColorKey = Exclude<keyof ClaudeThemeTokens, "name" | "base">;

export const CLAUDE_GLYPHS = {
  prompt: "❯",
  bullet: "⏺",
  elbow: "⎿ ",
  rule: "─",
  topRule: "▔",
  dashedRule: "╌",
  check: "✔",
  pinned: "★",
  idle: "○",
  needsYou: "[!]",
  expanded: "▼",
  collapsed: "▸",
  spinnerFrames: ["·", "✢", "✶", "∗", "✻", "✽"] as const,
} as const;

export const CLAUDE_DARK_THEME: ClaudeThemeTokens = {
  name: "dark",
  base: "dark",
  claude: "#d77757", // rgb(215,119,87)
  claudeShimmer: "#eb9f7f", // rgb(235,159,127)
  permission: "#b1b9f9", // rgb(177,185,249)
  suggestion: "#b1b9f9", // rgb(177,185,249)
  inlineCode: "#b1b9f9", // rgb(177,185,249)
  bashBorder: "#fd5db1", // rgb(253,93,177)
  userMessageBackground: "#373737", // rgb(55,55,55)
  text: undefined,
  secondaryText: "#999999", // rgb(153,153,153)
  secondaryBorder: "#888888", // rgb(136,136,136)
  success: "#4eba65", // rgb(78,186,101)
  error: "#ff6b80", // rgb(255,107,128)
  warning: "#ffc107", // rgb(255,193,7)
  autoAccept: "#af87ff", // rgb(175,135,255)
  planMode: "#48968c", // rgb(72,150,140)
  diffAdded: "#225c2b", // rgb(34,92,43)
  diffRemoved: "#7a2936", // rgb(122,41,54)
  diffAddedWord: "#38a660", // rgb(56,166,96)
  diffRemovedWord: "#b3596b", // rgb(179,89,107)
};

const CLAUDE_LIGHT_THEME: ClaudeThemeTokens = {
  name: "light",
  base: "light",
  claude: "#d77757",
  claudeShimmer: "#c05a3a",
  permission: "#5769f7",
  suggestion: "#5769f7",
  inlineCode: "#5769f7",
  bashBorder: "#ff0087",
  userMessageBackground: "#f0f0f0",
  text: undefined,
  secondaryText: "#666666",
  secondaryBorder: "#999999",
  success: "#2c7a39",
  error: "#ab2b3f",
  warning: "#966c1e",
  autoAccept: "#8700ff",
  planMode: "#006666",
  diffAdded: "#e6ffec",
  diffRemoved: "#ffebe9",
  diffAddedWord: "#abf2bc",
  diffRemovedWord: "#ffcecb",
};

const CLAUDE_DARK_DALTONIZED_THEME: ClaudeThemeTokens = {
  name: "dark-daltonized",
  base: "dark-daltonized",
  claude: "#ff9933",
  claudeShimmer: "#ffb866",
  permission: "#99ccff",
  suggestion: "#99ccff",
  inlineCode: "#99ccff",
  bashBorder: "#fd5db1",
  userMessageBackground: "#373737",
  text: undefined,
  secondaryText: "#999999",
  secondaryBorder: "#888888",
  success: "#3399ff",
  error: "#ff6666",
  warning: "#ffcc00",
  autoAccept: "#af87ff",
  planMode: "#66cccc",
  diffAdded: "#004466",
  diffRemoved: "#4a221b",
  diffAddedWord: "#0077aa",
  diffRemovedWord: "#b3596b",
};

const CLAUDE_LIGHT_DALTONIZED_THEME: ClaudeThemeTokens = {
  name: "light-daltonized",
  base: "light-daltonized",
  claude: "#cc6600",
  claudeShimmer: "#e68a00",
  permission: "#0066cc",
  suggestion: "#0066cc",
  inlineCode: "#0066cc",
  bashBorder: "#cc0077",
  userMessageBackground: "#f0f0f0",
  text: undefined,
  secondaryText: "#666666",
  secondaryBorder: "#999999",
  success: "#006699",
  error: "#cc3333",
  warning: "#996600",
  autoAccept: "#7733cc",
  planMode: "#007777",
  diffAdded: "#d1ecf1",
  diffRemoved: "#ffe6e6",
  diffAddedWord: "#a6dcef",
  diffRemovedWord: "#ffcccc",
};

const CLAUDE_DARK_ANSI_THEME: ClaudeThemeTokens = {
  name: "dark-ansi",
  base: "dark-ansi",
  claude: "yellow",
  claudeShimmer: "yellowBright",
  permission: "cyan",
  suggestion: "cyan",
  inlineCode: "cyan",
  bashBorder: "magentaBright",
  userMessageBackground: "blackBright",
  text: undefined,
  secondaryText: "gray",
  secondaryBorder: "gray",
  success: "green",
  error: "red",
  warning: "yellow",
  autoAccept: "magentaBright",
  planMode: "cyan",
  diffAdded: "green",
  diffRemoved: "red",
  diffAddedWord: "greenBright",
  diffRemovedWord: "redBright",
};

const CLAUDE_LIGHT_ANSI_THEME: ClaudeThemeTokens = {
  name: "light-ansi",
  base: "light-ansi",
  claude: "red",
  claudeShimmer: "yellow",
  permission: "blue",
  suggestion: "blue",
  inlineCode: "blue",
  bashBorder: "magenta",
  userMessageBackground: "white",
  text: undefined,
  secondaryText: "gray",
  secondaryBorder: "gray",
  success: "green",
  error: "red",
  warning: "yellow",
  autoAccept: "magenta",
  planMode: "cyan",
  diffAdded: "green",
  diffRemoved: "red",
  diffAddedWord: "greenBright",
  diffRemovedWord: "redBright",
};

export const BUILTIN_THEMES: Readonly<Record<ThemeBaseName, ClaudeThemeTokens>> = {
  dark: CLAUDE_DARK_THEME,
  light: CLAUDE_LIGHT_THEME,
  "dark-daltonized": CLAUDE_DARK_DALTONIZED_THEME,
  "light-daltonized": CLAUDE_LIGHT_DALTONIZED_THEME,
  "dark-ansi": CLAUDE_DARK_ANSI_THEME,
  "light-ansi": CLAUDE_LIGHT_ANSI_THEME,
};

const VALID_COLOR_KEYS = new Set<ThemeColorKey>([
  "claude",
  "claudeShimmer",
  "permission",
  "suggestion",
  "inlineCode",
  "bashBorder",
  "userMessageBackground",
  "text",
  "secondaryText",
  "secondaryBorder",
  "success",
  "error",
  "warning",
  "autoAccept",
  "planMode",
  "diffAdded",
  "diffRemoved",
  "diffAddedWord",
  "diffRemovedWord",
]);

const VALID_CUSTOM_THEME_KEYS = new Set(["$schema", "name", "base", "overrides"]);
const VALID_BASE_SET = new Set<string>(BUILTIN_THEME_NAMES);

export function isValidBaseTheme(name: unknown): name is ThemeBaseName {
  return typeof name === "string" && VALID_BASE_SET.has(name);
}

function normalizeColorValue(value: unknown, fieldPath: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Invalid theme color at ${fieldPath}: expected non-empty string`);
  }
  const trimmed = value.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const rgbMatch = trimmed.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r > 255 || g > 255 || b > 255) {
      throw new Error(`Invalid RGB value at ${fieldPath}: components must be 0..255`);
    }
    return `rgb(${r},${g},${b})`;
  }
  if (/^[a-zA-Z]+$/.test(trimmed)) {
    return trimmed;
  }
  throw new Error(
    `Invalid theme color at ${fieldPath}: "${trimmed}" (expected #rrggbb, #rgb, rgb(r,g,b), or ANSI color name)`,
  );
}

export function parseCustomThemeJson(rawJson: string, filePath: string): ClaudeThemeTokens {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`Failed to parse custom theme ${filePath}: ${(err as Error).message}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid custom theme ${filePath}: expected JSON object`);
  }
  const obj = parsed as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!VALID_CUSTOM_THEME_KEYS.has(key)) {
      throw new Error(`Unknown field "${key}" in custom theme ${filePath}`);
    }
  }
  const base = obj.base;
  if (!isValidBaseTheme(base)) {
    throw new Error(
      `Invalid field "base" in custom theme ${filePath}: expected one of ${BUILTIN_THEME_NAMES.join(", ")}`,
    );
  }
  const name = obj.name !== undefined ? String(obj.name) : base;
  if (obj.name !== undefined && typeof obj.name !== "string") {
    throw new Error(`Invalid field "name" in custom theme ${filePath}: expected string`);
  }
  const merged: Record<string, string | undefined> = { ...BUILTIN_THEMES[base], name, base };
  if (obj.overrides !== undefined) {
    if (
      typeof obj.overrides !== "object" ||
      obj.overrides === null ||
      Array.isArray(obj.overrides)
    ) {
      throw new Error(`Invalid field "overrides" in custom theme ${filePath}: expected object`);
    }
    for (const [key, val] of Object.entries(obj.overrides as Record<string, unknown>)) {
      if (!VALID_COLOR_KEYS.has(key as ThemeColorKey)) {
        throw new Error(`Unknown override token "overrides.${key}" in custom theme ${filePath}`);
      }
      merged[key] = normalizeColorValue(val, `${filePath}:overrides.${key}`);
    }
  }
  return merged as unknown as ClaudeThemeTokens;
}

export interface LoadedThemeResult {
  readonly theme: ClaudeThemeTokens;
  readonly source: string;
  readonly configuredName: string;
}

export function loadClaudeTheme(options?: {
  readonly homeDir?: string;
  readonly overrideThemeName?: string;
}): LoadedThemeResult {
  const home = options?.homeDir ?? homedir();
  const settingsPath = join(home, ".claude", "settings.json");

  let configuredName = options?.overrideThemeName?.trim();
  let source = "builtin:dark";

  if (!configuredName && existsSync(settingsPath)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(settingsPath, "utf8"));
    } catch (err) {
      throw new Error(`Failed to parse ${settingsPath}: ${(err as Error).message}`);
    }
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      const themeField = (parsed as Record<string, unknown>).theme;
      if (typeof themeField === "string" && themeField.trim().length > 0) {
        configuredName = themeField.trim();
        source = settingsPath;
      }
    }
  }

  if (!configuredName) {
    return { theme: CLAUDE_DARK_THEME, source, configuredName: "dark" };
  }

  if (configuredName.startsWith("custom:")) {
    const slug = configuredName.slice("custom:".length).trim();
    if (!slug || slug.includes("/") || slug.includes("..")) {
      throw new Error(`Invalid custom theme slug "${configuredName}" from ${source}`);
    }
    const themeFile = join(home, ".claude", "themes", `${slug}.json`);
    if (!existsSync(themeFile)) {
      throw new Error(`Custom theme file not found: ${themeFile}`);
    }
    return {
      theme: parseCustomThemeJson(readFileSync(themeFile, "utf8"), themeFile),
      source: themeFile,
      configuredName,
    };
  }

  if (isValidBaseTheme(configuredName)) {
    return {
      theme: BUILTIN_THEMES[configuredName],
      source: source === "builtin:dark" ? `builtin:${configuredName}` : source,
      configuredName,
    };
  }

  const customPath = join(home, ".claude", "themes", `${configuredName}.json`);
  if (existsSync(customPath)) {
    return {
      theme: parseCustomThemeJson(readFileSync(customPath, "utf8"), customPath),
      source: customPath,
      configuredName,
    };
  }

  if (configuredName.startsWith("light")) {
    return {
      theme: CLAUDE_LIGHT_THEME,
      source: `${source} (mapped to light)`,
      configuredName,
    };
  }

  return {
    theme: CLAUDE_DARK_THEME,
    source: `${source} (mapped to dark)`,
    configuredName,
  };
}

export function getShimmerFrame(tick: number): string {
  const frames = CLAUDE_GLYPHS.spinnerFrames;
  return frames[Math.abs(tick) % frames.length] ?? "·";
}

export function horizontalRule(width: number): string {
  return CLAUDE_GLYPHS.rule.repeat(Math.max(1, width));
}

export function topRule(width: number): string {
  return CLAUDE_GLYPHS.topRule.repeat(Math.max(1, width));
}

export function dashedRule(width: number): string {
  return CLAUDE_GLYPHS.dashedRule.repeat(Math.max(1, width));
}
