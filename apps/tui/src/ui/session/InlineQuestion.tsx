import { useRef, useState } from "react";
import { Box, Text, useInput, type DOMElement } from "ink";
import stringWidth from "string-width";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { TerminalCursorAnchor } from "../hooks/TerminalCursorAnchor.tsx";
import type { PendingQuestionCard } from "../../state/sessionProjection.ts";
import type { ProviderUserInputAnswers, RuntimeRequestId } from "../../t3-bridge/index.ts";

export function InlineQuestion({
  theme,
  cols,
  rows,
  card,
  activeInput,
  onSubmit,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly card: PendingQuestionCard;
  readonly activeInput: boolean;
  readonly onSubmit: (requestId: RuntimeRequestId, answers: ProviderUserInputAnswers) => void;
}) {
  const customRef = useRef<DOMElement>(null);
  const [qIdx, setQIdx] = useState(0);
  const [optIdx, setOptIdx] = useState(0);
  const [customText, setCustomText] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [multiSelected, setMultiSelected] = useState<Set<string>>(new Set());

  const question = card.questions[qIdx];
  const hasOptions = Boolean(question && question.options.length > 0);
  const totalRows = (question?.options.length ?? 0) + (question?.allowCustomAnswer !== false ? 1 : 0);
  const onCustomRow = question ? optIdx >= question.options.length : true;

  const commitQuestion = (answerValue: string | string[]) => {
    if (!question) return;
    const nextAnswers = { ...answers, [question.id]: answerValue };
    setAnswers(nextAnswers);
    if (qIdx + 1 < card.questions.length) {
      setQIdx(qIdx + 1);
      setOptIdx(0);
      setCustomText("");
      setMultiSelected(new Set());
    } else {
      onSubmit(card.requestId, nextAnswers as ProviderUserInputAnswers);
    }
  };

  useInput(
    (input, key) => {
      if (!activeInput || !question) return;

      if (!onCustomRow && hasOptions) {
        const num = Number(input);
        if (Number.isInteger(num) && num >= 1 && num <= question.options.length && !question.multiSelect) {
          const picked = question.options[num - 1];
          if (picked) commitQuestion(picked.value ?? picked.label);
          return;
        }
      }

      if (key.downArrow) {
        setOptIdx((i) => Math.min(Math.max(0, totalRows - 1), i + 1));
        return;
      }
      if (key.upArrow) {
        setOptIdx((i) => Math.max(0, i - 1));
        return;
      }
      if (question.multiSelect && !onCustomRow && input === " ") {
        const picked = question.options[optIdx];
        if (picked) {
          const val = picked.value ?? picked.label;
          setMultiSelected((prev) => {
            const next = new Set(prev);
            if (next.has(val)) next.delete(val);
            else next.add(val);
            return next;
          });
        }
        return;
      }
      if (key.return) {
        if (onCustomRow) {
          if (customText.trim()) commitQuestion(customText.trim());
        } else if (question.multiSelect) {
          commitQuestion([...multiSelected]);
        } else {
          const picked = question.options[optIdx];
          if (picked) commitQuestion(picked.value ?? picked.label);
        }
        return;
      }
      if (onCustomRow) {
        if (key.backspace || key.delete) setCustomText((t) => t.slice(0, -1));
        else if (!key.ctrl && !key.meta && input) setCustomText((t) => t + input);
      }
    },
    { isActive: activeInput },
  );

  if (!question) return null;
  const innerCols = Math.max(30, cols - 4);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.suggestion} paddingX={1}>
      <Text color={theme.suggestion} bold>
        {`${CLAUDE_GLYPHS.bullet} ${question.header} (${qIdx + 1}/${card.questions.length})`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(innerCols)}</Text>
      <Box marginBottom={1}>
        <Text color={theme.text} wrap="wrap">
          {question.question}
        </Text>
      </Box>
      {question.options.map((opt, i) => {
        const val = opt.value ?? opt.label;
        const selected = i === optIdx;
        const checked = multiSelected.has(val);
        const prefix = question.multiSelect ? (checked ? "[x] " : "[ ] ") : `${i + 1}. `;
        return (
          <Text key={val} color={selected ? theme.suggestion : theme.text} bold={selected} wrap="wrap">
            {`${selected ? CLAUDE_GLYPHS.prompt : " "} ${prefix}${opt.label}`}
            {opt.description ? <Text color={theme.secondaryText}>{` — ${opt.description}`}</Text> : null}
          </Text>
        );
      })}
      {question.allowCustomAnswer !== false ? (
        <>
          <Box ref={customRef}>
            <Text color={onCustomRow ? theme.suggestion : theme.secondaryText}>
              {`${onCustomRow ? CLAUDE_GLYPHS.prompt : " "} Other: `}
            </Text>
            <Text color={theme.text}>{customText}</Text>
          </Box>
          {activeInput && onCustomRow ? (
            <TerminalCursorAnchor
              containerRef={customRef}
              relX={stringWidth(`${CLAUDE_GLYPHS.prompt} Other: `) + stringWidth(customText)}
              relY={0}
              maxCols={cols}
              maxRows={rows}
            />
          ) : null}
        </>
      ) : null}
      <Text color={theme.secondaryText}>
        {question.multiSelect ? "Space toggle · ↑/↓ move · Enter submit" : "↑/↓ or 1-9 select · Enter submit"}
      </Text>
    </Box>
  );
}
