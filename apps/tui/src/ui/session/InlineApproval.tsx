import { useState } from "react";
import { Box, Text, useInput } from "ink";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import type { PendingApprovalCard } from "../../state/sessionProjection.ts";
import type { ProviderApprovalDecision, RuntimeRequestId } from "../../t3-bridge/index.ts";

export function InlineApproval({
  theme,
  cols,
  approval,
  activeInput,
  onRespond,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly approval: PendingApprovalCard;
  readonly activeInput: boolean;
  readonly onRespond: (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => void;
}) {
  const [idx, setIdx] = useState(0);

  useInput(
    (input, key) => {
      if (!activeInput) return;
      const num = Number(input);
      if (Number.isInteger(num) && num >= 1 && num <= approval.options.length) {
        const picked = approval.options[num - 1];
        if (picked) onRespond(approval.requestId, picked.decision);
        return;
      }
      if (key.downArrow) {
        setIdx((i) => Math.min(approval.options.length - 1, i + 1));
        return;
      }
      if (key.upArrow) {
        setIdx((i) => Math.max(0, i - 1));
        return;
      }
      if (key.return) {
        const picked = approval.options[idx];
        if (picked) onRespond(approval.requestId, picked.decision);
      }
    },
    { isActive: activeInput },
  );

  const innerCols = Math.max(30, cols - 4);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.permission} paddingX={1} marginY={1}>
      <Text color={theme.permission} bold>
        {`${CLAUDE_GLYPHS.bullet} ${approval.title}`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(innerCols)}</Text>
      <Box marginBottom={1}>
        <Text color={theme.text} wrap="wrap">
          {approval.detail}
        </Text>
      </Box>
      {approval.options.map((opt, i) => {
        const selected = i === idx;
        return (
          <Text key={`${opt.decision}-${i}`} color={selected ? theme.permission : theme.text} bold={selected}>
            {`${selected ? CLAUDE_GLYPHS.prompt : " "} ${i + 1}. ${opt.label}`}
          </Text>
        );
      })}
      <Text color={theme.secondaryText}>
        {"\n"}(Press 1-{approval.options.length} or ↑/↓ + Enter · synced with T3 Code mobile app)
      </Text>
    </Box>
  );
}
