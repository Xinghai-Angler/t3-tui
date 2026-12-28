import { memo, type ReactNode } from "react";
import { Box, Text } from "ink";
import stringWidth from "string-width";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkCjkFriendly from "remark-cjk-friendly";
import type { ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { codeTokenColor, tokenizeCodeLine } from "./codeHighlight.ts";

export interface MdNode {
  readonly type: string;
  readonly value?: string;
  readonly depth?: number;
  readonly ordered?: boolean;
  readonly start?: number;
  readonly lang?: string;
  readonly url?: string;
  readonly checked?: boolean | null;
  readonly children?: readonly MdNode[];
}

export interface TableLayout {
  readonly colWidths: readonly number[];
  readonly headerRow: readonly (readonly string[])[];
  readonly bodyRows: readonly (readonly (readonly string[])[])[];
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkCjkFriendly);

export function parseMarkdownAst(text: string): MdNode {
  return parser.parse(text) as unknown as MdNode;
}

export function extractPlainText(nodes: readonly MdNode[] | undefined): string {
  if (!nodes) return "";
  let out = "";
  for (const node of nodes) {
    if (node.type === "break") {
      out += "\n";
    } else if (node.type === "html") {
      if (/<br\s*\/?>/i.test(node.value ?? "")) out += "\n";
    } else if (node.children && node.children.length > 0) {
      out += extractPlainText(node.children);
    } else if (node.value !== undefined) {
      out += node.value;
    }
  }
  return out;
}

export function wrapTextByWidth(text: string, maxWidth: number): readonly string[] {
  const limit = Math.max(2, Math.floor(maxWidth));
  const rawLines = text.split(/\r?\n/);
  const result: string[] = [];

  for (const raw of rawLines) {
    if (raw.length === 0) {
      result.push("");
      continue;
    }
    let current = "";
    let currentWidth = 0;
    for (const ch of raw) {
      const w = stringWidth(ch);
      if (currentWidth > 0 && currentWidth + w > limit) {
        result.push(current);
        current = ch;
        currentWidth = w;
      } else {
        current += ch;
        currentWidth += w;
      }
    }
    result.push(current);
  }

  return result.length > 0 ? result : [""];
}

function padEndByWidth(text: string, targetWidth: number): string {
  const w = stringWidth(text);
  return w >= targetWidth ? text : text + " ".repeat(targetWidth - w);
}

export function layoutMarkdownTable(tableNode: MdNode, maxWidth: number): TableLayout {
  const rawRows = tableNode.children ?? [];
  const colCount = rawRows.reduce((max, row) => Math.max(max, row.children?.length ?? 0), 0);
  if (colCount === 0) {
    return { colWidths: [], headerRow: [], bodyRows: [] };
  }

  const naturalWidths = new Array<number>(colCount).fill(3);
  const cellTexts: string[][] = rawRows.map((row) => {
    const cells = row.children ?? [];
    const texts: string[] = [];
    for (let c = 0; c < colCount; c += 1) {
      const plain = extractPlainText(cells[c]?.children).replace(/\s+/g, " ").trim();
      texts.push(plain);
      const w = Math.max(1, stringWidth(plain));
      if (w > naturalWidths[c]!) naturalWidths[c] = w;
    }
    return texts;
  });

  // Total rendered table width = colCount * 3 (borders/spaces) + 1 + sum(colWidths).
  const chromeWidth = colCount * 3 + 1;
  const available = Math.max(colCount * 4, Math.floor(maxWidth) - chromeWidth);
  const totalNatural = naturalWidths.reduce((a, b) => a + b, 0);

  let colWidths: number[];
  if (totalNatural <= available) {
    colWidths = naturalWidths;
  } else {
    const minCol = Math.min(4, Math.max(2, Math.floor(available / colCount)));
    const scaled = naturalWidths.map((w) => Math.max(minCol, Math.floor((w / totalNatural) * available)));
    let used = scaled.reduce((a, b) => a + b, 0);
    while (used > available) {
      let widestIdx = 0;
      for (let i = 1; i < scaled.length; i += 1) {
        if (scaled[i]! > scaled[widestIdx]!) widestIdx = i;
      }
      if (scaled[widestIdx]! <= minCol) break;
      scaled[widestIdx] = scaled[widestIdx]! - 1;
      used -= 1;
    }
    colWidths = scaled;
  }

  const wrappedRows = cellTexts.map((rowTexts) =>
    rowTexts.map((text, c) => wrapTextByWidth(text, colWidths[c]!)),
  );

  return {
    colWidths,
    headerRow: wrappedRows[0] ?? [],
    bodyRows: wrappedRows.slice(1),
  };
}

function renderInline(
  nodes: readonly MdNode[] | undefined,
  theme: ClaudeThemeTokens,
  keyPrefix: string,
): ReactNode[] {
  if (!nodes) return [];
  const out: ReactNode[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    const key = `${keyPrefix}-${i}`;
    switch (node.type) {
      case "text":
        out.push(<Text key={key}>{node.value ?? ""}</Text>);
        break;
      case "inlineCode":
        out.push(
          <Text key={key} color={theme.inlineCode}>
            {node.value ?? ""}
          </Text>,
        );
        break;
      case "strong":
        out.push(
          <Text key={key} bold color={theme.text}>
            {renderInline(node.children, theme, key)}
          </Text>,
        );
        break;
      case "emphasis":
        out.push(
          <Text key={key} italic>
            {renderInline(node.children, theme, key)}
          </Text>,
        );
        break;
      case "delete":
        out.push(
          <Text key={key} strikethrough color={theme.secondaryText}>
            {renderInline(node.children, theme, key)}
          </Text>,
        );
        break;
      case "link": {
        const labelNodes = renderInline(node.children, theme, key);
        const plainLabel = extractPlainText(node.children).trim();
        const url = node.url?.trim() ?? "";
        out.push(
          <Text key={key}>
            <Text color={theme.permission} underline>
              {labelNodes}
            </Text>
            {url && url !== plainLabel ? (
              <Text color={theme.secondaryText} dimColor>{` (${url})`}</Text>
            ) : null}
          </Text>,
        );
        break;
      }
      case "html":
        if (/<br\s*\/?>/i.test(node.value ?? "")) {
          out.push(<Text key={key}>{"\n"}</Text>);
        }
        break;
      case "break":
        out.push(<Text key={key}>{"\n"}</Text>);
        break;
      default:
        if (node.children) {
          out.push(<Text key={key}>{renderInline(node.children, theme, key)}</Text>);
        } else if (node.value) {
          out.push(<Text key={key}>{node.value}</Text>);
        }
        break;
    }
  }
  return out;
}

function renderTable(node: MdNode, theme: ClaudeThemeTokens, maxWidth: number, key: string): ReactNode {
  const layout = layoutMarkdownTable(node, maxWidth);
  if (layout.colWidths.length === 0) return null;

  const { colWidths } = layout;
  const rawRows = node.children ?? [];
  const topBorder = `┌${colWidths.map((w) => "─".repeat(w + 2)).join("┬")}┐`;
  const midBorder = `├${colWidths.map((w) => "─".repeat(w + 2)).join("┼")}┤`;
  const botBorder = `└${colWidths.map((w) => "─".repeat(w + 2)).join("┴")}┘`;

  const renderDataRow = (
    wrappedCells: readonly (readonly string[])[],
    rawCells: readonly MdNode[] | undefined,
    isHeader: boolean,
    rowKey: string,
  ): ReactNode[] => {
    const lineCount = wrappedCells.reduce((m, c) => Math.max(m, c.length), 1);
    const lines: ReactNode[] = [];
    for (let li = 0; li < lineCount; li += 1) {
      const segments: ReactNode[] = [];
      for (let c = 0; c < colWidths.length; c += 1) {
        const w = colWidths[c]!;
        const cellLines = wrappedCells[c] ?? [""];
        const txt = cellLines[li] ?? "";
        const padSpaces = " ".repeat(Math.max(0, w - stringWidth(txt)));
        const singleLine = cellLines.length === 1 && li === 0;
        const rawCell = rawCells?.[c];
        const canUseInline = singleLine && rawCell && rawCell.children && rawCell.children.length > 0;
        segments.push(
          <Text key={`${rowKey}-c-${c}`}>
            <Text color={theme.secondaryBorder}>{"│ "}</Text>
            {canUseInline ? (
              <Text color={isHeader ? theme.text : theme.text} bold={isHeader}>
                {renderInline(rawCell.children, theme, `${rowKey}-i-${c}`)}
              </Text>
            ) : (
              <Text color={theme.text} bold={isHeader}>
                {txt}
              </Text>
            )}
            <Text>{`${padSpaces} `}</Text>
          </Text>,
        );
      }
      lines.push(
        <Text key={`${rowKey}-l-${li}`}>
          {segments}
          <Text color={theme.secondaryBorder}>{"│"}</Text>
        </Text>,
      );
    }
    return lines;
  };

  return (
    <Box key={key} flexDirection="column">
      <Text color={theme.secondaryBorder}>{topBorder}</Text>
      {renderDataRow(layout.headerRow, rawRows[0]?.children, true, `${key}-h`)}
      {layout.bodyRows.length > 0 ? (
        <>
          <Text color={theme.secondaryBorder}>{midBorder}</Text>
          {layout.bodyRows.map((bodyCells, ridx) =>
            renderDataRow(bodyCells, rawRows[ridx + 1]?.children, false, `${key}-b-${ridx}`),
          )}
        </>
      ) : null}
      <Text color={theme.secondaryBorder}>{botBorder}</Text>
    </Box>
  );
}

function renderCodeBlock(node: MdNode, theme: ClaudeThemeTokens, maxWidth: number, key: string): ReactNode {
  const lang = node.lang?.trim() ?? "";
  const codeWidth = Math.max(20, maxWidth - 4);
  const rawLines = (node.value ?? "").split("\n");
  const displayLines: { readonly text: string; readonly cont: boolean }[] = [];
  for (const raw of rawLines) {
    const wrapped = wrapTextByWidth(raw, codeWidth);
    for (let i = 0; i < wrapped.length; i += 1) {
      displayLines.push({ text: wrapped[i]!, cont: i > 0 });
    }
  }

  return (
    <Box key={key} flexDirection="column">
      {lang ? (
        <Text color={theme.secondaryText} dimColor>
          {`╭─ ${lang}`}
        </Text>
      ) : null}
      {displayLines.map((entry, idx) => {
        const tokens = tokenizeCodeLine(entry.text, lang);
        return (
          <Text key={`${key}-l-${idx}`}>
            <Text color={theme.secondaryBorder}>{entry.cont ? "│  " : "│ "}</Text>
            {entry.text.length === 0 ? (
              <Text>{" "}</Text>
            ) : (
              tokens.map((tok, tidx) => {
                const styled = codeTokenColor(tok.kind, theme);
                return (
                  <Text
                    key={`${key}-l-${idx}-t-${tidx}`}
                    color={styled.color}
                    backgroundColor={styled.backgroundColor}
                  >
                    {tok.text}
                  </Text>
                );
              })
            )}
          </Text>
        );
      })}
    </Box>
  );
}

function renderBlock(node: MdNode, theme: ClaudeThemeTokens, maxWidth: number, key: string): ReactNode {
  switch (node.type) {
    case "paragraph":
      return (
        <Text key={key} color={theme.text} wrap="wrap">
          {renderInline(node.children, theme, key)}
        </Text>
      );
    case "heading": {
      const depth = node.depth ?? 1;
      return (
        <Text
          key={key}
          bold
          underline={depth === 1}
          color={depth === 1 ? theme.claude : depth === 2 ? theme.text : theme.permission}
          wrap="wrap"
        >
          {renderInline(node.children, theme, key)}
        </Text>
      );
    }
    case "code":
      return renderCodeBlock(node, theme, maxWidth, key);
    case "table":
      return renderTable(node, theme, maxWidth, key);
    case "list": {
      const items = node.children ?? [];
      const innerWidth = Math.max(16, maxWidth - 3);
      return (
        <Box key={key} flexDirection="column" marginLeft={1}>
          {items.map((item, idx) => {
            const isChecked = item.checked === true;
            const isUnchecked = item.checked === false;
            const bullet = node.ordered
              ? `${(node.start ?? 1) + idx}.`
              : isChecked
                ? "☑"
                : isUnchecked
                  ? "☐"
                  : "•";
            const bulletColor = isChecked ? theme.success : theme.secondaryText;
            const itemChildren = item.children ?? [];
            const firstPara = itemChildren[0];
            const rest = itemChildren.slice(1);
            return (
              <Box key={`${key}-i-${idx}`} flexDirection="column">
                <Box>
                  <Text color={bulletColor}>{`${bullet} `}</Text>
                  <Box flexShrink={1}>
                    {firstPara ? renderBlock(firstPara, theme, innerWidth, `${key}-i-${idx}-0`) : null}
                  </Box>
                </Box>
                {rest.length > 0 ? (
                  <Box flexDirection="column" marginLeft={2}>
                    {rest.map((sub, sidx) => (
                      <Box key={`${key}-i-${idx}-${sidx + 1}`} marginTop={sub.type === "list" ? 0 : 1}>
                        {renderBlock(sub, theme, Math.max(16, innerWidth - 2), `${key}-i-${idx}-${sidx + 1}`)}
                      </Box>
                    ))}
                  </Box>
                ) : null}
              </Box>
            );
          })}
        </Box>
      );
    }
    case "blockquote":
      return (
        <Box key={key} flexDirection="column" marginLeft={1}>
          {(node.children ?? []).map((child, idx) => (
            <Box key={`${key}-q-${idx}`} marginTop={idx > 0 ? 1 : 0}>
              <Text color={theme.secondaryBorder}>{"┃ "}</Text>
              <Box flexShrink={1}>
                {child.type === "paragraph" ? (
                  <Text color={theme.secondaryText} italic wrap="wrap">
                    {renderInline(child.children, theme, `${key}-q-${idx}-c`)}
                  </Text>
                ) : (
                  renderBlock(child, theme, Math.max(16, maxWidth - 3), `${key}-q-${idx}-c`)
                )}
              </Box>
            </Box>
          ))}
        </Box>
      );
    case "thematicBreak":
      return (
        <Text key={key} color={theme.secondaryBorder}>
          {"─".repeat(Math.max(10, Math.min(maxWidth, 72)))}
        </Text>
      );
    case "html":
      if (/<br\s*\/?>/i.test(node.value ?? "")) {
        return <Text key={key}>{" "}</Text>;
      }
      return null;
    default:
      if (node.children) {
        return (
          <Box key={key} flexDirection="column">
            {node.children.map((child, idx) => renderBlock(child, theme, maxWidth, `${key}-${idx}`))}
          </Box>
        );
      }
      if (node.value) {
        return (
          <Text key={key} color={theme.text} wrap="wrap">
            {node.value}
          </Text>
        );
      }
      return null;
  }
}

export const MarkdownBlock = memo(function MarkdownBlock({
  text,
  theme,
  maxWidth = 80,
}: {
  readonly text: string;
  readonly theme: ClaudeThemeTokens;
  readonly maxWidth?: number;
}) {
  const ast = parseMarkdownAst(text);
  const children = ast.children ?? [];
  if (children.length === 0) return null;
  return (
    <Box flexDirection="column">
      {children.map((node, idx) => {
        const rendered = renderBlock(node, theme, maxWidth, `md-${idx}`);
        if (!rendered) return null;
        return (
          <Box key={`wrap-${idx}`} marginTop={idx > 0 ? 1 : 0} flexDirection="column">
            {rendered}
          </Box>
        );
      })}
    </Box>
  );
});

export { padEndByWidth };
