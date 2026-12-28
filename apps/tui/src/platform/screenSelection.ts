import stringWidth from "string-width";
import { copyToClipboard } from "./clipboard.ts";
import type { MouseEventBus, TerminalMouseEvent } from "./mouseInput.ts";

export interface CellPoint {
  readonly row: number; // 1-indexed terminal row
  readonly col: number; // 1-indexed terminal col
}

interface GridCell {
  ch: string;
  sgr: string;
}

const ANSI_SEQ_RE =
  /\x1b\[([0-9;?<=>]*)([ -/]*[@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b([78])|\x1b[@-Z\\-_]/g;

function normalizeSelectionRange(
  anchor: CellPoint,
  focus: CellPoint,
  rows: number,
  cols: number,
): { startRow: number; startCol: number; endRow: number; endCol: number } {
  const clampR = (r: number) => Math.max(0, Math.min(rows - 1, r - 1));
  const clampC = (c: number) => Math.max(0, Math.min(cols - 1, c - 1));
  const ar = clampR(anchor.row);
  const ac = clampC(anchor.col);
  const fr = clampR(focus.row);
  const fc = clampC(focus.col);
  if (ar < fr || (ar === fr && ac <= fc)) {
    return { startRow: ar, startCol: ac, endRow: fr, endCol: fc };
  }
  return { startRow: fr, startCol: fc, endRow: ar, endCol: ac };
}

export class ScreenCellGrid {
  private rows: number;
  private cols: number;
  private grid: GridCell[][];
  private r = 0;
  private c = 0;
  private saved = { r: 0, c: 0 };
  private sgr = "";
  private pending = "";

  constructor(rows = 24, cols = 80) {
    this.rows = Math.max(1, rows);
    this.cols = Math.max(1, cols);
    this.grid = this.makeBlankGrid();
  }

  private makeBlankRow(): GridCell[] {
    return Array.from({ length: this.cols }, () => ({ ch: " ", sgr: "" }));
  }

  private makeBlankGrid(): GridCell[][] {
    return Array.from({ length: this.rows }, () => this.makeBlankRow());
  }

  private clearCell(r: number, c: number): void {
    if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) return;
    const cell = this.grid[r]![c]!;
    if (cell.ch === "" && c > 0) {
      this.grid[r]![c - 1] = { ch: " ", sgr: "" };
    } else if (c + 1 < this.cols && this.grid[r]![c + 1]!.ch === "") {
      this.grid[r]![c + 1] = { ch: " ", sgr: "" };
    }
    this.grid[r]![c] = { ch: " ", sgr: "" };
  }

  resize(rows: number, cols: number): void {
    this.rows = Math.max(1, rows);
    this.cols = Math.max(1, cols);
    this.grid = this.makeBlankGrid();
    this.r = 0;
    this.c = 0;
    this.sgr = "";
    this.pending = "";
  }

  feed(chunk: string): void {
    const s = this.pending + chunk;
    this.pending = "";
    let i = 0;
    const n = s.length;

    while (i < n) {
      const ch = s[i]!;
      if (ch === "\x1b") {
        ANSI_SEQ_RE.lastIndex = i;
        const match = ANSI_SEQ_RE.exec(s);
        if (!match || match.index !== i) {
          this.pending = s.slice(i);
          break;
        }
        const seq = match[0];
        if (match[3] === "7") {
          this.saved = { r: this.r, c: this.c };
        } else if (match[3] === "8") {
          this.r = this.saved.r;
          this.c = this.saved.c;
        } else if (seq.startsWith("\x1b[")) {
          const params = match[1] ?? "";
          const final = match[2] ?? "";
          const val = /^\d+$/.test(params) ? Math.max(1, Number(params)) : 1;
          if (seq === "\x1b[?1049h") {
            this.grid = this.makeBlankGrid();
            this.r = 0;
            this.c = 0;
            this.sgr = "";
          } else if (final === "m" && !params.startsWith("?") && !params.startsWith(">")) {
            if (params === "" || params === "0") {
              this.sgr = "";
            } else {
              const next = this.sgr + seq;
              this.sgr = next.length > 128 ? seq : next;
            }
          } else if (final === "H" || final === "f") {
            const parts = params ? params.split(";") : ["1", "1"];
            const row = Number(parts[0] || 1);
            const col = Number(parts[1] || 1);
            this.r = Math.max(0, Math.min(this.rows - 1, row - 1));
            this.c = Math.max(0, Math.min(this.cols - 1, col - 1));
          } else if (final === "A") {
            this.r = Math.max(0, this.r - val);
          } else if (final === "B") {
            this.r = Math.min(this.rows - 1, this.r + val);
          } else if (final === "C") {
            this.c = Math.min(this.cols - 1, this.c + val);
          } else if (final === "D") {
            this.c = Math.max(0, this.c - val);
          } else if (final === "E") {
            this.r = Math.min(this.rows - 1, this.r + val);
            this.c = 0;
          } else if (final === "F") {
            this.r = Math.max(0, this.r - val);
            this.c = 0;
          } else if (final === "G") {
            this.c = Math.max(0, Math.min(this.cols - 1, val - 1));
          } else if (final === "K") {
            const mode = /^\d+$/.test(params) ? Number(params) : 0;
            if (mode === 0) {
              for (let x = this.c; x < this.cols; x += 1) this.clearCell(this.r, x);
            } else if (mode === 1) {
              for (let x = 0; x <= Math.min(this.c, this.cols - 1); x += 1) {
                this.clearCell(this.r, x);
              }
            } else if (mode === 2) {
              this.grid[this.r] = this.makeBlankRow();
            }
          } else if (final === "J") {
            const mode = /^\d+$/.test(params) ? Number(params) : 0;
            if (mode === 2 || mode === 3) {
              this.grid = this.makeBlankGrid();
            } else if (mode === 0) {
              for (let x = this.c; x < this.cols; x += 1) this.clearCell(this.r, x);
              for (let y = this.r + 1; y < this.rows; y += 1) this.grid[y] = this.makeBlankRow();
            } else if (mode === 1) {
              for (let y = 0; y < this.r; y += 1) this.grid[y] = this.makeBlankRow();
              for (let x = 0; x <= Math.min(this.c, this.cols - 1); x += 1) {
                this.clearCell(this.r, x);
              }
            }
          } else if (final === "s") {
            this.saved = { r: this.r, c: this.c };
          } else if (final === "u") {
            this.r = this.saved.r;
            this.c = this.saved.c;
          }
        }
        i = match.index + seq.length;
        continue;
      }

      if (ch === "\r") {
        this.c = 0;
        i += 1;
      } else if (ch === "\n") {
        if (this.r < this.rows - 1) {
          this.r += 1;
        } else {
          this.grid.shift();
          this.grid.push(this.makeBlankRow());
        }
        i += 1;
      } else if (ch === "\b") {
        this.c = Math.max(0, this.c - 1);
        i += 1;
      } else if (ch.charCodeAt(0) < 32) {
        i += 1;
      } else {
        const cp = s.codePointAt(i);
        const charLen = cp !== undefined && cp > 0xffff ? 2 : 1;
        const glyph = s.slice(i, i + charLen);
        const w = Math.max(0, stringWidth(glyph));
        if (w > 0 && this.r >= 0 && this.r < this.rows && this.c >= 0 && this.c < this.cols) {
          if (this.c + w <= this.cols) {
            this.clearCell(this.r, this.c);
            this.grid[this.r]![this.c] = { ch: glyph, sgr: this.sgr };
            if (w === 2 && this.c + 1 < this.cols) {
              this.clearCell(this.r, this.c + 1);
              this.grid[this.r]![this.c + 1] = { ch: "", sgr: this.sgr };
            }
            this.c += w;
          }
        }
        i += charLen;
      }
    }
  }

  extractText(anchor: CellPoint, focus: CellPoint): string {
    const range = normalizeSelectionRange(anchor, focus, this.rows, this.cols);
    const lines: string[] = [];
    for (let r = range.startRow; r <= range.endRow; r += 1) {
      const cStart = r === range.startRow ? range.startCol : 0;
      const cEnd = r === range.endRow ? range.endCol : this.cols - 1;
      let line = "";
      for (let c = cStart; c <= cEnd; c += 1) {
        const ch = this.grid[r]![c]!.ch;
        if (ch !== "") line += ch;
      }
      lines.push(line.replace(/\s+$/, ""));
    }
    return lines.join("\n").replace(/^\n+|\n+$/g, "");
  }

  renderOverlay(anchor: CellPoint, focus: CellPoint, highlighted: boolean): string {
    const range = normalizeSelectionRange(anchor, focus, this.rows, this.cols);
    const parts: string[] = ["\x1b7"];
    for (let r = range.startRow; r <= range.endRow; r += 1) {
      parts.push(`\x1b[${r + 1};1H`);
      const selStart = r === range.startRow ? range.startCol : 0;
      const selEnd = r === range.endRow ? range.endCol : this.cols - 1;
      let activeSgr = "\x00";
      let activeInv = false;
      for (let c = 0; c < this.cols; c += 1) {
        const cell = this.grid[r]![c]!;
        if (cell.ch === "") continue;
        const inv = highlighted && c >= selStart && c <= selEnd;
        if (cell.sgr !== activeSgr || inv !== activeInv) {
          parts.push("\x1b[0m");
          if (cell.sgr) parts.push(cell.sgr);
          if (inv) parts.push("\x1b[7m");
          activeSgr = cell.sgr;
          activeInv = inv;
        }
        parts.push(cell.ch);
      }
      parts.push("\x1b[0m");
    }
    parts.push("\x1b8");
    return parts.join("");
  }
}

export interface SelectionHandle {
  readonly inkStdout: NodeJS.WriteStream;
  readonly uiMouseBus: MouseEventBus;
  readonly hasSelection: () => boolean;
  readonly copyActiveSelection: () => { readonly ok: boolean; readonly length: number };
  readonly clearSelection: () => void;
  readonly onNotice: (listener: (message: string) => void) => () => void;
  readonly dispose: () => void;
}

export function createScreenSelectionController({
  stdout,
  mouseBus,
  copyOnSelect,
}: {
  readonly stdout: NodeJS.WriteStream;
  readonly mouseBus: MouseEventBus;
  readonly copyOnSelect: boolean;
}): SelectionHandle {
  const grid = new ScreenCellGrid(stdout.rows ?? 24, stdout.columns ?? 80);
  const uiListeners = new Set<(event: TerminalMouseEvent) => void>();
  const noticeListeners = new Set<(message: string) => void>();

  let dragging = false;
  let moved = false;
  let anchor: CellPoint | null = null;
  let focus: CellPoint | null = null;
  let activeRange: { readonly anchor: CellPoint; readonly focus: CellPoint } | null = null;
  let activeText = "";
  let clearTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const emitUi = (ev: TerminalMouseEvent) => {
    for (const listener of uiListeners) listener(ev);
  };

  const emitNotice = (msg: string) => {
    for (const listener of noticeListeners) listener(msg);
  };

  const writeRaw = (data: string) => {
    if (!disposed && data) {
      stdout.write(data);
    }
  };

  const clearTimerIfSet = () => {
    if (clearTimer) {
      clearTimeout(clearTimer);
      clearTimer = null;
    }
  };

  const clearSelection = () => {
    clearTimerIfSet();
    if (!activeRange) {
      activeText = "";
      return;
    }
    const prev = activeRange;
    activeRange = null;
    activeText = "";
    writeRaw(grid.renderOverlay(prev.anchor, prev.focus, false));
  };

  const paintSelection = (
    nextAnchor: CellPoint,
    nextFocus: CellPoint,
    prevRange: { readonly anchor: CellPoint; readonly focus: CellPoint } | null,
  ) => {
    if (prevRange) {
      const minR = Math.min(prevRange.anchor.row, prevRange.focus.row, nextAnchor.row, nextFocus.row);
      const maxR = Math.max(prevRange.anchor.row, prevRange.focus.row, nextAnchor.row, nextFocus.row);
      writeRaw(grid.renderOverlay({ row: minR, col: 1 }, { row: maxR, col: stdout.columns ?? 80 }, false));
    }
    writeRaw(grid.renderOverlay(nextAnchor, nextFocus, true));
  };

  const copyActiveSelection = () => {
    if (!activeText) return { ok: false, length: 0 };
    const text = activeText;
    const res = copyToClipboard(text);
    clearSelection();
    return { ok: res.ok, length: text.length };
  };

  const onResize = () => {
    clearTimerIfSet();
    activeRange = null;
    activeText = "";
    dragging = false;
    moved = false;
    grid.resize(stdout.rows ?? 24, stdout.columns ?? 80);
  };

  stdout.on("resize", onResize);

  const unsubMouse = mouseBus.subscribe((ev) => {
    if (ev.kind === "wheel") {
      clearSelection();
      emitUi(ev);
      return;
    }
    if (ev.kind === "press" && ev.button === "left") {
      clearSelection();
      dragging = true;
      moved = false;
      anchor = { row: ev.row, col: ev.col };
      focus = anchor;
      return;
    }
    if (ev.kind === "drag" && ev.button === "left" && dragging && anchor) {
      if (ev.row !== anchor.row || ev.col !== anchor.col) moved = true;
      const prev = activeRange;
      focus = { row: ev.row, col: ev.col };
      if (moved) {
        activeRange = { anchor, focus };
        paintSelection(anchor, focus, prev);
      }
      return;
    }
    if (ev.kind === "release" && ev.button === "left" && dragging) {
      const start = anchor;
      const wasMoved = moved;
      dragging = false;
      moved = false;
      anchor = null;
      focus = null;
      if (!start) return;
      if (!wasMoved) {
        emitUi({ kind: "click", button: "left", col: ev.col, row: ev.row });
        return;
      }
      const end: CellPoint = { row: ev.row, col: ev.col };
      const text = grid.extractText(start, end);
      if (!text) {
        clearSelection();
        return;
      }
      activeRange = { anchor: start, focus: end };
      activeText = text;
      writeRaw(grid.renderOverlay(start, end, true));
      if (copyOnSelect) {
        const res = copyToClipboard(text);
        emitNotice(res.ok ? `Copied ${text.length} chars (${res.method})` : "Clipboard unavailable");
        clearTimerIfSet();
        clearTimer = setTimeout(() => {
          clearSelection();
        }, 150);
      } else {
        emitNotice(`Selected ${text.length} chars · Ctrl+c to copy`);
      }
    }
  });

  const origWrite = stdout.write.bind(stdout);
  const inkStdout = new Proxy(stdout, {
    get(target, prop, receiver) {
      if (prop === "write") {
        return (
          chunk: string | Uint8Array,
          encodingOrCb?: BufferEncoding | ((err?: Error | null) => void),
          cb?: (err?: Error | null) => void,
        ) => {
          const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
          grid.feed(text);
          if (activeRange) {
            const overlay = grid.renderOverlay(activeRange.anchor, activeRange.focus, true);
            const syncEnd = "\x1b[?2026l";
            const idx = text.lastIndexOf(syncEnd);
            const merged =
              idx >= 0 ? text.slice(0, idx) + overlay + text.slice(idx) : text + overlay;
            if (typeof encodingOrCb === "function") return origWrite(merged, encodingOrCb);
            return origWrite(merged, encodingOrCb, cb);
          }
          if (typeof encodingOrCb === "function") return origWrite(chunk, encodingOrCb);
          return origWrite(chunk, encodingOrCb, cb);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  const uiMouseBus: MouseEventBus = {
    subscribe: (listener) => {
      uiListeners.add(listener);
      return () => {
        uiListeners.delete(listener);
      };
    },
  };

  return {
    inkStdout,
    uiMouseBus,
    hasSelection: () => activeText.length > 0,
    copyActiveSelection,
    clearSelection,
    onNotice: (listener) => {
      noticeListeners.add(listener);
      return () => {
        noticeListeners.delete(listener);
      };
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      clearTimerIfSet();
      stdout.removeListener("resize", onResize);
      unsubMouse();
      uiListeners.clear();
      noticeListeners.clear();
    },
  };
}
