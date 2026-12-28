import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  getLocalSessionPath,
  issueLocalSessionToken,
  verifyLocalSessionToken,
  writeFileAtomically,
} from "../src/platform/auth.ts";
import type { LocalT3ServerDiscovery } from "../src/platform/discovery.ts";

describe("auth", () => {
  it("refuses to auto-issue or reuse a local session token for non-loopback origins", () => {
    const remote: LocalT3ServerDiscovery = {
      origin: "https://example.com",
      httpBaseUrl: "https://example.com",
      wsBaseUrl: "wss://example.com",
      source: "cli",
      baseDir: "/tmp",
      isLoopback: false,
    };
    assert.throws(
      () => issueLocalSessionToken(remote),
      /Refusing to auto-issue or reuse a local session token/,
    );
  });

  it("writes session cache atomically with 0600 permissions and reuses it on loopback", () => {
    const home = mkdtempSync(join(tmpdir(), "t3-tui-auth-"));
    try {
      const sessionPath = getLocalSessionPath({}, home);
      writeFileAtomically(
        sessionPath,
        JSON.stringify({
          origin: "http://127.0.0.1:3773",
          token: "cached-token-123",
          issuedAt: "2026-12-28T00:00:00.000Z",
        }),
        0o600,
      );
      const mode = statSync(sessionPath).mode & 0o777;
      assert.equal(mode, 0o600);

      const res = issueLocalSessionToken(
        {
          origin: "http://127.0.0.1:3773",
          httpBaseUrl: "http://127.0.0.1:3773",
          wsBaseUrl: "ws://127.0.0.1:3773",
          source: "runtime-file",
          baseDir: join(home, ".t3"),
          isLoopback: true,
        },
        { env: {}, homeDir: home },
      );
      assert.equal(res.token, "cached-token-123");
      assert.equal(res.source, "cache");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("verifies cached local session token against /api/auth/session", async () => {
    const mkFetch = (status: number, body: unknown): typeof fetch =>
      (async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch;

    assert.equal(
      await verifyLocalSessionToken("http://127.0.0.1:3773", "tok", mkFetch(200, { authenticated: true })),
      true,
    );
    assert.equal(
      await verifyLocalSessionToken("http://127.0.0.1:3773", "tok", mkFetch(200, { authenticated: false })),
      false,
    );
    assert.equal(
      await verifyLocalSessionToken("http://127.0.0.1:3773", "tok", mkFetch(401, {})),
      false,
    );
    assert.equal(
      await verifyLocalSessionToken("http://127.0.0.1:3773", "tok", mkFetch(404, {})),
      true,
    );
  });
});
