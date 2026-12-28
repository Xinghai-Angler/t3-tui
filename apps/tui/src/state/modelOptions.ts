import {
  T3State,
  type ModelSelection,
  type ProviderInstanceId,
  type ProviderOptionSelection,
  type ServerConfig,
} from "../t3-bridge/index.ts";

export interface EffortOption {
  readonly id: string;
  readonly label: string;
  readonly isDefault?: boolean;
}

export interface EffortSpec {
  readonly descriptorId: string;
  readonly label: string;
  readonly choices: readonly EffortOption[];
  readonly defaultValue: string | null;
}

const REASONING_OPTION_IDS = new Set<string>(
  T3State.ThreadExecutionState.REASONING_EFFORT_OPTION_IDS,
);

export function findModelEffortSpec(
  config: ServerConfig | null,
  instanceId: string,
  modelSlug: string,
): EffortSpec | null {
  const provider = config?.providers.find((p) => p.instanceId === instanceId);
  const descriptors = provider?.models.find((m) => m.slug === modelSlug)?.capabilities?.optionDescriptors;
  if (!descriptors || descriptors.length === 0) return null;

  const descriptor =
    descriptors.find((d) => d.type === "select" && d.role === "reasoning") ??
    descriptors.find((d) => d.type === "select" && REASONING_OPTION_IDS.has(d.id));
  if (!descriptor || descriptor.type !== "select") return null;

  const injected = new Set(descriptor.promptInjectedValues ?? []);
  const choices: EffortOption[] = descriptor.options
    .filter((opt) => !injected.has(opt.id))
    .map((opt) => ({
      id: opt.id,
      label: opt.label,
      ...(opt.isDefault ? { isDefault: true } : {}),
    }));
  if (choices.length === 0) return null;

  const defaultValue =
    (descriptor.currentValue && choices.some((c) => c.id === descriptor.currentValue)
      ? descriptor.currentValue
      : undefined) ??
    choices.find((c) => c.isDefault)?.id ??
    choices[0]?.id ??
    null;

  return {
    descriptorId: descriptor.id,
    label: descriptor.label,
    choices,
    defaultValue,
  };
}

export function getCurrentEffortValue(
  spec: EffortSpec | null,
  selection?: ModelSelection | null,
): string | null {
  if (!spec) return null;
  const raw = selection?.options?.find((o) => o.id === spec.descriptorId)?.value;
  if (typeof raw === "string" && spec.choices.some((c) => c.id === raw)) {
    return raw;
  }
  return spec.defaultValue;
}

export function matchEffortChoice(spec: EffortSpec, rawInput: string): EffortOption | null {
  const q = rawInput.trim().toLowerCase();
  if (!q) return null;
  const exact = spec.choices.find(
    (c) => c.id.toLowerCase() === q || c.label.toLowerCase() === q,
  );
  if (exact) return exact;
  const prefix = spec.choices.filter(
    (c) => c.id.toLowerCase().startsWith(q) || c.label.toLowerCase().startsWith(q),
  );
  return prefix.length === 1 ? prefix[0]! : null;
}

export function applyEffortToSelection(input: {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
  readonly baseOptions?: readonly ProviderOptionSelection[];
  readonly spec: EffortSpec | null;
  readonly effortId: string | null;
}): ModelSelection {
  const options: ProviderOptionSelection[] = [];
  if (input.baseOptions) {
    for (const opt of input.baseOptions) {
      if (opt.id !== input.spec?.descriptorId) options.push(opt);
    }
  }
  if (
    input.spec &&
    input.effortId &&
    input.spec.choices.some((c) => c.id === input.effortId)
  ) {
    options.push({ id: input.spec.descriptorId, value: input.effortId });
  }
  return {
    instanceId: input.instanceId,
    model: input.model,
    options,
  };
}

const EFFORT_GLYPH_SCALE = ["○", "◐", "●", "◉", "◈"] as const;
const EFFORT_GLYPH_BY_ID: Readonly<Record<string, string>> = {
  none: "○",
  off: "○",
  minimal: "○",
  low: "○",
  medium: "◐",
  med: "◐",
  normal: "◐",
  default: "◐",
  high: "●",
  xhigh: "◉",
  extra: "◉",
  extra_high: "◉",
  "extra-high": "◉",
  max: "◈",
  persistent: "◈",
  ultra: "◈",
  ultrathink: "◈",
};
const HIGH_COST_EFFORTS = new Set(["max", "ultra", "ultrathink", "persistent"]);

export function getEffortGlyph(effortId: string, index?: number, total?: number): string {
  const key = effortId.trim().toLowerCase();
  const mapped = EFFORT_GLYPH_BY_ID[key];
  if (mapped) return mapped;
  if (index !== undefined && total !== undefined && total > 1) {
    const ratio = Math.max(0, Math.min(1, index / (total - 1)));
    return EFFORT_GLYPH_SCALE[Math.round(ratio * (EFFORT_GLYPH_SCALE.length - 1))] ?? "●";
  }
  return "●";
}

export function stepEffortChoice(
  spec: EffortSpec,
  currentEffortId: string | null,
  delta: -1 | 1,
): string | null {
  if (spec.choices.length === 0) return null;
  const found = currentEffortId ? spec.choices.findIndex((c) => c.id === currentEffortId) : -1;
  const cur = found >= 0 ? found : 0;
  const nextIdx = Math.max(0, Math.min(spec.choices.length - 1, cur + delta));
  return spec.choices[nextIdx]?.id ?? null;
}

export function isHighCostEffort(effortId: string | null | undefined): boolean {
  if (!effortId) return false;
  return HIGH_COST_EFFORTS.has(effortId.trim().toLowerCase());
}

export interface EffortSliderStop {
  readonly id: string;
  readonly text: string;
  readonly col: number;
  readonly startCol: number;
  readonly selected: boolean;
}

export interface EffortSliderLayout {
  readonly width: number;
  readonly cursorCol: number;
  readonly railBefore: string;
  readonly railAfter: string;
  readonly stops: readonly EffortSliderStop[];
}

export function buildEffortSliderLayout(
  choices: readonly EffortOption[],
  selectedIndex: number,
  trackWidth: number,
): EffortSliderLayout {
  const texts = choices.map((c) =>
    c.id.length <= 10 ? c.id.toLowerCase() : c.label.toLowerCase(),
  );
  const minRequired =
    texts.reduce((sum, t) => sum + t.length, 0) + Math.max(0, texts.length - 1);
  const width = Math.max(Math.max(1, trackWidth), minRequired);
  if (choices.length === 0) {
    return {
      width,
      cursorCol: 0,
      railBefore: "",
      railAfter: "─".repeat(Math.max(0, width - 1)),
      stops: [],
    };
  }

  const clampedSel = Math.max(0, Math.min(choices.length - 1, selectedIndex));
  const rawCols: number[] = [];
  if (choices.length === 1) {
    rawCols.push(Math.floor(width / 2));
  } else {
    const leftPad = Math.min(
      Math.floor((texts[0]?.length ?? 1) / 2),
      Math.floor((width - 1) / 3),
    );
    const rightPad = Math.min(
      Math.ceil((texts[texts.length - 1]?.length ?? 1) / 2),
      Math.floor((width - 1) / 3),
    );
    const usable = Math.max(1, width - 1 - leftPad - rightPad);
    for (let i = 0; i < choices.length; i += 1) {
      rawCols.push(leftPad + Math.round((usable * i) / (choices.length - 1)));
    }
  }

  const startCols = texts.map((text, i) =>
    Math.max(0, Math.min(width - text.length, Math.round((rawCols[i] ?? 0) - text.length / 2))),
  );
  for (let i = 1; i < startCols.length; i += 1) {
    const minStart = (startCols[i - 1] ?? 0) + (texts[i - 1]?.length ?? 0) + 1;
    if ((startCols[i] ?? 0) < minStart) startCols[i] = minStart;
  }
  const lastIdx = startCols.length - 1;
  const maxLastStart = Math.max(0, width - (texts[lastIdx]?.length ?? 0));
  if ((startCols[lastIdx] ?? 0) > maxLastStart) {
    startCols[lastIdx] = maxLastStart;
    for (let i = lastIdx - 1; i >= 0; i -= 1) {
      const maxStart = (startCols[i + 1] ?? 0) - (texts[i]?.length ?? 0) - 1;
      if ((startCols[i] ?? 0) > maxStart) startCols[i] = Math.max(0, maxStart);
    }
  }

  const stops: EffortSliderStop[] = choices.map((c, i) => ({
    id: c.id,
    text: texts[i] ?? c.id,
    col: Math.max(0, Math.min(width - 1, rawCols[i] ?? 0)),
    startCol: startCols[i] ?? 0,
    selected: i === clampedSel,
  }));
  const cursorCol = stops[clampedSel]?.col ?? 0;

  return {
    width,
    cursorCol,
    railBefore: "─".repeat(cursorCol),
    railAfter: "─".repeat(Math.max(0, width - cursorCol - 1)),
    stops,
  };
}
