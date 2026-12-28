import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, type DOMElement } from "ink";
import stringWidth from "string-width";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { TerminalCursorAnchor } from "../hooks/TerminalCursorAnchor.tsx";
import { buildProviderChannels, EffortSummaryLine } from "./ModelPickerModal.tsx";
import {
  applyEffortToSelection,
  findModelEffortSpec,
  stepEffortChoice,
} from "../../state/modelOptions.ts";
import { RUNTIME_MODES } from "../../state/sessionProjection.ts";
import type {
  ModelSelection,
  OrchestrationV2ShellSnapshot,
  ProjectId,
  RuntimeMode,
  ServerConfig,
} from "../../t3-bridge/index.ts";

type Step = "project" | "provider" | "model" | "mode" | "details";

export function NewThreadModal({
  theme,
  cols,
  rows,
  snapshot,
  serverConfig,
  preselectedProject,
  onCreate,
  onCancel,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly rows: number;
  readonly snapshot: OrchestrationV2ShellSnapshot | null;
  readonly serverConfig: ServerConfig | null;
  readonly preselectedProject?: string;
  readonly onCreate: (input: {
    readonly projectId: ProjectId;
    readonly title: string;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
    readonly branch: string | null;
  }) => void;
  readonly onCancel: () => void;
}) {
  const projects = snapshot?.projects ?? [];
  const channels = useMemo(() => buildProviderChannels(serverConfig), [serverConfig]);

  const initialProjectIdx = preselectedProject
    ? Math.max(
        0,
        projects.findIndex(
          (p) => p.title === preselectedProject || p.id === preselectedProject || p.workspaceRoot === preselectedProject,
        ),
      )
    : 0;

  const [step, setStep] = useState<Step>("project");
  const [projectIdx, setProjectIdx] = useState(initialProjectIdx);
  const preselectedAppliedRef = useRef(projects.length > 0);
  useEffect(() => {
    if (!preselectedProject || preselectedAppliedRef.current || projects.length === 0) return;
    preselectedAppliedRef.current = true;
    const matchIdx = projects.findIndex(
      (p) => p.title === preselectedProject || p.id === preselectedProject || p.workspaceRoot === preselectedProject,
    );
    if (matchIdx >= 0) setProjectIdx(matchIdx);
  }, [projects, preselectedProject]);
  const [providerIdx, setProviderIdx] = useState(0);
  const [modelIdx, setModelIdx] = useState(0);
  const [effortOverride, setEffortOverride] = useState<string | null>(null);
  const [modeIdx, setModeIdx] = useState(0);
  const [title, setTitle] = useState("");
  const [branch, setBranch] = useState("");
  const [field, setField] = useState<"title" | "branch">("title");
  const titleRef = useRef<DOMElement>(null);
  const branchRef = useRef<DOMElement>(null);

  const clampedProjectIdx = Math.min(projectIdx, Math.max(0, projects.length - 1));
  const clampedProviderIdx = Math.min(providerIdx, Math.max(0, channels.length - 1));
  const selectedChannel = channels[clampedProviderIdx];
  const models = selectedChannel?.models ?? [];
  const clampedModelIdx = Math.min(modelIdx, Math.max(0, models.length - 1));
  const highlightedModel = models[clampedModelIdx];
  const highlightedSpec = useMemo(
    () =>
      highlightedModel
        ? findModelEffortSpec(serverConfig, highlightedModel.instanceId, highlightedModel.modelSlug)
        : null,
    [serverConfig, highlightedModel?.instanceId, highlightedModel?.modelSlug],
  );
  const selectedEffortId =
    highlightedSpec &&
    effortOverride &&
    highlightedSpec.choices.some((c) => c.id === effortOverride)
      ? effortOverride
      : (highlightedSpec?.defaultValue ?? null);

  useInput((input, key) => {
    if (key.escape) {
      if (step === "project") onCancel();
      else if (step === "provider") setStep("project");
      else if (step === "model") setStep("provider");
      else if (step === "mode") setStep("model");
      else setStep("mode");
      return;
    }

    if (step === "project") {
      if (key.downArrow || input === "j") setProjectIdx((i) => Math.min(Math.max(0, projects.length - 1), i + 1));
      else if (key.upArrow || input === "k") setProjectIdx((i) => Math.max(0, i - 1));
      else if (key.return && projects[clampedProjectIdx]) setStep("provider");
      return;
    }

    if (step === "provider") {
      if (key.downArrow || input === "j") setProviderIdx((i) => Math.min(Math.max(0, channels.length - 1), i + 1));
      else if (key.upArrow || input === "k") setProviderIdx((i) => Math.max(0, i - 1));
      else if (key.return && selectedChannel) {
        setModelIdx(0);
        setEffortOverride(null);
        setStep("model");
      }
      return;
    }

    if (step === "model") {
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
      if (key.downArrow || input === "j") {
        setEffortOverride(null);
        setModelIdx((i) => Math.min(Math.max(0, models.length - 1), i + 1));
      } else if (key.upArrow || input === "k") {
        setEffortOverride(null);
        setModelIdx((i) => Math.max(0, i - 1));
      } else if (key.return && highlightedModel) {
        setStep("mode");
      }
      return;
    }

    if (step === "mode") {
      if (key.downArrow || input === "j") setModeIdx((i) => Math.min(RUNTIME_MODES.length - 1, i + 1));
      else if (key.upArrow || input === "k") setModeIdx((i) => Math.max(0, i - 1));
      else if (key.return) setStep("details");
      return;
    }

    // details step
    if (key.tab) {
      setField((f) => (f === "title" ? "branch" : "title"));
      return;
    }
    if (key.return) {
      const proj = projects[clampedProjectIdx];
      const mod = models[clampedModelIdx];
      const mode = RUNTIME_MODES[modeIdx];
      if (proj && mod && mode) {
        onCreate({
          projectId: proj.id,
          title: title.trim() || "New thread",
          modelSelection: applyEffortToSelection({
            instanceId: mod.instanceId,
            model: mod.modelSlug,
            spec: highlightedSpec,
            effortId: selectedEffortId,
          }),
          runtimeMode: mode.value,
          branch: branch.trim() || null,
        });
      }
      return;
    }
    if (key.backspace || key.delete) {
      if (field === "title") setTitle((v) => v.slice(0, -1));
      else setBranch((v) => v.slice(0, -1));
      return;
    }
    if (!key.ctrl && !key.meta && input) {
      if (field === "title") setTitle((v) => v + input);
      else setBranch((v) => v + input);
    }
  });

  const width = Math.min(82, Math.max(46, cols - 6));
  const maxList = Math.max(4, rows - 12);

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text color={theme.claude} bold>
        {`${CLAUDE_GLYPHS.bullet} New Thread  ·  ${
          step === "project"
            ? "1/5 Project"
            : step === "provider"
              ? "2/5 Provider / Channel"
              : step === "model"
                ? `3/5 Model · ${selectedChannel?.displayName ?? "..."}`
                : step === "mode"
                  ? "4/5 Permissions"
                  : "5/5 Title & Branch"
        }`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>

      <Box flexDirection="column" marginY={1}>
        {step === "project" ? (
          projects.length === 0 ? (
            <Text color={theme.secondaryText}>No projects registered on T3 server.</Text>
          ) : (
            (() => {
              const start = Math.max(0, clampedProjectIdx - Math.floor(maxList / 2));
              return projects.slice(start, start + maxList).map((p, i) => {
                const abs = start + i;
                return (
                  <Text
                    key={p.id}
                    wrap="truncate"
                    backgroundColor={abs === clampedProjectIdx ? theme.userMessageBackground : undefined}
                  >
                    <Text color={abs === clampedProjectIdx ? theme.claude : theme.secondaryText}>
                      {abs === clampedProjectIdx ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                    </Text>
                    <Text color={theme.text} bold={abs === clampedProjectIdx}>
                      {p.title}
                    </Text>
                    <Text color={theme.secondaryText}>{`  ${p.workspaceRoot}`}</Text>
                  </Text>
                );
              });
            })()
          )
        ) : step === "provider" ? (
          channels.length === 0 ? (
            <Text color={theme.secondaryText}>Loading providers from ServerConfig...</Text>
          ) : (
            (() => {
              const start = Math.max(0, clampedProviderIdx - Math.floor(maxList / 2));
              return channels.slice(start, start + maxList).map((ch, i) => {
                const abs = start + i;
                return (
                  <Text
                    key={ch.instanceId}
                    wrap="truncate"
                    backgroundColor={abs === clampedProviderIdx ? theme.userMessageBackground : undefined}
                  >
                    <Text color={abs === clampedProviderIdx ? theme.claude : theme.secondaryText}>
                      {abs === clampedProviderIdx ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                    </Text>
                    <Text color={theme.text} bold={abs === clampedProviderIdx}>
                      {ch.displayName}
                    </Text>
                    <Text color={theme.secondaryText}>{` (${ch.instanceId} · ${ch.models.length} models)`}</Text>
                  </Text>
                );
              });
            })()
          )
        ) : step === "model" ? (
          models.length === 0 ? (
            <Text color={theme.secondaryText}>Loading models from ServerConfig...</Text>
          ) : (
            (() => {
              const start = Math.max(0, clampedModelIdx - Math.floor(maxList / 2));
              return models.slice(start, start + maxList).map((m, i) => {
                const abs = start + i;
                return (
                  <Text
                    key={`${m.instanceId}:${m.modelSlug}`}
                    wrap="truncate"
                    backgroundColor={abs === clampedModelIdx ? theme.userMessageBackground : undefined}
                  >
                    <Text color={abs === clampedModelIdx ? theme.claude : theme.secondaryText}>
                      {abs === clampedModelIdx ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                    </Text>
                    <Text color={theme.text} bold={abs === clampedModelIdx}>
                      {m.modelName}
                    </Text>
                    <Text color={theme.secondaryText}>{` (${m.modelSlug})`}</Text>
                  </Text>
                );
              });
            })()
          )
        ) : step === "mode" ? (
          RUNTIME_MODES.map((m, i) => (
            <Text
              key={m.value}
              backgroundColor={i === modeIdx ? theme.userMessageBackground : undefined}
            >
              <Text color={i === modeIdx ? theme.claude : theme.secondaryText}>
                {i === modeIdx ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
              </Text>
              <Text color={m.value === "full-access" ? theme.autoAccept : theme.text} bold={i === modeIdx}>
                {m.label}
              </Text>
            </Text>
          ))
        ) : (
          <Box flexDirection="column" gap={1}>
            <Box ref={titleRef}>
              <Text color={field === "title" ? theme.text : theme.secondaryText} bold={field === "title"}>{"Title  : "}</Text>
              <Text color={theme.text}>{title || (field === "title" ? "" : "New thread")}</Text>
            </Box>
            <Box ref={branchRef}>
              <Text color={field === "branch" ? theme.text : theme.secondaryText} bold={field === "branch"}>{"Branch : "}</Text>
              <Text color={theme.text}>{branch || (field === "branch" ? "" : "(default)")}</Text>
            </Box>
            <TerminalCursorAnchor
              containerRef={field === "title" ? titleRef : branchRef}
              relX={9 + stringWidth(field === "title" ? title : branch)}
              relY={0}
              maxCols={cols}
              maxRows={rows}
            />
          </Box>
        )}
      </Box>

      {step === "model" ? (
        <Box marginBottom={1}>
          <EffortSummaryLine
            theme={theme}
            spec={highlightedSpec}
            selectedEffortId={selectedEffortId}
          />
        </Box>
      ) : null}

      <Text color={theme.secondaryText}>
        {step === "details"
          ? "Tab switch field · Enter create · Esc back"
          : step === "model"
            ? "↑/↓ model · ←/→ effort · Enter next · Esc back"
            : "↑/↓ select · Enter next · Esc back/cancel"}
      </Text>
    </Box>
  );
}
