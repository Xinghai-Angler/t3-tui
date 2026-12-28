import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseT3cConfig } from "../src/platform/config.ts";

describe("config", () => {
  it("parses valid config", () => {
    const cfg = parseT3cConfig(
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

    const defaults = parseT3cConfig("{}", "/tmp/defaults.json");
    assert.equal(defaults.copyOnSelect, false);
  });

  it("rejects unknown fields with file path and key", () => {
    assert.throws(
      () => parseT3cConfig(JSON.stringify({ unknownKey: true }), "/tmp/config.json"),
      /Unknown config field "unknownKey" in \/tmp\/config\.json/,
    );
  });

  it("rejects invalid defaultView, copyOnSelect, and invalid serverUrl", () => {
    assert.throws(
      () => parseT3cConfig(JSON.stringify({ defaultView: "split" }), "/tmp/config.json"),
      /Invalid config field "defaultView"/,
    );
    assert.throws(
      () => parseT3cConfig(JSON.stringify({ copyOnSelect: "yes" }), "/tmp/config.json"),
      /Invalid config field "copyOnSelect"/,
    );
    assert.throws(
      () => parseT3cConfig(JSON.stringify({ serverUrl: "not-a-url" }), "/tmp/config.json"),
      /not a valid URL/,
    );
  });
});
