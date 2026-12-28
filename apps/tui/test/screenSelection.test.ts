import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ScreenCellGrid } from "../src/platform/screenSelection.ts";

describe("screenSelection", () => {
  it("tracks ANSI text and CJK wide characters for single-line, multi-line, and reverse selection", () => {
    const grid = new ScreenCellGrid(6, 40);
    grid.feed("\x1b[1;1H\x1b[38;2;215;119;87mHello world\x1b[0m");
    grid.feed("\x1b[2;1H你好世界 ABC");
    grid.feed("\x1b[3;1H┌──┬──┐");

    assert.equal(
      grid.extractText({ row: 1, col: 1 }, { row: 1, col: 5 }),
      "Hello",
    );
    // Reverse drag gives identical reading-order selection.
    assert.equal(
      grid.extractText({ row: 1, col: 11 }, { row: 1, col: 7 }),
      "world",
    );
    // CJK wide characters occupy 2 columns; continuation cells are skipped cleanly.
    assert.equal(
      grid.extractText({ row: 2, col: 1 }, { row: 2, col: 12 }),
      "你好世界 ABC",
    );
    // Multi-line selection across styled + CJK + box-drawing rows.
    assert.equal(
      grid.extractText({ row: 1, col: 7 }, { row: 3, col: 7 }),
      "world\n你好世界 ABC\n┌──┬──┐",
    );
  });

  it("wraps selection overlay in DECSC/DECRC and toggles inverse video", () => {
    const grid = new ScreenCellGrid(4, 20);
    grid.feed("\x1b[1;1H\x1b[36mabcde\x1b[0m");

    const highlighted = grid.renderOverlay({ row: 1, col: 2 }, { row: 1, col: 4 }, true);
    assert.ok(highlighted.startsWith("\x1b7\x1b[1;1H"));
    assert.ok(highlighted.endsWith("\x1b[0m\x1b8"));
    assert.ok(highlighted.includes("\x1b[7m"));
    assert.ok(highlighted.includes("bcd"));

    const restored = grid.renderOverlay({ row: 1, col: 2 }, { row: 1, col: 4 }, false);
    assert.ok(restored.startsWith("\x1b7\x1b[1;1H"));
    assert.ok(restored.endsWith("\x1b[0m\x1b8"));
    assert.ok(!restored.includes("\x1b[7m"));
  });
});
