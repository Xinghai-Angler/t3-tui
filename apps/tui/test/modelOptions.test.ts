import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyEffortToSelection,
  buildEffortSliderLayout,
  findModelEffortSpec,
  getCurrentEffortValue,
  getEffortGlyph,
  isHighCostEffort,
  matchEffortChoice,
  stepEffortChoice,
} from "../src/state/modelOptions.ts";
import type { ModelSelection, ProviderInstanceId, ServerConfig } from "../src/t3-bridge/index.ts";

const mockConfig = {
  providers: [
    {
      instanceId: "antigravity_account",
      driver: "antigravity",
      models: [
        {
          slug: "gemini-4-neon",
          name: "Gemini Neon",
          capabilities: {
            optionDescriptors: [
              {
                id: "thought_level",
                label: "Thinking Level",
                type: "select",
                role: "reasoning",
                currentValue: "high",
                options: [
                  { id: "low", label: "Low" },
                  { id: "medium", label: "Medium" },
                  { id: "high", label: "High" },
                  { id: "xhigh", label: "Extra" },
                ],
              },
            ],
          },
        },
        {
          slug: "gemini-pro-orchestrator-neon",
          name: "Orchestrator (Neon)",
          capabilities: { optionDescriptors: [] },
        },
      ],
    },
    {
      instanceId: "codex",
      driver: "codex",
      models: [
        {
          slug: "gpt-6.3-astra",
          name: "GPT-6.3-Astra",
          capabilities: {
            optionDescriptors: [
              {
                id: "reasoningEffort",
                label: "Reasoning",
                type: "select",
                currentValue: "low",
                options: [
                  { id: "low", label: "Low" },
                  { id: "medium", label: "Medium" },
                  { id: "high", label: "High" },
                  { id: "xhigh", label: "Extra High" },
                ],
              },
              {
                id: "serviceTier",
                label: "Service Tier",
                type: "select",
                currentValue: "default",
                options: [{ id: "default", label: "Standard" }],
              },
            ],
          },
        },
      ],
    },
    {
      instanceId: "claudeAgent",
      driver: "claudeAgent",
      models: [
        {
          slug: "claude-opus-5-5",
          name: "Claude Opus 5.5",
          capabilities: {
            optionDescriptors: [
              {
                id: "effort",
                label: "Reasoning",
                type: "select",
                promptInjectedValues: ["ultrathink"],
                options: [
                  { id: "low", label: "Low" },
                  { id: "high", label: "High", isDefault: true },
                  { id: "ultrathink", label: "Ultrathink" },
                ],
              },
              { id: "fastMode", label: "Fast Mode", type: "boolean" },
            ],
          },
        },
      ],
    },
  ],
} as unknown as ServerConfig;

describe("modelOptions", () => {
  it("finds effort specs across Antigravity, Codex, Claude, and fixed models", () => {
    const agy = findModelEffortSpec(mockConfig, "antigravity_account", "gemini-4-neon");
    assert.equal(agy?.descriptorId, "thought_level");
    assert.equal(agy?.defaultValue, "high");
    assert.deepEqual(
      agy?.choices.map((c) => c.id),
      ["low", "medium", "high", "xhigh"],
    );

    const codex = findModelEffortSpec(mockConfig, "codex", "gpt-6.3-astra");
    assert.equal(codex?.descriptorId, "reasoningEffort");
    assert.equal(codex?.defaultValue, "low");

    const claude = findModelEffortSpec(mockConfig, "claudeAgent", "claude-opus-5-5");
    assert.equal(claude?.descriptorId, "effort");
    assert.equal(claude?.defaultValue, "high");
    assert.deepEqual(
      claude?.choices.map((c) => c.id),
      ["low", "high"],
    );

    assert.equal(
      findModelEffortSpec(mockConfig, "antigravity_account", "gemini-pro-orchestrator-neon"),
      null,
    );
  });

  it("reads explicit effort or falls back to catalog default", () => {
    const agy = findModelEffortSpec(mockConfig, "antigravity_account", "gemini-4-neon")!;
    assert.equal(
      getCurrentEffortValue(agy, {
        instanceId: "antigravity_account" as ProviderInstanceId,
        model: "gemini-4-neon",
        options: [{ id: "thought_level", value: "xhigh" }],
      } as ModelSelection),
      "xhigh",
    );
    assert.equal(
      getCurrentEffortValue(agy, {
        instanceId: "antigravity_account" as ProviderInstanceId,
        model: "gemini-4-neon",
        options: [],
      } as ModelSelection),
      "high",
    );
  });

  it("matches exact id, label, unique prefix, and rejects invalid/ambiguous input", () => {
    const agy = findModelEffortSpec(mockConfig, "antigravity_account", "gemini-4-neon")!;
    assert.equal(matchEffortChoice(agy, "xhigh")?.label, "Extra");
    assert.equal(matchEffortChoice(agy, "EXTRA")?.id, "xhigh");
    assert.equal(matchEffortChoice(agy, "med")?.id, "medium");
    assert.equal(matchEffortChoice(agy, "xh")?.id, "xhigh");
    assert.equal(matchEffortChoice(agy, "nope"), null);
    assert.equal(matchEffortChoice(agy, "   "), null);

    const claude = findModelEffortSpec(mockConfig, "claudeAgent", "claude-opus-5-5")!;
    assert.equal(matchEffortChoice(claude, "ultrathink"), null);
  });

  it("preserves non-effort options when applying a new effort value", () => {
    const codex = findModelEffortSpec(mockConfig, "codex", "gpt-6.3-astra")!;
    const updated = applyEffortToSelection({
      instanceId: "codex" as ProviderInstanceId,
      model: "gpt-6.3-astra",
      baseOptions: [
        { id: "reasoningEffort", value: "low" },
        { id: "serviceTier", value: "priority" },
      ],
      spec: codex,
      effortId: "xhigh",
    });
    assert.deepEqual(updated, {
      instanceId: "codex",
      model: "gpt-6.3-astra",
      options: [
        { id: "serviceTier", value: "priority" },
        { id: "reasoningEffort", value: "xhigh" },
      ],
    });
  });

  it("maps effort glyphs, clamps stepEffortChoice, and detects high-cost efforts", () => {
    assert.equal(getEffortGlyph("low"), "○");
    assert.equal(getEffortGlyph("medium"), "◐");
    assert.equal(getEffortGlyph("high"), "●");
    assert.equal(getEffortGlyph("xhigh"), "◉");
    assert.equal(getEffortGlyph("max"), "◈");
    assert.equal(getEffortGlyph("custom", 0, 3), "○");
    assert.equal(getEffortGlyph("custom", 1, 3), "●");
    assert.equal(getEffortGlyph("custom", 2, 3), "◈");

    const agy = findModelEffortSpec(mockConfig, "antigravity_account", "gemini-4-neon")!;
    assert.equal(stepEffortChoice(agy, "low", -1), "low");
    assert.equal(stepEffortChoice(agy, "low", 1), "medium");
    assert.equal(stepEffortChoice(agy, "xhigh", 1), "xhigh");
    assert.equal(stepEffortChoice(agy, "xhigh", -1), "high");

    assert.equal(isHighCostEffort("max"), true);
    assert.equal(isHighCostEffort("ultra"), true);
    assert.equal(isHighCostEffort("persistent"), true);
    assert.equal(isHighCostEffort("low"), false);
    assert.equal(isHighCostEffort("medium"), false);
    assert.equal(isHighCostEffort("high"), false);
    assert.equal(isHighCostEffort("xhigh"), false);
  });

  it("builds non-overlapping slider layouts at narrow and wide widths", () => {
    const sets = [
      [
        { id: "low", label: "Low" },
        { id: "high", label: "High" },
      ],
      [
        { id: "low", label: "Low" },
        { id: "medium", label: "Medium" },
        { id: "high", label: "High" },
        { id: "xhigh", label: "Extra High" },
      ],
      [
        { id: "low", label: "Low" },
        { id: "medium", label: "Medium" },
        { id: "high", label: "High" },
        { id: "xhigh", label: "Extra High" },
        { id: "max", label: "Max" },
      ],
    ];

    for (const choices of sets) {
      for (const width of [28, 52]) {
        const layout = buildEffortSliderLayout(choices, Math.min(2, choices.length - 1), width);
        assert.equal(layout.width, width);
        assert.ok(layout.cursorCol >= 0 && layout.cursorCol < layout.width);
        assert.equal(layout.railBefore.length + 1 + layout.railAfter.length, layout.width);
        assert.equal(layout.stops.length, choices.length);
        for (let i = 0; i < layout.stops.length; i += 1) {
          const stop = layout.stops[i]!;
          assert.ok(stop.startCol >= 0);
          assert.ok(stop.startCol + stop.text.length <= layout.width);
          if (i > 0) {
            const prev = layout.stops[i - 1]!;
            assert.ok(
              stop.startCol >= prev.startCol + prev.text.length + 1,
              `overlap at width=${width} len=${choices.length}: ${prev.text}@${prev.startCol} vs ${stop.text}@${stop.startCol}`,
            );
          }
        }
      }
    }
  });
});
