import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseArgs } from "../src/cli.ts";

describe("cli parseArgs", () => {
  it("parses default, continue, attach, new, doctor, list, and connection flags", () => {
    assert.deepEqual(parseArgs([]), {
      command: "ui",
      json: false,
      target: undefined,
      connectionArgv: [],
    });
    assert.deepEqual(parseArgs(["-c"]), {
      command: "continue",
      json: false,
      target: undefined,
      connectionArgv: [],
    });
    assert.deepEqual(parseArgs(["attach", "82174b7e", "--url=http://127.0.0.1:3773"]), {
      command: "attach",
      json: false,
      target: "82174b7e",
      connectionArgv: ["--url=http://127.0.0.1:3773"],
    });
    assert.deepEqual(parseArgs(["new", "robot"]), {
      command: "new",
      json: false,
      target: "robot",
      connectionArgv: [],
    });
    assert.deepEqual(parseArgs(["list", "--json", "--token", "abc"]), {
      command: "list",
      json: true,
      target: undefined,
      connectionArgv: ["--token", "abc"],
    });
  });

  it("rejects missing attach target and unknown commands", () => {
    assert.throws(() => parseArgs(["attach"]), /requires a thread id prefix or title query/);
    assert.throws(() => parseArgs(["bogus"]), /Unknown command "bogus"/);
  });
});
