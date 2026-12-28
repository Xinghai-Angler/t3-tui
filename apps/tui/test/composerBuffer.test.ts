import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyTriggerReplacement,
  commitComposer,
  createComposerState,
  deleteBackward,
  deleteForward,
  deleteWordBackward,
  detectActiveTrigger,
  extractBracketedPaste,
  insertText,
  killToLineEnd,
  killToLineStart,
  matchSlashCommands,
  moveDownOrHistory,
  moveLeft,
  moveLineEnd,
  moveLineStart,
  moveRight,
  moveUpOrHistory,
  recallQueuedText,
  resolveSlashCommand,
} from "../src/state/composerBuffer.ts";

describe("composerBuffer", () => {
  it("handles CJK wide characters and multiline display-width cursor navigation", () => {
    let st = createComposerState("你好世界\nabcdefgh");
    assert.equal(st.cursor, "你好世界\nabcdefgh".length);
    st = moveUpOrHistory(st);
    // Line 2 colWidth 8 maps cleanly to end of "你好世界" (width 8).
    assert.equal(st.cursor, "你好世界".length);

    st = moveLineStart(st);
    assert.equal(st.cursor, 0);
    st = moveRight(st);
    assert.equal(st.cursor, 1);
    st = moveDownOrHistory(st);
    // Width of "你" is 2 -> lands at "ab" (offset after "你好世界\n" + 2).
    assert.equal(st.text.slice(0, st.cursor), "你好世界\nab");

    st = moveLeft(st);
    st = deleteForward(st);
    assert.equal(st.text, "你好世界\nacdefgh");
    st = deleteBackward(st);
    assert.equal(st.text, "你好世界\ncdefgh");
    st = moveLineEnd(st);
    st = killToLineStart(st);
    assert.equal(st.text, "你好世界\n");
    st = insertText(st, "hello world");
    st = deleteWordBackward(st);
    assert.equal(st.text, "你好世界\nhello ");
    st = moveLineStart(st);
    st = killToLineEnd(st);
    assert.equal(st.text, "你好世界\n");
  });

  it("navigates history while stashing live draft", () => {
    let st = createComposerState("draft");
    const c1 = commitComposer(createComposerState("first"));
    const c2 = commitComposer(insertText(c1.nextState, "second"));
    st = { ...c2.nextState, text: "draft", cursor: 5 };

    st = moveUpOrHistory(st);
    assert.equal(st.text, "second");
    st = moveUpOrHistory(st);
    assert.equal(st.text, "first");
    st = moveDownOrHistory(st);
    assert.equal(st.text, "second");
    st = moveDownOrHistory(st);
    assert.equal(st.text, "draft");
  });

  it("detects slash commands, @file mentions, and bracketed paste", () => {
    const slashTrig = detectActiveTrigger("/hu", 3);
    assert.deepEqual(slashTrig, { kind: "slash", query: "hu", start: 0, end: 3 });
    assert.deepEqual(matchSlashCommands("hu").map((c) => c.name), ["/hub"]);
    assert.deepEqual(matchSlashCommands("d").map((c) => c.name), ["/diff", "/hub", "/model", "/mode"]);
    assert.deepEqual(matchSlashCommands("di").map((c) => c.name), ["/diff"]);
    assert.deepEqual(matchSlashCommands("mo").map((c) => c.name), ["/model", "/mode"]);
    assert.deepEqual(resolveSlashCommand("/threads"), { canonical: "/hub", args: "" });
    assert.deepEqual(resolveSlashCommand("/list"), { canonical: "/hub", args: "" });
    assert.equal(resolveSlashCommand("/unknown"), null);

    const fileTrig = detectActiveTrigger("check @src/ui", 13);
    assert.deepEqual(fileTrig, { kind: "file", query: "src/ui", start: 6, end: 13 });
    const replaced = applyTriggerReplacement(
      createComposerState("check @src/ui"),
      fileTrig!,
      "@src/ui/App.tsx ",
    );
    assert.equal(replaced.text, "check @src/ui/App.tsx ");

    assert.deepEqual(extractBracketedPaste("\x1b[200~line1\nline2\x1b[201~"), {
      pasted: true,
      content: "line1\nline2",
    });
    assert.deepEqual(extractBracketedPaste("plain"), {
      pasted: false,
      content: "plain",
    });
  });

  it("recalls queued messages into empty and non-empty composers", () => {
    const empty = createComposerState();
    const recalled = recallQueuedText(empty, "follow up");
    assert.equal(recalled.text, "follow up");
    assert.equal(recalled.cursor, "follow up".length);
    assert.equal(recalled.historyIndex, -1);

    const chained = recallQueuedText(recalled, "earlier");
    assert.equal(chained.text, "earlier\nfollow up");
    assert.equal(chained.cursor, "earlier".length);
    assert.equal(chained.historyIndex, -1);
  });
});
