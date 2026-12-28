import stringWidth from "string-width";

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const MAX_UNDO_ENTRIES = 30;

export interface ComposerSnapshot {
  readonly text: string;
  readonly cursor: number;
}

export interface ComposerState {
  readonly text: string;
  readonly cursor: number; // UTF-16 code unit offset (always on code point boundary)
  readonly history: readonly string[];
  readonly historyIndex: number; // -1 = editing live draft
  readonly stashDraft: string;
  readonly promptStash?: string;
  readonly undoStack?: readonly ComposerSnapshot[];
}

export interface SlashCommandDef {
  readonly name: string;
  readonly aliases: readonly string[];
  readonly description: string;
}

export const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  { name: "/hub", aliases: ["/threads", "/list"], description: "Switch back to multi-session Hub view" },
  { name: "/send", aliases: ["/to"], description: "Send message to another thread (/send [target] [msg])" },
  { name: "/ask", aliases: [], description: "Ask current agent to coordinate with another thread (/ask [target] [msg])" },
  { name: "/new", aliases: [], description: "Create a new thread" },
  { name: "/clear", aliases: [], description: "Start a fresh thread in this project" },
  { name: "/model", aliases: [], description: "Switch provider / model & effort" },
  { name: "/effort", aliases: [], description: "Adjust model reasoning effort (/effort [level])" },
  { name: "/mode", aliases: [], description: "Cycle permission mode (Shift+Tab)" },
  { name: "/context", aliases: [], description: "Show context window usage breakdown" },
  { name: "/copy", aliases: [], description: "Copy latest response to clipboard (/copy [n])" },
  { name: "/export", aliases: [], description: "Export transcript as Markdown (/export [path])" },
  { name: "/diff", aliases: [], description: "View read-only thread git diff" },
  { name: "/compact", aliases: [], description: "Compact thread context" },
  { name: "/stop", aliases: [], description: "Stop the running turn" },
  { name: "/theme", aliases: [], description: "Select Claude Code theme (/theme <name>)" },
  { name: "/doctor", aliases: [], description: "Check connection and runtime status" },
  { name: "/help", aliases: [], description: "Show keyboard shortcuts and commands" },
  { name: "/exit", aliases: ["/quit"], description: "Exit t3-tui (server keeps running)" },
];

export type ActiveTrigger =
  | { readonly kind: "slash"; readonly query: string; readonly start: number; readonly end: number }
  | { readonly kind: "effort"; readonly query: string; readonly start: number; readonly end: number }
  | {
      readonly kind: "threadTarget";
      readonly command: "/send" | "/ask";
      readonly query: string;
      readonly start: number;
      readonly end: number;
    }
  | { readonly kind: "file"; readonly query: string; readonly start: number; readonly end: number }
  | null;

export function createComposerState(initialText = "", history: readonly string[] = []): ComposerState {
  return {
    text: initialText,
    cursor: initialText.length,
    history,
    historyIndex: -1,
    stashDraft: "",
  };
}

function prevGraphemeOffset(text: string, offset: number): number {
  if (offset <= 0) return 0;
  let lastStart = 0;
  for (const { index } of GRAPHEME_SEGMENTER.segment(text)) {
    if (index >= offset) break;
    lastStart = index;
  }
  return lastStart;
}

function nextGraphemeOffset(text: string, offset: number): number {
  if (offset >= text.length) return text.length;
  for (const { index, segment } of GRAPHEME_SEGMENTER.segment(text)) {
    const end = index + segment.length;
    if (end > offset) return end;
  }
  return text.length;
}

function withUndo(state: ComposerState, nextText: string, nextCursor: number): ComposerState {
  if (nextText === state.text && nextCursor === state.cursor) return state;
  const stack = state.undoStack ?? [];
  const top = stack[stack.length - 1];
  const nextStack =
    top && top.text === state.text && top.cursor === state.cursor
      ? stack
      : [...stack.slice(-(MAX_UNDO_ENTRIES - 1)), { text: state.text, cursor: state.cursor }];
  return {
    ...state,
    text: nextText,
    cursor: nextCursor,
    historyIndex: -1,
    undoStack: nextStack,
  };
}

export function insertText(state: ComposerState, chunk: string): ComposerState {
  if (!chunk) return state;
  const normalized = chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\t/g, "  ");
  const nextText = state.text.slice(0, state.cursor) + normalized + state.text.slice(state.cursor);
  return withUndo(state, nextText, state.cursor + normalized.length);
}

export function deleteBackward(state: ComposerState): ComposerState {
  if (state.cursor <= 0) return state;
  const prev = prevGraphemeOffset(state.text, state.cursor);
  return withUndo(state, state.text.slice(0, prev) + state.text.slice(state.cursor), prev);
}

export function deleteForward(state: ComposerState): ComposerState {
  if (state.cursor >= state.text.length) return state;
  const next = nextGraphemeOffset(state.text, state.cursor);
  return withUndo(state, state.text.slice(0, state.cursor) + state.text.slice(next), state.cursor);
}

export function moveLeft(state: ComposerState): ComposerState {
  return { ...state, cursor: prevGraphemeOffset(state.text, state.cursor) };
}

export function moveRight(state: ComposerState): ComposerState {
  return { ...state, cursor: nextGraphemeOffset(state.text, state.cursor) };
}

function lineAndColumn(text: string, cursor: number): {
  readonly lineIndex: number;
  readonly colChars: number;
  readonly colWidth: number;
  readonly lines: readonly string[];
  readonly lineStarts: readonly number[];
} {
  const lines = text.split("\n");
  const lineStarts: number[] = [];
  let offset = 0;
  let lineIndex = 0;
  let colChars = 0;
  for (let i = 0; i < lines.length; i += 1) {
    lineStarts.push(offset);
    const len = (lines[i] ?? "").length;
    if (cursor >= offset && cursor <= offset + len) {
      lineIndex = i;
      colChars = cursor - offset;
    }
    offset += len + 1;
  }
  const lineText = lines[lineIndex] ?? "";
  const colWidth = stringWidth(lineText.slice(0, colChars));
  return { lineIndex, colChars, colWidth, lines, lineStarts };
}

function offsetForDisplayWidth(line: string, targetWidth: number): number {
  let width = 0;
  let offset = 0;
  for (const ch of line) {
    const w = stringWidth(ch);
    if (width + w > targetWidth) break;
    width += w;
    offset += ch.length;
  }
  return offset;
}

export interface VisualEditorLine {
  readonly text: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly logicalLine: number;
}

export interface VisualEditorLayout {
  readonly rows: readonly VisualEditorLine[];
  readonly cursorRow: number;
  readonly cursorCol: number;
}

export function composerContentWidth(
  containerCols: number,
  horizontalPadding = 2,
  prefixWidth = 2,
): number {
  // Reserve 1 right-edge cell so an end-of-line hardware cursor stays inside the box.
  return Math.max(8, containerCols - horizontalPadding - prefixWidth - 1);
}

export function layoutComposerLines(
  text: string,
  cursor: number,
  maxWidth: number,
): VisualEditorLayout {
  const width = Math.max(4, maxWidth);
  const clampedCursor = Math.max(0, Math.min(text.length, cursor));
  const logicalLines = text.split("\n");
  const rows: VisualEditorLine[] = [];
  let lineStart = 0;

  for (let logicalLine = 0; logicalLine < logicalLines.length; logicalLine += 1) {
    const line = logicalLines[logicalLine] ?? "";
    if (line.length === 0) {
      rows.push({ text: "", startOffset: lineStart, endOffset: lineStart, logicalLine });
      lineStart += 1;
      continue;
    }

    let rowStartLocal = 0;
    let rowWidth = 0;
    for (const { segment, index } of GRAPHEME_SEGMENTER.segment(line)) {
      const gWidth = Math.max(0, stringWidth(segment));
      if (rowWidth > 0 && rowWidth + gWidth > width) {
        rows.push({
          text: line.slice(rowStartLocal, index),
          startOffset: lineStart + rowStartLocal,
          endOffset: lineStart + index,
          logicalLine,
        });
        rowStartLocal = index;
        rowWidth = 0;
      }
      rowWidth += gWidth;
    }
    rows.push({
      text: line.slice(rowStartLocal),
      startOffset: lineStart + rowStartLocal,
      endOffset: lineStart + line.length,
      logicalLine,
    });
    lineStart += line.length + 1;
  }

  let cursorRow = 0;
  let cursorCol = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (clampedCursor >= row.startOffset && clampedCursor <= row.endOffset) {
      const next = rows[i + 1];
      if (clampedCursor === row.endOffset && next && next.logicalLine === row.logicalLine) {
        cursorRow = i + 1;
        cursorCol = 0;
      } else {
        cursorRow = i;
        cursorCol = stringWidth(row.text.slice(0, clampedCursor - row.startOffset));
      }
      break;
    }
  }

  return { rows, cursorRow, cursorCol };
}

export function computeEditorViewport(
  totalRows: number,
  cursorRow: number,
  maxVisibleRows: number,
  prevStart = 0,
): {
  readonly startRow: number;
  readonly visibleRows: number;
  readonly hiddenAbove: number;
  readonly hiddenBelow: number;
} {
  const safeTotal = Math.max(1, totalRows);
  const visibleRows = Math.min(Math.max(1, maxVisibleRows), safeTotal);
  const maxStart = Math.max(0, safeTotal - visibleRows);
  let startRow = Math.max(0, Math.min(maxStart, prevStart));
  if (cursorRow < startRow) {
    startRow = Math.max(0, cursorRow);
  } else if (cursorRow >= startRow + visibleRows) {
    startRow = Math.min(maxStart, cursorRow - visibleRows + 1);
  }
  return {
    startRow,
    visibleRows,
    hiddenAbove: startRow,
    hiddenBelow: Math.max(0, safeTotal - (startRow + visibleRows)),
  };
}

function offsetForVisualRowColumn(
  row: VisualEditorLine,
  isSoftWrapped: boolean,
  targetWidth: number,
): number {
  let width = 0;
  let off = 0;
  for (const { segment, index } of GRAPHEME_SEGMENTER.segment(row.text)) {
    const gw = Math.max(0, stringWidth(segment));
    if (width + gw > targetWidth) break;
    width += gw;
    off = index + segment.length;
  }
  if (isSoftWrapped && off >= row.text.length && row.text.length > 0) {
    off = prevGraphemeOffset(row.text, row.text.length);
  }
  return row.startOffset + off;
}

export function moveUpVisualOrHistory(state: ComposerState, maxWidth: number): ComposerState {
  const layout = layoutComposerLines(state.text, state.cursor, maxWidth);
  if (layout.cursorRow > 0) {
    const targetIdx = layout.cursorRow - 1;
    const targetRow = layout.rows[targetIdx]!;
    const isSoftWrapped = layout.rows[targetIdx + 1]?.logicalLine === targetRow.logicalLine;
    return {
      ...state,
      cursor: offsetForVisualRowColumn(targetRow, isSoftWrapped, layout.cursorCol),
    };
  }
  return moveUpOrHistory(state);
}

export function moveDownVisualOrHistory(state: ComposerState, maxWidth: number): ComposerState {
  const layout = layoutComposerLines(state.text, state.cursor, maxWidth);
  if (layout.cursorRow < layout.rows.length - 1) {
    const targetIdx = layout.cursorRow + 1;
    const targetRow = layout.rows[targetIdx]!;
    const isSoftWrapped = layout.rows[targetIdx + 1]?.logicalLine === targetRow.logicalLine;
    return {
      ...state,
      cursor: offsetForVisualRowColumn(targetRow, isSoftWrapped, layout.cursorCol),
    };
  }
  return moveDownOrHistory(state);
}

export function moveLineStart(state: ComposerState): ComposerState {
  const info = lineAndColumn(state.text, state.cursor);
  return { ...state, cursor: info.lineStarts[info.lineIndex] ?? 0 };
}

export function moveLineEnd(state: ComposerState): ComposerState {
  const info = lineAndColumn(state.text, state.cursor);
  const start = info.lineStarts[info.lineIndex] ?? 0;
  const line = info.lines[info.lineIndex] ?? "";
  return { ...state, cursor: start + line.length };
}

export function killToLineEnd(state: ComposerState): ComposerState {
  const info = lineAndColumn(state.text, state.cursor);
  const start = info.lineStarts[info.lineIndex] ?? 0;
  const end = start + (info.lines[info.lineIndex] ?? "").length;
  if (state.cursor === end && end < state.text.length) {
    return deleteForward(state);
  }
  return withUndo(state, state.text.slice(0, state.cursor) + state.text.slice(end), state.cursor);
}

export function killToLineStart(state: ComposerState): ComposerState {
  const info = lineAndColumn(state.text, state.cursor);
  const start = info.lineStarts[info.lineIndex] ?? 0;
  return withUndo(state, state.text.slice(0, start) + state.text.slice(state.cursor), start);
}

export function deleteWordBackward(state: ComposerState): ComposerState {
  if (state.cursor <= 0) return state;
  let idx = state.cursor;
  while (idx > 0 && /\s/.test(state.text[idx - 1] ?? "")) idx -= 1;
  while (idx > 0 && !/\s/.test(state.text[idx - 1] ?? "")) idx -= 1;
  return withUndo(state, state.text.slice(0, idx) + state.text.slice(state.cursor), idx);
}

export function clearComposer(state: ComposerState): ComposerState {
  if (state.text.length === 0) return state;
  return withUndo(state, "", 0);
}

export function undoComposer(state: ComposerState): {
  readonly state: ComposerState;
  readonly undone: boolean;
} {
  const stack = state.undoStack ?? [];
  const top = stack[stack.length - 1];
  if (!top) return { state, undone: false };
  return {
    state: {
      ...state,
      text: top.text,
      cursor: Math.min(top.cursor, top.text.length),
      historyIndex: -1,
      undoStack: stack.slice(0, -1),
    },
    undone: true,
  };
}

export function togglePromptStash(state: ComposerState): {
  readonly state: ComposerState;
  readonly action: "stashed" | "restored" | "swapped" | "empty";
} {
  const stash = state.promptStash ?? "";
  if (state.text.length > 0 && !stash) {
    return {
      state: { ...withUndo(state, "", 0), promptStash: state.text },
      action: "stashed",
    };
  }
  if (state.text.length === 0 && stash) {
    return {
      state: { ...withUndo(state, stash, stash.length), promptStash: "" },
      action: "restored",
    };
  }
  if (state.text.length > 0 && stash) {
    return {
      state: { ...withUndo(state, stash, stash.length), promptStash: state.text },
      action: "swapped",
    };
  }
  return { state, action: "empty" };
}

export function moveUpOrHistory(state: ComposerState): ComposerState {
  const info = lineAndColumn(state.text, state.cursor);
  if (info.lineIndex > 0) {
    const prevIdx = info.lineIndex - 1;
    const prevLine = info.lines[prevIdx] ?? "";
    const prevStart = info.lineStarts[prevIdx] ?? 0;
    return { ...state, cursor: prevStart + offsetForDisplayWidth(prevLine, info.colWidth) };
  }
  if (state.history.length === 0) return state;
  const nextHistIdx = Math.min(state.history.length - 1, state.historyIndex + 1);
  if (nextHistIdx === state.historyIndex) return state;
  const stash = state.historyIndex === -1 ? state.text : state.stashDraft;
  const text = state.history[state.history.length - 1 - nextHistIdx] ?? "";
  return {
    ...state,
    text,
    cursor: text.length,
    historyIndex: nextHistIdx,
    stashDraft: stash,
  };
}

export function moveDownOrHistory(state: ComposerState): ComposerState {
  const info = lineAndColumn(state.text, state.cursor);
  if (info.lineIndex < info.lines.length - 1) {
    const nextIdx = info.lineIndex + 1;
    const nextLine = info.lines[nextIdx] ?? "";
    const nextStart = info.lineStarts[nextIdx] ?? 0;
    return { ...state, cursor: nextStart + offsetForDisplayWidth(nextLine, info.colWidth) };
  }
  if (state.historyIndex <= -1) return state;
  const nextHistIdx = state.historyIndex - 1;
  if (nextHistIdx < 0) {
    return {
      ...state,
      text: state.stashDraft,
      cursor: state.stashDraft.length,
      historyIndex: -1,
      stashDraft: "",
    };
  }
  const text = state.history[state.history.length - 1 - nextHistIdx] ?? "";
  return {
    ...state,
    text,
    cursor: text.length,
    historyIndex: nextHistIdx,
  };
}

export function commitComposer(state: ComposerState): {
  readonly submitted: string;
  readonly nextState: ComposerState;
} {
  const submitted = state.text;
  const trimmed = submitted.trim();
  const nextHistory =
    trimmed && state.history[state.history.length - 1] !== submitted
      ? [...state.history.slice(-99), submitted]
      : state.history;
  return {
    submitted,
    nextState: {
      text: "",
      cursor: 0,
      history: nextHistory,
      historyIndex: -1,
      stashDraft: "",
      promptStash: state.promptStash,
      undoStack: [],
    },
  };
}

export function detectActiveTrigger(text: string, cursor: number): ActiveTrigger {
  const before = text.slice(0, cursor);
  // Slash command only when the entire input before cursor starts with "/" and has no whitespace.
  if (before.startsWith("/") && !/\s/.test(before)) {
    return { kind: "slash", query: before.slice(1).toLowerCase(), start: 0, end: cursor };
  }
  // Cross-session target completion for "/send <target>", "/to <target>", "/ask <target>".
  const targetMatch = before.match(/^\/(send|to|ask)[ \t]+([^\s]*)$/i);
  if (targetMatch) {
    const query = targetMatch[2] ?? "";
    const command = targetMatch[1]!.toLowerCase() === "ask" ? "/ask" : "/send";
    return { kind: "threadTarget", command, query, start: cursor - query.length, end: cursor };
  }
  // Reasoning effort completion for "/effort <level>".
  const effortMatch = before.match(/^\/effort[ \t]+([^\s]*)$/i);
  if (effortMatch) {
    const query = effortMatch[1] ?? "";
    return { kind: "effort", query, start: cursor - query.length, end: cursor };
  }
  // @file mention at word boundary.
  const match = before.match(/(?:^|\s)@([^\s@]*)$/);
  if (match && match[1] !== undefined) {
    const query = match[1];
    const start = cursor - query.length - 1;
    return { kind: "file", query, start, end: cursor };
  }
  return null;
}

export function applyTriggerReplacement(
  state: ComposerState,
  trigger: Exclude<ActiveTrigger, null>,
  replacement: string,
): ComposerState {
  const nextText = state.text.slice(0, trigger.start) + replacement + state.text.slice(trigger.end);
  return withUndo(state, nextText, trigger.start + replacement.length);
}

export function matchSlashCommands(query: string): readonly SlashCommandDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  const prefixMatches: SlashCommandDef[] = [];
  const substringMatches: SlashCommandDef[] = [];
  for (const cmd of SLASH_COMMANDS) {
    const names = [cmd.name.slice(1), ...cmd.aliases.map((alias) => alias.slice(1))];
    if (names.some((n) => n.startsWith(q))) {
      prefixMatches.push(cmd);
    } else if (names.some((n) => n.includes(q))) {
      substringMatches.push(cmd);
    }
  }
  return [...prefixMatches, ...substringMatches];
}

export function resolveSlashCommand(rawText: string): {
  readonly canonical: string;
  readonly args: string;
} | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith("/")) return null;
  const spaceIdx = trimmed.search(/\s/);
  const token = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const args = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();
  for (const def of SLASH_COMMANDS) {
    if (def.name === token || def.aliases.includes(token)) {
      return { canonical: def.name, args };
    }
  }
  return null;
}

export function recallQueuedText(state: ComposerState, queuedText: string): ComposerState {
  if (state.text === "") {
    return {
      ...withUndo(state, queuedText, queuedText.length),
      stashDraft: "",
    };
  }
  return {
    ...withUndo(state, `${queuedText}\n${state.text}`, queuedText.length),
    stashDraft: "",
  };
}

/**
 * Strips bracketed paste markers (\x1b[200~ ... \x1b[201~) from raw terminal input.
 */
export function extractBracketedPaste(input: string): {
  readonly pasted: boolean;
  readonly content: string;
} {
  if (input.includes("\x1b[200~") || input.includes("\x1b[201~")) {
    return {
      pasted: true,
      content: input.replaceAll("\x1b[200~", "").replaceAll("\x1b[201~", ""),
    };
  }
  return { pasted: false, content: input };
}

/** Splits input containing a coalesced CR (stripping the LF of a CRLF pair) into before/after parts. */
export function splitCoalescedReturn(rawInput: string): {
  readonly before: string;
  readonly after: string;
} | null {
  const crIdx = rawInput.indexOf("\r");
  if (crIdx === -1) return null;
  return {
    before: rawInput.slice(0, crIdx),
    after: rawInput.slice(crIdx + 1).replace(/^\n/, ""),
  };
}

/** Syncs server user-message history into the composer without interrupting active recall. */
export function syncComposerHistory(
  state: ComposerState,
  serverHistory: readonly string[],
): ComposerState {
  if (serverHistory.length === 0 || state.historyIndex !== -1) return state;
  const next = serverHistory.length > 100 ? serverHistory.slice(-100) : serverHistory;
  if (state.history.length === next.length && state.history.every((v, i) => v === next[i])) {
    return state;
  }
  return { ...state, history: next };
}
