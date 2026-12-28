import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { discoverLocalT3Server, isLoopbackOrigin } from "../src/platform/discovery.ts";

describe("discovery", () => {
  it("prioritizes CLI --url over env and runtime file", () => {
    const home = mkdtempSync(join(tmpdir(), "t3c-disc-"));
    try {
      const result = discoverLocalT3Server({
        argv: ["--url", "http://127.0.0.1:4000/"],
        env: { T3_URL: "http://127.0.0.1:5000" },
        homeDir: home,
      });
      assert.equal(result.origin, "http://127.0.0.1:4000");
      assert.equal(result.wsBaseUrl, "ws://127.0.0.1:4000");
      assert.equal(result.source, "cli");
      assert.equal(result.isLoopback, true);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("discovers running server from ~/.t3/userdata/server-runtime.json", () => {
    const home = mkdtempSync(join(tmpdir(), "t3c-disc-"));
    try {
      const ud = join(home, ".t3", "userdata");
      mkdirSync(ud, { recursive: true });
      writeFileSync(
        join(ud, "server-runtime.json"),
        JSON.stringify({
          version: 1,
          pid: 12345,
          port: 3773,
          origin: "http://127.0.0.1:3773",
          startedAt: "2026-12-28T00:00:00Z",
          serverVersion: "0.1.18",
        }),
      );
      const result = discoverLocalT3Server({
        env: {},
        homeDir: home,
        isProcessAlive: (pid) => pid === 12345,
      });
      assert.equal(result.source, "runtime-file");
      assert.equal(result.origin, "http://127.0.0.1:3773");
      assert.equal(result.runtime?.serverVersion, "0.1.18");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("fails loudly when server-runtime.json points to a dead PID", () => {
    const home = mkdtempSync(join(tmpdir(), "t3c-disc-"));
    try {
      const ud = join(home, ".t3", "userdata");
      mkdirSync(ud, { recursive: true });
      writeFileSync(
        join(ud, "server-runtime.json"),
        JSON.stringify({
          version: 1,
          pid: 99999,
          port: 3773,
          origin: "http://127.0.0.1:3773",
          startedAt: "2026-12-28T00:00:00Z",
        }),
      );
      assert.throws(
        () =>
          discoverLocalT3Server({
            env: {},
            homeDir: home,
            isProcessAlive: () => false,
          }),
        /PID 99999 is not running/,
      );
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("correctly classifies loopback origins", () => {
    assert.equal(isLoopbackOrigin("http://127.0.0.1:3773"), true);
    assert.equal(isLoopbackOrigin("http://localhost:3773"), true);
    assert.equal(isLoopbackOrigin("http://[::1]:3773"), true);
    assert.equal(isLoopbackOrigin("https://example.com"), false);
  });
});
