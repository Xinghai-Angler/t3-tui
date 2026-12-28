import type { ClaudeThemeTokens } from "../theme/claudeTheme.ts";

export type CodeTokenKind =
  | "plain"
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "type"
  | "diffAdd"
  | "diffDel"
  | "diffHunk";

export interface CodeToken {
  readonly text: string;
  readonly kind: CodeTokenKind;
}

const KEYWORDS = new Set([
  // TS/JS
  "import", "export", "from", "default", "const", "let", "var", "function", "return",
  "async", "await", "if", "else", "for", "while", "do", "switch", "case", "break",
  "continue", "try", "catch", "finally", "throw", "new", "class", "extends", "implements",
  "interface", "type", "enum", "readonly", "public", "private", "protected", "static",
  "true", "false", "null", "undefined", "void", "typeof", "instanceof", "in", "of", "as",
  // C/C++
  "int", "char", "float", "double", "bool", "auto", "struct", "namespace", "template",
  "typename", "using", "constexpr", "override", "virtual", "nullptr", "include", "define",
  "std", "size_t", "uint8_t", "uint16_t", "uint32_t", "int16_t", "int32_t", "int64_t",
  // Python
  "def", "elif", "lambda", "with", "yield", "pass", "None", "True", "False", "and", "or", "not",
  // Bash
  "fi", "then", "done", "esac", "echo", "export", "local", "cd", "git", "pnpm", "node",
  // Mermaid
  "graph", "flowchart", "sequenceDiagram", "stateDiagram", "stateDiagram-v2", "classDiagram",
  "erDiagram", "subgraph", "end", "participant", "actor", "Note", "note", "over", "left",
  "right", "alt", "opt", "loop", "par", "activate", "deactivate", "TD", "LR", "RL", "TB", "BT",
]);

const DIFF_LANGS = new Set(["diff", "patch", "udiff"]);
const SQL_LANGS = new Set(["sql", "idl", "lua"]);
const MERMAID_LANGS = new Set(["mermaid"]);
const HASH_COMMENT_LANGS = new Set([
  "py", "python", "sh", "bash", "zsh", "shell", "yaml", "yml", "toml", "ini", "cmake",
  "dockerfile", "makefile", "conf", "cfg", "rb", "ruby", "r", "nix",
]);

const TOKEN_RE =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|0x[0-9a-fA-F]+|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_-]*)/g;

export function tokenizeCodeLine(line: string, lang: string): readonly CodeToken[] {
  const normLang = lang.trim().toLowerCase();

  if (DIFF_LANGS.has(normLang)) {
    if (line.startsWith("@@")) return [{ text: line, kind: "diffHunk" }];
    if (line.startsWith("+") && !line.startsWith("+++")) return [{ text: line, kind: "diffAdd" }];
    if (line.startsWith("-") && !line.startsWith("---")) return [{ text: line, kind: "diffDel" }];
    return [{ text: line, kind: "plain" }];
  }

  // Locate line comment start outside quotes.
  let commentIdx = -1;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (
      ch === "/" &&
      line[i + 1] === "/" &&
      line[i - 1] !== ":" &&
      !HASH_COMMENT_LANGS.has(normLang) &&
      !SQL_LANGS.has(normLang) &&
      !MERMAID_LANGS.has(normLang) &&
      normLang !== "json"
    ) {
      commentIdx = i;
      break;
    }
    if (MERMAID_LANGS.has(normLang) && ch === "%" && line[i + 1] === "%") {
      commentIdx = i;
      break;
    }
    if (SQL_LANGS.has(normLang) && ch === "-" && line[i + 1] === "-") {
      commentIdx = i;
      break;
    }
    if (ch === "#" && (HASH_COMMENT_LANGS.has(normLang) || (normLang === "" && (i === 0 || /\s/.test(line[i - 1] ?? ""))))) {
      commentIdx = i;
      break;
    }
  }

  const codePart = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
  const commentPart = commentIdx >= 0 ? line.slice(commentIdx) : "";
  const tokens: CodeToken[] = [];

  if (codePart.length > 0) {
    let lastIndex = 0;
    TOKEN_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TOKEN_RE.exec(codePart)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({ text: codePart.slice(lastIndex, match.index), kind: "plain" });
      }
      const value = match[0];
      let kind: CodeTokenKind = "plain";
      if (value.startsWith('"') || value.startsWith("'") || value.startsWith("`")) {
        kind = "string";
      } else if (/^(?:0x[0-9a-fA-F]+|\d)/.test(value)) {
        kind = "number";
      } else if (KEYWORDS.has(value)) {
        kind = "keyword";
      } else if (/^[A-Z][A-Za-z0-9_]+$/.test(value)) {
        kind = "type";
      } else if (normLang === "json" && codePart.slice(match.index + value.length).trimStart().startsWith(":")) {
        kind = "keyword";
      }
      tokens.push({ text: value, kind });
      lastIndex = match.index + value.length;
    }
    if (lastIndex < codePart.length) {
      tokens.push({ text: codePart.slice(lastIndex), kind: "plain" });
    }
  }

  if (commentPart) {
    tokens.push({ text: commentPart, kind: "comment" });
  }

  return tokens.length > 0 ? tokens : [{ text: line, kind: "plain" }];
}

export function codeTokenColor(
  kind: CodeTokenKind,
  theme: ClaudeThemeTokens,
): { readonly color?: string; readonly backgroundColor?: string } {
  switch (kind) {
    case "keyword":
      return { color: theme.permission };
    case "string":
      return { color: theme.success };
    case "comment":
      return { color: theme.secondaryText };
    case "number":
      return { color: theme.claude };
    case "type":
      return { color: theme.planMode };
    case "diffAdd":
      return { color: theme.text, backgroundColor: theme.diffAdded };
    case "diffDel":
      return { color: theme.text, backgroundColor: theme.diffRemoved };
    case "diffHunk":
      return { color: theme.inlineCode };
    case "plain":
    default:
      return { color: theme.text };
  }
}

export interface InlineDiffSplit {
  readonly prefix: string;
  readonly changed: string;
  readonly suffix: string;
}

export function computeInlineDiffWords(
  removedBody: string,
  addedBody: string,
): { readonly removed: InlineDiffSplit; readonly added: InlineDiffSplit } | null {
  const rem = Array.from(removedBody);
  const add = Array.from(addedBody);
  const minLen = Math.min(rem.length, add.length);

  let prefixLen = 0;
  while (prefixLen < minLen && rem[prefixLen] === add[prefixLen]) {
    prefixLen += 1;
  }
  if (prefixLen === rem.length && prefixLen === add.length) {
    return null;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    rem[rem.length - 1 - suffixLen] === add[add.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }
  if (prefixLen + suffixLen < 2) {
    return null;
  }

  return {
    removed: {
      prefix: rem.slice(0, prefixLen).join(""),
      changed: rem.slice(prefixLen, rem.length - suffixLen).join(""),
      suffix: rem.slice(rem.length - suffixLen).join(""),
    },
    added: {
      prefix: add.slice(0, prefixLen).join(""),
      changed: add.slice(prefixLen, add.length - suffixLen).join(""),
      suffix: add.slice(add.length - suffixLen).join(""),
    },
  };
}
