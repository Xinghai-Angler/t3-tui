import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractFunctionKeys, extractSgrMouseEvents } from "../src/platform/mouseInput.ts";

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

  it("normalizes Kitty numpad printable keys, modifiers, and release events", () => {
    const plain = [
      "\x1b[57399u",
      "\x1b[57400u",
      "\x1b[57401u",
      "\x1b[57402u",
      "\x1b[57403u",
      "\x1b[57404u",
      "\x1b[57405u",
      "\x1b[57406u",
      "\x1b[57407u",
      "\x1b[57408u",
      "\x1b[57409u",
      "\x1b[57410u",
      "\x1b[57411u",
      "\x1b[57412u",
      "\x1b[57413u",
      "\x1b[57415u",
      "\x1b[57416u",
    ].join("");
    assert.equal(extractSgrMouseEvents(plain).passthrough, "0123456789./*-+=,");
    assert.equal(extractSgrMouseEvents("\x1b[57400;129u").passthrough, "1");
    assert.equal(extractSgrMouseEvents("\x1b[57400;193u").passthrough, "1");
    assert.equal(extractSgrMouseEvents("\x1b[57400::49;129u").passthrough, "1");
    assert.equal(extractSgrMouseEvents("\x1b[57400;129:3u").passthrough, "");
    assert.equal(extractSgrMouseEvents("\x1b[57400;5u").passthrough, "\x1b[49;5u");

    assert.equal(extractSgrMouseEvents("\x1b[57414u").passthrough, "\r");
    assert.equal(extractSgrMouseEvents("\x1b[57414;129u").passthrough, "\r");
    assert.equal(extractSgrMouseEvents("\x1b[57414;2u").passthrough, "\x1b[13;2u");
    assert.equal(extractSgrMouseEvents("\x1b[57414;130u").passthrough, "\x1b[13;2u");
    assert.equal(extractSgrMouseEvents("\x1b[57414;3u").passthrough, "\x1b[13;3u");
    assert.equal(extractSgrMouseEvents("\x1b[27;2;57414~").passthrough, "\x1b[13;2u");
  });

  it("buffers split Kitty numpad chunks and normalizes SS3 application keypad", () => {
    const p1 = extractSgrMouseEvents("a\x1b[5740");
    assert.equal(p1.passthrough, "a");
    assert.equal(p1.pending, "\x1b[5740");
    const p2 = extractSgrMouseEvents(p1.pending + "0;129ub");
    assert.equal(p2.passthrough, "1b");
    assert.equal(p2.pending, "");

    const ss3 = "\x1bOp\x1bOq\x1bOr\x1bOs\x1bOt\x1bOu\x1bOv\x1bOw\x1bOx\x1bOy\x1bOn\x1bOo\x1bOj\x1bOm\x1bOk\x1bOl\x1bOX\x1bOM";
    assert.equal(extractSgrMouseEvents(ss3).passthrough, "0123456789./*-+,=\r");

    for (const keep of ["\x1bOA", "\x1bOB", "\x1bOC", "\x1bOD", "\x1bOP", "\x1bOQ", "\x1bOR", "\x1bOS"]) {
      assert.equal(extractSgrMouseEvents(keep).passthrough, keep);
    }
  });

  it("extracts F1-F12 function keys while ignoring key release events", () => {
    assert.deepEqual(extractFunctionKeys("\x1bOQ"), ["f2"]);
    assert.deepEqual(extractFunctionKeys("\x1b[12~"), ["f2"]);
    assert.deepEqual(extractFunctionKeys("\x1b[1;1Q"), ["f2"]);
    assert.deepEqual(extractFunctionKeys("\x1b[[B"), ["f2"]);
    assert.deepEqual(extractFunctionKeys("\x1b[15~"), ["f5"]);
    assert.deepEqual(extractFunctionKeys("\x1b[12;1:3~"), []);
    assert.deepEqual(extractFunctionKeys("\x1b[1;2Q"), []);
    assert.deepEqual(extractFunctionKeys("\x1b[1;129Q"), ["f2"]);
  });
});
