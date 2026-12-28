import assert from "node:assert/strict";
import { describe, it } from "node:test";
import stringWidth from "string-width";
import {
  extractPlainText,
  layoutMarkdownTable,
  parseMarkdownAst,
  wrapTextByWidth,
} from "../src/ui/session/markdown.tsx";
import { computeInlineDiffWords, tokenizeCodeLine } from "../src/ui/session/codeHighlight.ts";

describe("markdown", () => {
  it("parses headings, inline code, GFM tables, lists, and CJK emphasis", () => {
    const md = [
      "# Title",
      "",
      "使用 `inline()` 与**加粗**文本",
      "",
      "- item 1",
      "- [x] done",
      "",
      "| Col | Val |",
      "| --- | --- |",
      "| A   | 1   |",
    ].join("\n");

    const ast = parseMarkdownAst(md);
    const types = (ast.children ?? []).map((n) => n.type);
    assert.deepEqual(types, ["heading", "paragraph", "list", "table"]);

    const paraChildren = ast.children?.[1]?.children ?? [];
    assert.ok(paraChildren.some((n) => n.type === "inlineCode" && n.value === "inline()"));
    assert.ok(paraChildren.some((n) => n.type === "strong"));
  });

  it("extracts nested bold/inlineCode/link text inside table cells", () => {
    const ast = parseMarkdownAst(
      "| 主题 | 说明 |\n| --- | --- |\n| **核心** | 使用 `foo()` 见 [文档](https://example.com) |",
    );
    const table = ast.children?.[0];
    assert.equal(table?.type, "table");
    const cell = table?.children?.[1]?.children?.[1];
    assert.equal(extractPlainText(cell?.children), "使用 foo() 见 文档");
  });

  it("wraps CJK text strictly within display width and clamps wide tables", () => {
    const wrapped = wrapTextByWidth("你好世界ABCD", 5);
    assert.deepEqual(wrapped, ["你好", "世界A", "BCD"]);
    for (const line of wrapped) {
      assert.ok(stringWidth(line) <= 5);
    }

    const ast = parseMarkdownAst(
      [
        "| 问题 | 非常长的说明内容 | 建议方案 |",
        "| --- | --- | --- |",
        "| 播报逻辑重复 | `speech` 和 `mira_chat` 都实现了文本解析、预置 WAV、优先级和去重 | 抽离公共模块 |",
      ].join("\n"),
    );
    const table = ast.children?.[0]!;
    const layout = layoutMarkdownTable(table, 40);
    const totalRenderedWidth =
      layout.colWidths.reduce((a, b) => a + b, 0) + layout.colWidths.length * 3 + 1;
    assert.ok(totalRenderedWidth <= 40);
    assert.ok(layout.bodyRows[0]![1]!.length >= 2);
  });

  it("tokenizes TS, C++, Mermaid, and diff code lines", () => {
    const tsTokens = tokenizeCodeLine('const x = 42; // comment "ignored"', "ts");
    assert.deepEqual(
      tsTokens.filter((t) => t.kind !== "plain").map((t) => [t.text, t.kind]),
      [
        ["const", "keyword"],
        ["42", "number"],
        ['// comment "ignored"', "comment"],
      ],
    );

    const cppTokens = tokenizeCodeLine('std::string s = "hi";', "cpp");
    assert.ok(cppTokens.some((t) => t.text === "std" && t.kind === "keyword"));
    assert.ok(cppTokens.some((t) => t.text === '"hi"' && t.kind === "string"));

    const mmdTokens = tokenizeCodeLine("flowchart TD %% diagram", "mermaid");
    assert.ok(mmdTokens.some((t) => t.text === "flowchart" && t.kind === "keyword"));
    assert.ok(mmdTokens.some((t) => t.text === "TD" && t.kind === "keyword"));
    assert.ok(mmdTokens.some((t) => t.text === "%% diagram" && t.kind === "comment"));

    assert.deepEqual(tokenizeCodeLine("+added line", "diff"), [
      { text: "+added line", kind: "diffAdd" },
    ]);
    assert.deepEqual(tokenizeCodeLine("-removed line", "diff"), [
      { text: "-removed line", kind: "diffDel" },
    ]);
    assert.deepEqual(tokenizeCodeLine("@@ -1,2 +1,3 @@", "diff"), [
      { text: "@@ -1,2 +1,3 @@", kind: "diffHunk" },
    ]);

    const bashUrlTokens = tokenizeCodeLine("curl https://example.com/api", "bash");
    assert.equal(
      bashUrlTokens.some((t) => t.kind === "comment"),
      false,
    );
    const tsUrlTokens = tokenizeCodeLine("const u = https://example.com/api // note", "ts");
    assert.deepEqual(
      tsUrlTokens.filter((t) => t.kind === "comment").map((t) => t.text),
      ["// note"],
    );
  });

  it("computes inline word-diff splits for ASCII, CJK, and rejects unrelated lines", () => {
    assert.deepEqual(
      computeInlineDiffWords('console.log("Hello, World!");', 'console.log("Hello, Claude!");'),
      {
        removed: { prefix: 'console.log("Hello, ', changed: "World", suffix: '!");' },
        added: { prefix: 'console.log("Hello, ', changed: "Claude", suffix: '!");' },
      },
    );
    assert.deepEqual(computeInlineDiffWords("你好世界", "你好终端"), {
      removed: { prefix: "你好", changed: "世界", suffix: "" },
      added: { prefix: "你好", changed: "终端", suffix: "" },
    });
    assert.equal(computeInlineDiffWords("alpha", "zzzzz"), null);
    assert.equal(computeInlineDiffWords("same", "same"), null);
  });
});
