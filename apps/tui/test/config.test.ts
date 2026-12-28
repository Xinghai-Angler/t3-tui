import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchesInkKeybinding, parseKeybinding, parseT3TuiConfig } from "../src/platform/config.ts";

describe("config", () => {
  it("parses valid config", () => {
    const cfg = parseT3TuiConfig(
      JSON.stringify({
        defaultView: "lastSession",
        copyOnSelect: true,
        theme: "dark",
        serverUrl: "http://127.0.0.1:3773",
        keybindings: { hub: "F2" },
      }),
      "/tmp/config.json",
    );
    assert.equal(cfg.defaultView, "lastSession");
    assert.equal(cfg.copyOnSelect, true);
    assert.equal(cfg.theme, "dark");
    assert.equal(cfg.serverUrl, "http://127.0.0.1:3773");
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

  it("rejects invalid defaultView, copyOnSelect, and invalid serverUrl", () => {
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ defaultView: "split" }), "/tmp/config.json"),
      /Invalid config field "defaultView"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ copyOnSelect: "yes" }), "/tmp/config.json"),
      /Invalid config field "copyOnSelect"/,
    );
    assert.throws(
      () => parseT3TuiConfig(JSON.stringify({ serverUrl: "not-a-url" }), "/tmp/config.json"),
      /not a valid URL/,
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
});
