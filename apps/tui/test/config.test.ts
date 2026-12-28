import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_HUD_CONFIG,
  matchesInkKeybinding,
  parseKeybinding,
  parseT3TuiConfig,
} from "../src/platform/config.ts";

describe("config", () => {
  it("parses valid config", () => {
    const cfg = parseT3TuiConfig(
      JSON.stringify({
        defaultView: "lastSession",
        copyOnSelect: true,
        theme: "dark",
        keybindings: { hub: "F2" },
      }),
      "/tmp/config.json",
    );
    assert.equal(cfg.defaultView, "lastSession");
    assert.equal(cfg.copyOnSelect, true);
    assert.equal(cfg.theme, "dark");
    assert.deepEqual(cfg.keybindings, { hub: "F2" });

    const defaults = parseT3TuiConfig("{}", "/tmp/defaults.json");
    assert.equal(defaults.copyOnSelect, false);
  });

  it("rejects unknown fields with file path and key", () => {
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ unknownKey: true }), "/tmp/config.json"),
      /Unknown config field "unknownKey" in \/tmp\/config\.json/,
    );
  });

  it("rejects invalid defaultView and copyOnSelect", () => {
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ defaultView: "split" }), "/tmp/config.json"),
      /Invalid config field "defaultView"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ copyOnSelect: "yes" }), "/tmp/config.json"),
      /Invalid config field "copyOnSelect"/,
    );
  });

  it("validates and normalizes keybindings.hub and rejects invalid entries", () => {
    assert.deepEqual(
      parseT3TuiConfig(JSON.stringify({ keybindings: { hub: "F2" } }), "/tmp/config.json").keybindings,
      { hub: "F2" },
    );
    assert.deepEqual(
      parseT3TuiConfig(JSON.stringify({ keybindings: { hub: "ctrl+]" } }), "/tmp/config.json").keybindings,
      { hub: "Ctrl+]" },
    );
    assert.deepEqual(
      parseT3TuiConfig(JSON.stringify({ keybindings: { hub: "alt+h" } }), "/tmp/config.json").keybindings,
      { hub: "Alt+h" },
    );

    const parsedBracket = parseKeybinding("ctrl+]");
    assert.equal(matchesInkKeybinding(parsedBracket, "]", { ctrl: true, meta: false }), true);
    assert.equal(matchesInkKeybinding(parsedBracket, "]", { ctrl: false, meta: false }), false);
    assert.equal(matchesInkKeybinding(parseKeybinding("F2"), "", { ctrl: false, meta: false }), false);

    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ keybindings: { unknown: "F2" } }), "/tmp/config.json"),
      /Unknown config field "keybindings\.unknown"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ keybindings: { hub: "Ctrl+" } }), "/tmp/config.json"),
      /Invalid config field "keybindings\.hub"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ keybindings: { hub: "F99" } }), "/tmp/config.json"),
      /Invalid config field "keybindings\.hub"/,
    );
  });

  it("validates hud configuration and applies defaults", () => {
    assert.deepEqual(parseT3TuiConfig("{}", "/tmp/config.json").hud, DEFAULT_HUD_CONFIG);
    assert.deepEqual(
      parseT3TuiConfig(
        JSON.stringify({
          hud: {
            enabled: false,
            items: ["model", "branch", "context"],
            contextBarWidth: 6,
            showTokenCounts: false,
          },
        }),
        "/tmp/config.json",
      ).hud,
      {
        enabled: false,
        items: ["model", "branch", "context"],
        contextBarWidth: 6,
        showTokenCounts: false,
      },
    );

    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ hud: { unknown: true } }), "/tmp/config.json"),
      /Unknown config field "hud\.unknown"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ hud: { items: ["model", "cost"] } }), "/tmp/config.json"),
      /Invalid config field "hud\.items"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ hud: { contextBarWidth: 25 } }), "/tmp/config.json"),
      /Invalid config field "hud\.contextBarWidth"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ hud: { contextBarWidth: -1 } }), "/tmp/config.json"),
      /Invalid config field "hud\.contextBarWidth"/,
    );
  });

  it("validates aliases and rejects invalid keys, duplicates, and empty values", () => {
    assert.deepEqual(
      parseT3TuiConfig(
        JSON.stringify({ aliases: { codex: " 86a68ea1 ", "agy.main": "82174b7e" } }),
        "/tmp/config.json",
      ).aliases,
      { codex: "86a68ea1", "agy.main": "82174b7e" },
    );

    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ aliases: ["codex"] }), "/tmp/config.json"),
      /Invalid config field "aliases"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ aliases: { "-bad": "86a68ea1" } }), "/tmp/config.json"),
      /Invalid config field "aliases\.-bad"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ aliases: { codex: "a", Codex: "b" } }), "/tmp/config.json"),
      /Duplicate config field "aliases\.Codex"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ aliases: { codex: "   " } }), "/tmp/config.json"),
      /Invalid config field "aliases\.codex"/,
    );
  });
});
