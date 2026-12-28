import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput } from "ink";
import { topRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import {
  applyEffortToSelection,
  buildEffortSliderLayout,
  findModelEffortSpec,
  getCurrentEffortValue,
} from "../../state/modelOptions.ts";
import { EffortSummaryLine } from "./ModelPickerModal.tsx";
import type { MouseEventBus } from "../../platform/mouseInput.ts";
import { T3State, type ModelSelection, type ServerConfig } from "../../t3-bridge/index.ts";

export function EffortPickerModal({
  theme,
  cols,
  mouseBus,
  serverConfig,
  currentSelection,
  onSelect,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly mouseBus?: MouseEventBus;
  readonly serverConfig: ServerConfig | null;
  readonly currentSelection: ModelSelection;
  readonly onSelect: (selection: ModelSelection) => void;
  readonly onClose: () => void;
}) {
  const provider = useMemo(
    () => serverConfig?.providers.find((p) => p.instanceId === currentSelection.instanceId) ?? null,
    [serverConfig, currentSelection.instanceId],
  );
  const modelDisplayName = useMemo(() => {
    const match = provider?.models.find((m) => m.slug === currentSelection.model);
    return match?.name ?? currentSelection.model;
  }, [provider, currentSelection.model]);
  const providerLabel = useMemo(
    () =>
      provider
        ? T3State.ProviderInstanceDisplay.resolveProviderInstanceDisplayName(provider)
        : currentSelection.instanceId,
    [provider, currentSelection.instanceId],
  );

  const spec = useMemo(
    () => findModelEffortSpec(serverConfig, currentSelection.instanceId, currentSelection.model),
    [serverConfig, currentSelection.instanceId, currentSelection.model],
  );
  const currentEffortId = useMemo(
    () => getCurrentEffortValue(spec, currentSelection),
    [spec, currentSelection],
  );
  const choices = spec?.choices ?? [];

  const [idx, setIdx] = useState(() =>
    Math.max(
      0,
      choices.findIndex((c) => c.id === currentEffortId),
    ),
  );
  const initialAppliedRef = useRef(choices.length > 0);
  useEffect(() => {
    if (initialAppliedRef.current || choices.length === 0) return;
    initialAppliedRef.current = true;
    const match = choices.findIndex((c) => c.id === currentEffortId);
    if (match >= 0) setIdx(match);
  }, [choices, currentEffortId]);

  const clampedIdx = Math.min(idx, Math.max(0, choices.length - 1));

  useEffect(() => {
    if (!mouseBus || choices.length === 0) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setIdx((i) =>
          ev.direction === "up"
            ? Math.max(0, i - 1)
            : Math.min(choices.length - 1, i + 1),
        );
      }
    });
  }, [mouseBus, choices.length]);

  useInput((input, key) => {
    if (key.escape || input === "q") {
      onClose();
      return;
    }
    if (choices.length === 0) {
      if (key.return) onClose();
      return;
    }
    const num = Number(input);
    if (Number.isInteger(num) && num >= 1 && num <= Math.min(9, choices.length)) {
      setIdx(num - 1);
      return;
    }
    if (key.leftArrow || key.upArrow || input === "h" || input === "k") {
      setIdx((i) => Math.max(0, i - 1));
      return;
    }
    if (key.rightArrow || key.downArrow || input === "l" || input === "j") {
      setIdx((i) => Math.min(choices.length - 1, i + 1));
      return;
    }
    if (key.return) {
      const picked = choices[clampedIdx];
      if (!picked || !spec) return;
      onSelect(
        applyEffortToSelection({
          instanceId: currentSelection.instanceId,
          model: currentSelection.model,
          baseOptions: currentSelection.options,
          spec,
          effortId: picked.id,
        }),
      );
    }
  });

  const trackWidth = Math.min(54, Math.max(24, cols - 8));
  const layout = spec ? buildEffortSliderLayout(choices, clampedIdx, trackWidth) : null;
  const selectedChoice = choices[clampedIdx] ?? null;

  const labelNodes = useMemo(() => {
    if (!layout) return null;
    let cursor = 0;
    return layout.stops.map((stop) => {
      const gap = Math.max(0, stop.startCol - cursor);
      cursor = stop.startCol + stop.text.length;
      return (
        <Fragment key={stop.id}>
          {gap > 0 ? " ".repeat(gap) : null}
          <Text
            color={stop.selected ? theme.permission : theme.secondaryText}
            bold={stop.selected}
          >
            {stop.text}
          </Text>
        </Fragment>
      );
    });
  }, [layout, theme.permission, theme.secondaryText]);

  return (
    <Box flexDirection="column" width={cols}>
      <Text color={theme.secondaryBorder}>{topRule(cols)}</Text>
      <Box flexDirection="column" paddingX={2}>
        <Text color={theme.text} bold>
          Effort
        </Text>
        <Text color={theme.secondaryText} wrap="truncate">
          {`${modelDisplayName} · ${providerLabel}`}
        </Text>

        {!spec || !layout || !selectedChoice ? (
          <Box flexDirection="column" marginTop={1}>
            <Text color={theme.secondaryText}>
              {serverConfig
                ? `Model "${modelDisplayName}" has no adjustable reasoning effort.`
                : "Loading provider catalog from T3 server..."}
            </Text>
            <Box marginTop={1}>
              <Text color={theme.secondaryText}>enter or esc to close</Text>
            </Box>
          </Box>
        ) : (
          <>
            <Box flexDirection="column" marginTop={1}>
              <Text color={theme.secondaryText}>
                {`Faster${" ".repeat(Math.max(1, layout.width - "Faster".length - "Smarter".length))}Smarter`}
              </Text>
              <Text>
                <Text color={theme.secondaryBorder}>{layout.railBefore}</Text>
                <Text color={theme.permission} bold>
                  {"▲"}
                </Text>
                <Text color={theme.secondaryBorder}>{layout.railAfter}</Text>
              </Text>
              <Text>{labelNodes}</Text>
            </Box>

            <Box marginTop={1}>
              <EffortSummaryLine
                theme={theme}
                spec={spec}
                selectedEffortId={selectedChoice.id}
                hint=""
                showCurrentCheck
                currentEffortId={currentEffortId}
              />
            </Box>

            <Box marginTop={1}>
              <Text color={theme.secondaryText} wrap="truncate">
                {"←/→ to adjust · enter to confirm · esc to cancel"}
              </Text>
            </Box>
          </>
        )}
      </Box>
    </Box>
  );
}
