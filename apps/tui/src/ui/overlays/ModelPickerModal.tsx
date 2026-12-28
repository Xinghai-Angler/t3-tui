import { useEffect, useMemo, useState } from "react";
import { Box, Text, useInput } from "ink";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { formatProviderBadge } from "../../state/hubProjection.ts";
import type { MouseEventBus } from "../../platform/mouseInput.ts";
import type { ModelSelection, ProviderInstanceId, ServerConfig } from "../../t3-bridge/index.ts";

export interface ModelPickerOption {
  readonly instanceId: ProviderInstanceId;
  readonly providerBadge: string;
  readonly modelSlug: string;
  readonly modelName: string;
}

export function buildModelOptions(config: ServerConfig | null): readonly ModelPickerOption[] {
  if (!config) return [];
  const options: ModelPickerOption[] = [];
  for (const provider of config.providers) {
    if (!provider.enabled) continue;
    const badge = formatProviderBadge(provider.instanceId);
    for (const model of provider.models) {
      if (model.isLegacy) continue;
      options.push({
        instanceId: provider.instanceId,
        providerBadge: badge,
        modelSlug: model.slug,
        modelName: model.name,
      });
    }
  }
  return options;
}

export function ModelPickerModal({
  theme,
  cols,
  rows,
  mouseBus,
  serverConfig,
  currentInstanceId,
  currentModel,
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
  readonly onSelect: (selection: ModelSelection) => void;
  readonly onClose: () => void;
}) {
  const allOptions = useMemo(() => buildModelOptions(serverConfig), [serverConfig]);
  const [filter, setFilter] = useState("");
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((opt) =>
      `${opt.providerBadge} ${opt.instanceId} ${opt.modelSlug} ${opt.modelName}`
        .toLowerCase()
        .includes(q),
    );
  }, [allOptions, filter]);

  const initialIdx = Math.max(
    0,
    filtered.findIndex(
      (opt) => opt.instanceId === currentInstanceId && opt.modelSlug === currentModel,
    ),
  );
  const [idx, setIdx] = useState(initialIdx);

  const clampedIdx = Math.min(idx, Math.max(0, filtered.length - 1));

  useEffect(() => {
    if (!mouseBus) return;
    return mouseBus.subscribe((ev) => {
      if (ev.kind === "wheel") {
        setIdx((i) =>
          ev.direction === "up"
            ? Math.max(0, i - 1)
            : Math.min(Math.max(0, filtered.length - 1), i + 1),
        );
      }
    });
  }, [mouseBus, filtered.length]);

  useInput((input, key) => {
    if (key.escape) {
      if (filter) setFilter("");
      else onClose();
      return;
    }
    if (key.downArrow) {
      setIdx(Math.min(Math.max(0, filtered.length - 1), clampedIdx + 1));
      return;
    }
    if (key.upArrow) {
      setIdx(Math.max(0, clampedIdx - 1));
      return;
    }
    if (key.return) {
      const picked = filtered[clampedIdx];
      if (picked) {
        onSelect({
          instanceId: picked.instanceId,
          model: picked.modelSlug,
          options: [],
        });
      }
      return;
    }
    if (key.backspace || key.delete) {
      setFilter((f) => f.slice(0, -1));
      setIdx(0);
      return;
    }
    if (!key.ctrl && !key.meta && input) {
      setFilter((f) => f + input);
      setIdx(0);
    }
  });

  const width = Math.min(82, Math.max(44, cols - 6));
  const maxVisible = Math.max(5, rows - 10);
  const start = Math.max(0, clampedIdx - Math.floor(maxVisible / 2));
  const visible = filtered.slice(start, start + maxVisible);

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text color={theme.claude} bold>
        {`${CLAUDE_GLYPHS.bullet} Select Provider & Model`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>
      <Box>
        <Text color={theme.secondaryText}>{"Filter: "}</Text>
        <Text color={theme.text}>{filter}</Text>
        <Text color={theme.claude}>_</Text>
      </Box>
      <Box flexDirection="column" marginY={1}>
        {visible.length === 0 ? (
          <Text color={theme.secondaryText}>
            {serverConfig ? "No matching models." : "Loading provider catalogs from T3 server..."}
          </Text>
        ) : (
          visible.map((opt, i) => {
            const absIdx = start + i;
            const selected = absIdx === clampedIdx;
            const isCurrent =
              opt.instanceId === currentInstanceId && opt.modelSlug === currentModel;
            return (
              <Text
                key={`${opt.instanceId}:${opt.modelSlug}`}
                wrap="truncate"
                backgroundColor={selected ? theme.userMessageBackground : undefined}
              >
                <Text color={selected ? theme.claude : theme.secondaryText}>
                  {selected ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                </Text>
                <Text color={theme.inlineCode}>{`[${opt.providerBadge}]`.padEnd(10)}</Text>
                <Text color={theme.text} bold={selected}>
                  {opt.modelName}
                </Text>
                <Text color={theme.secondaryText}>{` (${opt.modelSlug})`}</Text>
                {isCurrent ? <Text color={theme.success}>{"  ● current"}</Text> : null}
              </Text>
            );
          })
        )}
      </Box>
      <Text color={theme.secondaryText}>↑/↓ select · Enter apply · Esc close</Text>
    </Box>
  );
}
