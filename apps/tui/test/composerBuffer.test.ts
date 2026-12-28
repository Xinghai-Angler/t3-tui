import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyTriggerReplacement,
  clearComposer,
  commitComposer,
  composerContentWidth,
  computeEditorViewport,
  createComposerState,
  deleteBackward,
  deleteForward,
  deleteWordBackward,
  detectActiveTrigger,
  extractBracketedPaste,
  insertText,
  killToLineEnd,
  killToLineStart,
  layoutComposerLines,
  matchSlashCommands,
  moveDownOrHistory,
  moveDownVisualOrHistory,
  moveLeft,
  moveLineEnd,
  moveLineStart,
  moveRight,
  moveUpOrHistory,
  moveUpVisualOrHistory,
  recallQueuedText,
  resolveSlashCommand,
  splitCoalescedReturn,
  syncComposerHistory,
  togglePromptStash,
  undoComposer,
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
    assert.deepEqual(matchSlashCommands("d").map((c) => c.name), [
      "/diff",
      "/doctor",
      "/hub",
      "/send",
      "/model",
      "/mode",
    ]);
    assert.deepEqual(matchSlashCommands("di").map((c) => c.name), ["/diff"]);
    assert.deepEqual(matchSlashCommands("mo").map((c) => c.name), ["/model", "/mode"]);
    assert.deepEqual(resolveSlashCommand("/threads"), { canonical: "/hub", args: "" });
    assert.deepEqual(resolveSlashCommand("/list"), { canonical: "/hub", args: "" });
    assert.deepEqual(resolveSlashCommand("/send codex hi"), { canonical: "/send", args: "codex hi" });
    assert.deepEqual(resolveSlashCommand("/to 86a68ea1"), { canonical: "/send", args: "86a68ea1" });
    assert.deepEqual(resolveSlashCommand("/ask codex status"), { canonical: "/ask", args: "codex status" });
    assert.deepEqual(resolveSlashCommand("/effort xhigh"), { canonical: "/effort", args: "xhigh" });
    assert.deepEqual(resolveSlashCommand("/copy 2"), { canonical: "/copy", args: "2" });
    assert.deepEqual(resolveSlashCommand("/clear"), { canonical: "/clear", args: "" });
    assert.deepEqual(resolveSlashCommand("/export out.md"), { canonical: "/export", args: "out.md" });
    assert.deepEqual(resolveSlashCommand("/context"), { canonical: "/context", args: "" });
    assert.deepEqual(resolveSlashCommand("/doctor"), { canonical: "/doctor", args: "" });
    assert.deepEqual(resolveSlashCommand("/exit"), { canonical: "/exit", args: "" });
    assert.deepEqual(resolveSlashCommand("/quit"), { canonical: "/exit", args: "" });
    assert.equal(resolveSlashCommand("/unknown"), null);

    assert.deepEqual(detectActiveTrigger("/effort ", 8), {
      kind: "effort",
      query: "",
      start: 8,
      end: 8,
    });
    assert.deepEqual(detectActiveTrigger("/effort xh", 10), {
      kind: "effort",
      query: "xh",
      start: 8,
      end: 10,
    });
    assert.equal(detectActiveTrigger("/effort xhigh extra", 19), null);

    assert.deepEqual(detectActiveTrigger("/send ", 6), {
      kind: "threadTarget",
      command: "/send",
      query: "",
      start: 6,
      end: 6,
    });
    assert.deepEqual(detectActiveTrigger("/to cod", 7), {
      kind: "threadTarget",
      command: "/send",
      query: "cod",
      start: 4,
      end: 7,
    });
    assert.deepEqual(detectActiveTrigger("/ask 86a", 8), {
      kind: "threadTarget",
      command: "/ask",
      query: "86a",
      start: 5,
      end: 8,
    });
    assert.equal(detectActiveTrigger("/send codex hi", 14), null);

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

  it("splits coalesced CR input while stripping CRLF newline", () => {
    assert.deepEqual(splitCoalescedReturn("hello\r\n"), { before: "hello", after: "" });
    assert.deepEqual(splitCoalescedReturn("hi\rbye"), { before: "hi", after: "bye" });
    assert.deepEqual(splitCoalescedReturn("\rabc"), { before: "", after: "abc" });
    assert.equal(splitCoalescedReturn("plain"), null);
  });

  it("syncs server history without clobbering active recall", () => {
    const empty = createComposerState();
    const synced = syncComposerHistory(empty, ["from web 1", "from web 2"]);
    assert.deepEqual(synced.history, ["from web 1", "from web 2"]);
    assert.equal(syncComposerHistory(synced, ["from web 1", "from web 2"]), synced);

    const recalling = moveUpOrHistory(synced);
    assert.equal(recalling.historyIndex, 0);
    assert.equal(syncComposerHistory(recalling, ["new message"]), recalling);

    const updated = syncComposerHistory(synced, ["from web 1", "from web 2", "from web 3"]);
    assert.deepEqual(updated.history, ["from web 1", "from web 2", "from web 3"]);
    assert.equal(syncComposerHistory(empty, []), empty);
  });

  it("soft-wraps ASCII, CJK wide chars, and emoji graphemes safely", () => {
    assert.equal(composerContentWidth(80), 75);

    const ascii = layoutComposerLines("abcdefghij", 4, 4);
    assert.deepEqual(
      ascii.rows.map((r) => r.text),
      ["abcd", "efgh", "ij"],
    );
    // Exact wrap boundary places caret at start of wrapped continuation row.
    assert.equal(ascii.cursorRow, 1);
    assert.equal(ascii.cursorCol, 0);

    // Wide char (width 2) must wrap instead of overflowing 1 remaining cell in width 5.
    const cjk = layoutComposerLines("a你b好c", 4, 5);
    assert.deepEqual(
      cjk.rows.map((r) => r.text),
      ["a你b", "好c"],
    );
    assert.equal(cjk.cursorRow, 1);
    assert.equal(cjk.cursorCol, 2);

    // Surrogate pair emoji steps and deletes as a single grapheme cluster.
    let em = createComposerState("a🚀b");
    em = moveLeft(em);
    assert.equal(em.cursor, "a🚀".length);
    em = deleteBackward(em);
    assert.equal(em.text, "ab");
    assert.equal(em.cursor, 1);

    // Tab normalizes to 2 spaces so layout cursorCol matches rendered display width.
    const tabbed = insertText(createComposerState(), "\tabc");
    assert.equal(tabbed.text, "  abc");
    assert.equal(layoutComposerLines(tabbed.text, tabbed.cursor, 20).cursorCol, 5);

    // Multiline text with an empty line and a wrapped paragraph.
    const multi = layoutComposerLines("hi\n\nabcdefgh", 12, 4);
    assert.deepEqual(
      multi.rows.map((r) => r.text),
      ["hi", "", "abcd", "efgh"],
    );
    assert.equal(multi.cursorRow, 3);
    assert.equal(multi.cursorCol, 4);
  });

  it("computes editor viewport scrolling and hidden line badges", () => {
    assert.deepEqual(computeEditorViewport(1, 0, 6, 0), {
      startRow: 0,
      visibleRows: 1,
      hiddenAbove: 0,
      hiddenBelow: 0,
    });
    assert.deepEqual(computeEditorViewport(8, 7, 6, 0), {
      startRow: 2,
      visibleRows: 6,
      hiddenAbove: 2,
      hiddenBelow: 0,
    });
    assert.deepEqual(computeEditorViewport(8, 1, 6, 2), {
      startRow: 1,
      visibleRows: 6,
      hiddenAbove: 1,
      hiddenBelow: 1,
    });
    assert.deepEqual(computeEditorViewport(8, 4, 6, 2), {
      startRow: 2,
      visibleRows: 6,
      hiddenAbove: 2,
      hiddenBelow: 0,
    });
  });

  it("moves up/down across soft-wrapped visual rows before recalling history", () => {
    const base = createComposerState("abcdef\ngh", ["prev history"]);
    // Wrapped at width 4: ["abcd", "ef", "gh"]. Start at end of "ef" (offset 6, row 1 col 2).
    let st: ReturnType<typeof createComposerState> = { ...base, cursor: 6 };
    st = moveUpVisualOrHistory(st, 4);
    assert.equal(st.text, "abcdef\ngh");
    assert.equal(st.historyIndex, -1);
    assert.equal(st.cursor, 2); // row 0 col 2 ("ab|cd")

    // Pressing Up from visual row 0 now recalls history.
    st = moveUpVisualOrHistory(st, 4);
    assert.equal(st.text, "prev history");
    assert.equal(st.historyIndex, 0);

    // Pressing Down from visual row 0 of wrapped paragraph moves to row 1 before history.
    let wrapDown: ReturnType<typeof createComposerState> = {
      ...createComposerState("abcdef", ["old"]),
      cursor: 2,
    };
    wrapDown = moveDownVisualOrHistory(wrapDown, 4);
    assert.equal(wrapDown.cursor, 6); // row 1 col 2 ("ef|")
    assert.equal(wrapDown.historyIndex, -1);
  });

  it("supports clear, multi-step undo, and prompt stash across commits", () => {
    let st = createComposerState();
    assert.equal(undoComposer(st).undone, false);
    assert.equal(togglePromptStash(st).action, "empty");

    st = insertText(st, "hello");
    st = insertText(st, " world");
    st = clearComposer(st);
    assert.equal(st.text, "");

    let u = undoComposer(st);
    assert.equal(u.undone, true);
    assert.equal(u.state.text, "hello world");
    u = undoComposer(u.state);
    assert.equal(u.undone, true);
    assert.equal(u.state.text, "hello");

    const stashed = togglePromptStash(u.state);
    assert.equal(stashed.action, "stashed");
    assert.equal(stashed.state.text, "");
    assert.equal(stashed.state.promptStash, "hello");

    const committed = commitComposer(insertText(stashed.state, "quick question"));
    assert.equal(committed.nextState.promptStash, "hello");

    const restored = togglePromptStash(committed.nextState);
    assert.equal(restored.action, "restored");
    assert.equal(restored.state.text, "hello");
    assert.equal(restored.state.promptStash, "");

    const withNew = insertText(createComposerState(), "new draft");
    const swapped = togglePromptStash({ ...withNew, promptStash: "saved" });
    assert.equal(swapped.action, "swapped");
    assert.equal(swapped.state.text, "saved");
    assert.equal(swapped.state.promptStash, "new draft");
  });
});
