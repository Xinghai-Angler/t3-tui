import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractSgrMouseEvents } from "../src/platform/mouseInput.ts";

describe("mouseInput", () => {
  it("parses SGR wheel, press, drag, and release events", () => {
    const input =
      "a\x1b[<64;40;15M\x1b[<65;40;15M\x1b[<0;12;8M\x1b[<32;18;9M\x1b[<0;18;9m\x1b[<2;10;5Mb";
    const parsed = extractSgrMouseEvents(input);
    assert.equal(parsed.passthrough, "ab");
    assert.equal(parsed.pending, "");
    assert.deepEqual(parsed.events, [
      { kind: "wheel", direction: "up", col: 40, row: 15 },
      { kind: "wheel", direction: "down", col: 40, row: 15 },
      { kind: "press", button: "left", col: 12, row: 8 },
      { kind: "drag", button: "left", col: 18, row: 9 },
      { kind: "release", button: "left", col: 18, row: 9 },
      { kind: "press", button: "right", col: 10, row: 5 },
    ]);
  });

  it("buffers only incomplete SGR mouse tails across split chunks", () => {
    const part1 = extractSgrMouseEvents("hi\x1b[<64;10");
    assert.equal(part1.passthrough, "hi");
    assert.equal(part1.pending, "\x1b[<64;10");
    assert.deepEqual(part1.events, []);

    const part2 = extractSgrMouseEvents(part1.pending + ";20M!");
    assert.equal(part2.passthrough, "!");
    assert.equal(part2.pending, "");
    assert.deepEqual(part2.events, [{ kind: "wheel", direction: "up", col: 10, row: 20 }]);
  });

  it("passes bare Esc, arrow keys, CJK text, and bracketed paste through immediately", () => {
    for (const seq of ["\x1b", "\x1b[A", "\x1b[5~", "你好世界", "\x1b[200~line1\nline2\x1b[201~"]) {
      const res = extractSgrMouseEvents(seq);
      assert.equal(res.passthrough, seq);
      assert.equal(res.pending, "");
      assert.deepEqual(res.events, []);
    }
  });

  it("normalizes xterm modifyOtherKeys Enter sequences to Kitty CSI u across chunks", () => {
    assert.equal(extractSgrMouseEvents("\x1b[27;2;13~").passthrough, "\x1b[13;2u");
    assert.equal(extractSgrMouseEvents("\x1b[27;3;13~").passthrough, "\x1b[13;3u");

    const p1 = extractSgrMouseEvents("x\x1b[27;2;");
    assert.equal(p1.passthrough, "x");
    assert.equal(p1.pending, "\x1b[27;2;");

    const p2 = extractSgrMouseEvents(p1.pending + "13~y");
    assert.equal(p2.passthrough, "\x1b[13;2uy");
    assert.equal(p2.pending, "");
  });
});
