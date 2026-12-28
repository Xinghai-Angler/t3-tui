import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, type DOMElement } from "ink";
import stringWidth from "string-width";
import { CLAUDE_GLYPHS, topRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { TerminalCursorAnchor } from "../hooks/TerminalCursorAnchor.tsx";
import { formatProviderBadge } from "../../state/hubProjection.ts";
import {
  applyEffortToSelection,
  findModelEffortSpec,
  getCurrentEffortValue,
  getEffortGlyph,
  isHighCostEffort,
  stepEffortChoice,
  type EffortSpec,
} from "../../state/modelOptions.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";
import {
  T3State,
  type ModelSelection,
  type ProviderInstanceId,
  type ServerConfig,
} from "../../t3-bridge/index.ts";

export interface ModelPickerOption {
  readonly instanceId: ProviderInstanceId;
  readonly providerBadge: string;
  readonly providerLabel: string;
  readonly modelSlug: string;
  readonly modelName: string;
}

export interface ProviderChannelOption {
  readonly instanceId: ProviderInstanceId;
  readonly driver: string;
  readonly displayName: string;
  readonly models: readonly ModelPickerOption[];
}

export function buildProviderChannels(config: ServerConfig | null): readonly ProviderChannelOption[] {
  if (!config) return [];
  const channels: ProviderChannelOption[] = [];
  for (const provider of config.providers) {
    if (!provider.enabled) continue;
    const providerLabel = T3State.ProviderInstanceDisplay.resolveProviderInstanceDisplayName(provider);
    const providerBadge = formatProviderBadge(provider.instanceId, config.providers);
    const models: ModelPickerOption[] = [];
    for (const model of provider.models) {
      if (model.isLegacy) continue;
      models.push({
        instanceId: provider.instanceId,
        providerBadge,
        providerLabel,
        modelSlug: model.slug,
        modelName: model.name,
      });
    }
    if (models.length === 0) continue;
    channels.push({
      instanceId: provider.instanceId,
      driver: provider.driver,
      displayName: providerLabel,
      models,
    });
  }
  return channels;
}

export function EffortSummaryLine({
  theme,
  spec,
  selectedEffortId,
  hint = "←/→ to adjust",
  showCurrentCheck = false,
  currentEffortId = null,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly spec: EffortSpec | null;
  readonly selectedEffortId: string | null;
  readonly hint?: string;
  readonly showCurrentCheck?: boolean;
  readonly currentEffortId?: string | null;
}) {
  if (!spec || spec.choices.length === 0) {
    return <Text color={theme.secondaryText}>Fixed effort for this model</Text>;
  }
  const foundIdx = selectedEffortId
    ? spec.choices.findIndex((c) => c.id === selectedEffortId)
    : -1;
  const choiceIdx = foundIdx >= 0 ? foundIdx : 0;
  const choice = spec.choices[choiceIdx]!;
  const glyph = getEffortGlyph(choice.id, choiceIdx, spec.choices.length);
  const isDefault = choice.id === spec.defaultValue;
  const isCurrent = Boolean(showCurrentCheck && currentEffortId && choice.id === currentEffortId);

  return (
    <Box flexDirection="column">
      <Text wrap="truncate">
        <Text color={theme.claude}>{glyph}</Text>
        <Text color={theme.text}>{` ${choice.label} effort`}</Text>
        {isDefault ? <Text color={theme.secondaryText}>{" (default)"}</Text> : null}
        {isCurrent ? <Text color={theme.success}>{` ${CLAUDE_GLYPHS.check}`}</Text> : null}
        {hint ? <Text color={theme.secondaryText}>{`  ${hint}`}</Text> : null}
      </Text>
      {isHighCostEffort(choice.id) ? (
        <Text color={theme.secondaryText} wrap="truncate">
          May use excessive tokens resulting in long response times. Use sparingly.
        </Text>
      ) : null}
    </Box>
  );
}

function findInitialChannelAndModel(
  channels: readonly ProviderChannelOption[],
  currentInstanceId: string,
  currentModel: string,
): { readonly channelIdx: number; readonly modelIdx: number } {
  const chIdx = channels.findIndex((ch) => ch.instanceId === currentInstanceId);
  if (chIdx < 0) return { channelIdx: 0, modelIdx: 0 };
  const mIdx = channels[chIdx]!.models.findIndex((m) => m.modelSlug === currentModel);
  return { channelIdx: chIdx, modelIdx: Math.max(0, mIdx) };
}

export function ModelPickerModal({
  theme,
  cols,
  rows,
  mouseBus,
  serverConfig,
  currentInstanceId,
  currentModel,
  currentSelection,
  onSelect,
  onClose,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly mouseBus?: MouseEventBus;
  readonly serverConfig: ServerConfig | null;
  readonly currentInstanceId: string;
  readonly currentModel: string;
  readonly currentSelection?: ModelSelection | null;
  readonly onSelect: (selection: ModelSelection) => void;
  readonly onClose: () => void;
}) {
  const channels = useMemo(() => buildProviderChannels(serverConfig), [serverConfig]);
  const allOptions = useMemo(() => channels.flatMap((ch) => ch.models), [channels]);

  const initialPos = findInitialChannelAndModel(channels, currentInstanceId, currentModel);
  const [channelIdx, setChannelIdx] = useState(initialPos.channelIdx);
  const [idx, setIdx] = useState(initialPos.modelIdx);
  const [filterMode, setFilterMode] = useState(false);
  const [filter, setFilter] = useState("");
  const [effortOverride, setEffortOverride] = useState<string | null>(null);

  const initialAppliedRef = useRef(channels.length > 0);
  const filterRef = useRef<DOMElement>(null);
  useEffect(() => {
    if (initialAppliedRef.current || channels.length === 0) return;
    initialAppliedRef.current = true;
    const pos = findInitialChannelAndModel(channels, currentInstanceId, currentModel);
    setChannelIdx(pos.channelIdx);
    setIdx(pos.modelIdx);
  }, [channels, currentInstanceId, currentModel]);

  const isFiltering = filterMode || filter.length > 0;
  const clampedChannelIdx = Math.min(channelIdx, Math.max(0, channels.length - 1));
  const activeChannel = channels[clampedChannelIdx] ?? null;

  const activeList = useMemo(() => {
    if (isFiltering) {
      const q = filter.trim().toLowerCase();
      if (!q) return allOptions;
      return allOptions.filter((opt) =>
        `${opt.providerLabel} ${opt.providerBadge} ${opt.instanceId} ${opt.modelSlug} ${opt.modelName}`
          .toLowerCase()
          .includes(q),
      );
    }
    return activeChannel?.models ?? [];
  }, [isFiltering, filter, allOptions, activeChannel]);

  const clampedIdx = Math.min(idx, Math.max(0, activeList.length - 1));
  const highlighted = activeList[clampedIdx] ?? null;
  const highlightedIsCurrent = Boolean(
    highlighted &&
      highlighted.instanceId === currentInstanceId &&
      highlighted.modelSlug === currentModel,
  );
  const highlightedSpec = useMemo(
    () =>
      highlighted
        ? findModelEffortSpec(serverConfig, highlighted.instanceId, highlighted.modelSlug)
        : null,
    [serverConfig, highlighted?.instanceId, highlighted?.modelSlug],
  );
  const selectedEffortId =
    highlightedSpec &&
    effortOverride &&
    highlightedSpec.choices.some((c) => c.id === effortOverride)
      ? effortOverride
      : highlightedIsCurrent
        ? getCurrentEffortValue(highlightedSpec, currentSelection)
        : (highlightedSpec?.defaultValue ?? null);

  const maxVisible = Math.min(8, Math.max(4, rows - 15));
  const start = Math.max(
    0,
    Math.min(
      Math.max(0, activeList.length - maxVisible),
      clampedIdx - Math.floor(maxVisible / 2),
    ),
  );
  const visible = activeList.slice(start, start + maxVisible);
  const hiddenAbove = start;
  const hiddenBelow = Math.max(0, activeList.length - (start + visible.length));

  useEffect(() => {
    if (!mouseBus) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setEffortOverride(null);
        setIdx((i) =>
          ev.direction === "up"
            ? Math.max(0, i - 1)
            : Math.min(Math.max(0, activeList.length - 1), i + 1),
        );
      }
    });
  }, [mouseBus, activeList.length]);

  const restoreToCurrent = () => {
    const pos = findInitialChannelAndModel(channels, currentInstanceId, currentModel);
    setChannelIdx(pos.channelIdx);
    setIdx(pos.modelIdx);
    setEffortOverride(null);
  };

  useInput((input, key) => {
    if (key.leftArrow || key.rightArrow) {
      if (highlightedSpec) {
        const nextEffort = stepEffortChoice(
          highlightedSpec,
          selectedEffortId,
          key.leftArrow ? -1 : 1,
        );
        if (nextEffort !== null) setEffortOverride(nextEffort);
      }
      return;
    }
    if (key.downArrow) {
      setEffortOverride(null);
      setIdx(Math.min(Math.max(0, activeList.length - 1), clampedIdx + 1));
      return;
    }
    if (key.upArrow) {
      setEffortOverride(null);
      setIdx(Math.max(0, clampedIdx - 1));
      return;
    }
    if (key.return) {
      if (highlighted) {
        onSelect(
          applyEffortToSelection({
            instanceId: highlighted.instanceId,
            model: highlighted.modelSlug,
            baseOptions: highlightedIsCurrent ? currentSelection?.options : undefined,
            spec: highlightedSpec,
            effortId: selectedEffortId,
          }),
        );
      }
      return;
    }

    if (filterMode) {
      if (key.escape) {
        setFilterMode(false);
        setFilter("");
        restoreToCurrent();
        return;
      }
      if (key.backspace || key.delete) {
        if (filter.length === 0) {
          setFilterMode(false);
          restoreToCurrent();
        } else {
          setFilter((f) => f.slice(0, -1));
          setIdx(0);
          setEffortOverride(null);
        }
        return;
      }
      if (!key.ctrl && !key.meta && input) {
        setFilter((f) => f + input);
        setIdx(0);
        setEffortOverride(null);
      }
      return;
    }

    if (key.escape || input === "q") {
      onClose();
      return;
    }
    if (input.startsWith("/")) {
      setFilterMode(true);
      setFilter(input.slice(1));
      setIdx(0);
      setEffortOverride(null);
      return;
    }
    if (key.tab && channels.length > 1) {
      const delta = key.shift ? -1 : 1;
      const nextChIdx = (clampedChannelIdx + delta + channels.length) % channels.length;
      const nextCh = channels[nextChIdx]!;
      const curIdxInCh =
        nextCh.instanceId === currentInstanceId
          ? Math.max(
              0,
              nextCh.models.findIndex((m) => m.modelSlug === currentModel),
            )
          : 0;
      setChannelIdx(nextChIdx);
      setIdx(curIdxInCh);
      setEffortOverride(null);
      return;
    }
    if (input === "j") {
      setEffortOverride(null);
      setIdx(Math.min(Math.max(0, activeList.length - 1), clampedIdx + 1));
      return;
    }
    if (input === "k") {
      setEffortOverride(null);
      setIdx(Math.max(0, clampedIdx - 1));
      return;
    }
    const num = Number(input);
    if (Number.isInteger(num) && num >= 1 && num <= Math.min(9, activeList.length)) {
      setIdx(num - 1);
      setEffortOverride(null);
    }
  });

  const maxNameLen = Math.min(
    32,
    Math.max(
      10,
      ...visible.map((o) => {
        const isCur = o.instanceId === currentInstanceId && o.modelSlug === currentModel;
        return o.modelName.length + (isCur ? 2 : 0);
      }),
    ),
  );
  const footerParts = ["↑/↓ to navigate"];
  if (isFiltering) {
    if (highlightedSpec) footerParts.push("←/→ effort");
    footerParts.push("enter to confirm", "esc clear");
  } else {
    if (highlightedSpec) footerParts.push("←/→ effort");
    if (channels.length > 1) footerParts.push("tab channel");
    footerParts.push("/ filter", "enter to confirm", "esc to cancel");
  }

  return (
    <Box flexDirection="column" width={cols}>
      <Text color={theme.secondaryBorder}>{topRule(cols)}</Text>
      <Box flexDirection="column" paddingX={2}>
        <Text color={theme.text} bold>
          Select model
        </Text>
        <Text color={theme.secondaryText} wrap="truncate">
          Switch provider channel, model, and effort for this thread.
        </Text>

        {!isFiltering && channels.length > 1 ? (
          <Box marginTop={1}>
            <Text wrap="truncate">
              {channels.map((ch, i) => {
                const active = i === clampedChannelIdx;
                return (
                  <Fragment key={ch.instanceId}>
                    {i > 0 ? <Text color={theme.secondaryText}>{"   "}</Text> : null}
                    <Text
                      color={active ? theme.text : theme.secondaryText}
                      bold={active}
                      underline={active}
                    >
                      {ch.displayName}
                    </Text>
                  </Fragment>
                );
              })}
            </Text>
          </Box>
        ) : null}

        {isFiltering ? (
          <>
            <Box ref={filterRef} marginTop={1}>
              <Text color={theme.text} bold>{"/ "}</Text>
              <Text color={theme.text}>{filter}</Text>
            </Box>
            {filterMode ? (
              <TerminalCursorAnchor
                containerRef={filterRef}
                relX={2 + stringWidth(filter)}
                relY={0}
                maxCols={cols}
                maxRows={rows}
              />
            ) : null}
          </>
        ) : null}

        <Box flexDirection="column" marginTop={1}>
          {visible.length === 0 ? (
            <Text color={theme.secondaryText}>
              {serverConfig ? "No matching models." : "Loading provider catalogs from T3 server..."}
            </Text>
          ) : (
            <>
              {hiddenAbove > 0 ? (
                <Text color={theme.secondaryText}>{`  ↑ ${hiddenAbove} more`}</Text>
              ) : null}
              {visible.map((opt, i) => {
                const absIdx = start + i;
                const selected = absIdx === clampedIdx;
                const isCurrent =
                  opt.instanceId === currentInstanceId && opt.modelSlug === currentModel;
                const usedNameCols = opt.modelName.length + (isCurrent ? 2 : 0);
                const padSpaces = " ".repeat(Math.max(2, maxNameLen - usedNameCols + 2));
                return (
                  <Text key={`${opt.instanceId}:${opt.modelSlug}`} wrap="truncate">
                    <Text color={selected ? theme.permission : theme.secondaryText} bold={selected}>
                      {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                    </Text>
                    <Text color={theme.secondaryText}>
                      {`${absIdx + 1}. `}
                    </Text>
                    <Text
                      color={isCurrent ? theme.success : theme.text}
                      bold={selected || isCurrent}
                    >
                      {opt.modelName}
                    </Text>
                    {isCurrent ? (
                      <Text color={theme.success}>{` ${CLAUDE_GLYPHS.check}`}</Text>
                    ) : null}
                    <Text color={theme.secondaryText}>
                      {`${padSpaces}${opt.modelSlug}${isFiltering ? ` · ${opt.providerLabel}` : ""}`}
                    </Text>
                  </Text>
                );
              })}
              {hiddenBelow > 0 ? (
                <Text color={theme.secondaryText}>{`  ↓ ${hiddenBelow} more`}</Text>
              ) : null}
            </>
          )}
        </Box>

        <Box marginTop={1}>
          <EffortSummaryLine
            theme={theme}
            spec={highlightedSpec}
            selectedEffortId={selectedEffortId}
          />
        </Box>

        <Box marginTop={1}>
          <Text color={theme.secondaryText} wrap="truncate">
            {footerParts.join(" · ")}
          </Text>
        </Box>
      </Box>
    </Box>
  );
}
