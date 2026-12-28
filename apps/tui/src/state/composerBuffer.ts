import stringWidth from "string-width";

export interface ComposerState {
  readonly text: string;
  readonly cursor: number; // UTF-16 code unit offset (always on code point boundary)
  readonly history: readonly string[];
  readonly historyIndex: number; // -1 = editing live draft
  readonly stashDraft: string;
}

export interface SlashCommandDef {
  readonly name: string;
  readonly aliases: readonly string[];
  readonly description: string;
}

export const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  { name: "/hub", aliases: ["/threads", "/list"], description: "Switch back to multi-session Hub view" },
  { name: "/new", aliases: [], description: "Create a new thread" },
  { name: "/model", aliases: [], description: "Switch provider / model" },
  { name: "/mode", aliases: [], description: "Cycle permission mode (Shift+Tab)" },
  { name: "/diff", aliases: [], description: "View read-only thread git diff" },
  { name: "/compact", aliases: [], description: "Compact thread context" },
  { name: "/stop", aliases: [], description: "Stop the running turn" },
  { name: "/theme", aliases: [], description: "Select Claude Code theme (/theme <name>)" },
  { name: "/help", aliases: [], description: "Show keyboard shortcuts" },
];

export type ActiveTrigger =
  | { readonly kind: "slash"; readonly query: string; readonly start: number; readonly end: number }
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
  const slice = text.slice(0, offset);
  const chars = Array.from(slice);
  const last = chars.pop() ?? "";
  return slice.length - last.length;
}

function nextGraphemeOffset(text: string, offset: number): number {
  if (offset >= text.length) return text.length;
  const cp = text.codePointAt(offset);
  if (cp === undefined) return text.length;
  return offset + (cp > 0xffff ? 2 : 1);
}

export function insertText(state: ComposerState, chunk: string): ComposerState {
  if (!chunk) return state;
  const normalized = chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const nextText = state.text.slice(0, state.cursor) + normalized + state.text.slice(state.cursor);
  return {
    ...state,
    text: nextText,
    cursor: state.cursor + normalized.length,
    historyIndex: -1,
  };
}

export function deleteBackward(state: ComposerState): ComposerState {
  if (state.cursor <= 0) return state;
  const prev = prevGraphemeOffset(state.text, state.cursor);
  return {
    ...state,
    text: state.text.slice(0, prev) + state.text.slice(state.cursor),
    cursor: prev,
    historyIndex: -1,
  };
}

export function deleteForward(state: ComposerState): ComposerState {
  if (state.cursor >= state.text.length) return state;
  const next = nextGraphemeOffset(state.text, state.cursor);
  return {
    ...state,
    text: state.text.slice(0, state.cursor) + state.text.slice(next),
    historyIndex: -1,
  };
}

export function moveLeft(state: ComposerState): ComposerState {
  return { ...state, cursor: prevGraphemeOffset(state.text, state.cursor) };
}

export function moveRight(state: ComposerState): ComposerState {
  return { ...state, cursor: nextGraphemeOffset(state.text, state.cursor) };
}

export function lineAndColumn(text: string, cursor: number): {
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
  return {
    ...state,
    text: state.text.slice(0, state.cursor) + state.text.slice(end),
    historyIndex: -1,
  };
}

export function killToLineStart(state: ComposerState): ComposerState {
  const info = lineAndColumn(state.text, state.cursor);
  const start = info.lineStarts[info.lineIndex] ?? 0;
  return {
    ...state,
    text: state.text.slice(0, start) + state.text.slice(state.cursor),
    cursor: start,
    historyIndex: -1,
  };
}

export function deleteWordBackward(state: ComposerState): ComposerState {
  if (state.cursor <= 0) return state;
  let idx = state.cursor;
  while (idx > 0 && /\s/.test(state.text[idx - 1] ?? "")) idx -= 1;
  while (idx > 0 && !/\s/.test(state.text[idx - 1] ?? "")) idx -= 1;
  return {
    ...state,
    text: state.text.slice(0, idx) + state.text.slice(state.cursor),
    cursor: idx,
    historyIndex: -1,
  };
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
    },
  };
}

export function detectActiveTrigger(text: string, cursor: number): ActiveTrigger {
  const before = text.slice(0, cursor);
  // Slash command only when the entire input before cursor starts with "/" and has no whitespace.
  if (before.startsWith("/") && !/\s/.test(before)) {
    return { kind: "slash", query: before.slice(1).toLowerCase(), start: 0, end: cursor };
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
  return {
    ...state,
    text: nextText,
    cursor: trigger.start + replacement.length,
    historyIndex: -1,
  };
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

/**
 * Strips bracketed paste markers (\x1b[200~ ... \x1b[201~) from raw terminal input.
 */
export function recallQueuedText(state: ComposerState, queuedText: string): ComposerState {
  if (state.text === "") {
    return {
      ...state,
      text: queuedText,
      cursor: queuedText.length,
      historyIndex: -1,
      stashDraft: "",
    };
  }
  return {
    ...state,
    text: `${queuedText}\n${state.text}`,
    cursor: queuedText.length,
    historyIndex: -1,
    stashDraft: "",
  };
}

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
