import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import stringWidth from "string-width";
import {
  BUILTIN_THEME_NAMES,
  BUILTIN_THEMES,
  CLAUDE_DARK_THEME,
  CLAUDE_GLYPHS,
  getShimmerFrame,
  loadClaudeTheme,
  parseCustomThemeJson,
} from "../src/ui/theme/claudeTheme.ts";

describe("claudeTheme", () => {
  it("matches exact Claude Code built-in dark theme tokens and glyphs", () => {
    assert.equal(CLAUDE_DARK_THEME.claude, "#d77757");
    assert.equal(CLAUDE_DARK_THEME.text, undefined);
    assert.deepEqual(BUILTIN_THEME_NAMES, [
      "dark",
      "light",
      "dark-daltonized",
      "light-daltonized",
      "dark-ansi",
      "light-ansi",
    ]);
    for (const name of BUILTIN_THEME_NAMES) {
      assert.equal(BUILTIN_THEMES[name].text, undefined);
      assert.equal(BUILTIN_THEMES[name].base, name);
    }
    assert.equal(CLAUDE_DARK_THEME.claudeShimmer, "#eb9f7f");
    assert.equal(CLAUDE_DARK_THEME.permission, "#b1b9f9");
    assert.equal(CLAUDE_DARK_THEME.inlineCode, "#b1b9f9");
    assert.equal(CLAUDE_DARK_THEME.bashBorder, "#fd5db1");
    assert.equal(CLAUDE_DARK_THEME.userMessageBackground, "#373737");
    assert.equal(CLAUDE_DARK_THEME.secondaryText, "#999999");
    assert.equal(CLAUDE_DARK_THEME.diffAdded, "#225c2b");
    assert.equal(CLAUDE_DARK_THEME.diffRemoved, "#7a2936");
    assert.equal(CLAUDE_GLYPHS.prompt, "❯");
    assert.equal(CLAUDE_GLYPHS.bullet, "⏺");
    assert.equal(CLAUDE_GLYPHS.elbow, "⎿ ");
    assert.deepEqual(CLAUDE_GLYPHS.spinnerFrames, ["·", "✢", "✶", "∗", "✻", "✽"]);
    for (const frame of CLAUDE_GLYPHS.spinnerFrames) {
      assert.equal(stringWidth(frame), 1);
    }
    assert.equal(getShimmerFrame(0), "·");
  });

  it("parses valid sparse custom theme overrides", () => {
    const theme = parseCustomThemeJson(
      JSON.stringify({
        name: "My Dark",
        base: "dark",
        overrides: {
          claude: "rgb(215, 119, 87)",
          permission: "#AABBCC",
        },
      }),
      "/tmp/custom.json",
    );
    assert.equal(theme.name, "My Dark");
    assert.equal(theme.base, "dark");
    assert.equal(theme.claude, "rgb(215,119,87)");
    assert.equal(theme.permission, "#aabbcc");
    assert.equal(theme.diffAdded, "#225c2b");
  });

  it("rejects unknown fields and invalid color values", () => {
    assert.throws(
      () => parseCustomThemeJson(JSON.stringify({ base: "dark", bogus: 1 }), "/tmp/bad.json"),
      /Unknown field "bogus"/,
    );
    assert.throws(
      () =>
        parseCustomThemeJson(
          JSON.stringify({ base: "dark", overrides: { nonexistent: "#112233" } }),
          "/tmp/bad2.json",
        ),
      /Unknown override token/,
    );
    assert.throws(
      () =>
        parseCustomThemeJson(
          JSON.stringify({ base: "dark", overrides: { claude: "rgb(300,0,0)" } }),
          "/tmp/bad3.json",
        ),
      /components must be 0\.\.255/,
    );
  });

  it("loads theme preference from ~/.claude/settings.json and custom theme file", () => {
    const home = mkdtempSync(join(tmpdir(), "t3c-theme-"));
    try {
      mkdirSync(join(home, ".claude", "themes"), { recursive: true });
      writeFileSync(
        join(home, ".claude", "settings.json"),
        JSON.stringify({ theme: "custom:warm" }),
      );
      writeFileSync(
        join(home, ".claude", "themes", "warm.json"),
        JSON.stringify({ name: "Warm", base: "dark", overrides: { claude: "#e08060" } }),
      );
      const loaded = loadClaudeTheme({ homeDir: home });
      assert.equal(loaded.theme.name, "Warm");
      assert.equal(loaded.theme.claude, "#e08060");
      assert.equal(loaded.configuredName, "custom:warm");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
