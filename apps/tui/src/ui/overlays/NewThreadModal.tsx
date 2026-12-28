import { useMemo, useState } from "react";
import { Box, Text, useInput } from "ink";
import { CLAUDE_GLYPHS, horizontalRule, type ClaudeThemeTokens } from "../theme/claudeTheme.ts";
import { buildModelOptions } from "./ModelPickerModal.tsx";
import type {
  ModelSelection,
  OrchestrationV2ShellSnapshot,
  ProjectId,
  RuntimeMode,
  ServerConfig,
} from "../../t3-bridge/index.ts";

const RUNTIME_MODES: readonly { readonly value: RuntimeMode; readonly label: string }[] = [
  { value: "approval-required", label: "Supervised (approval-required)" },
  { value: "auto-accept-edits", label: "Auto accept edits" },
  { value: "auto", label: "Auto" },
  { value: "full-access", label: "Full access (bypass permissions)" },
];

type Step = "project" | "model" | "mode" | "details";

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
  const models = useMemo(() => buildModelOptions(serverConfig), [serverConfig]);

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
  const [modelIdx, setModelIdx] = useState(0);
  const [modeIdx, setModeIdx] = useState(0);
  const [title, setTitle] = useState("");
  const [branch, setBranch] = useState("");
  const [field, setField] = useState<"title" | "branch">("title");

  useInput((input, key) => {
    if (key.escape) {
      if (step === "project") onCancel();
      else if (step === "model") setStep("project");
      else if (step === "mode") setStep("model");
      else setStep("mode");
      return;
    }

    if (step === "project") {
      if (key.downArrow || input === "j") setProjectIdx((i) => Math.min(Math.max(0, projects.length - 1), i + 1));
      else if (key.upArrow || input === "k") setProjectIdx((i) => Math.max(0, i - 1));
      else if (key.return && projects[projectIdx]) setStep("model");
      return;
    }

    if (step === "model") {
      if (key.downArrow || input === "j") setModelIdx((i) => Math.min(Math.max(0, models.length - 1), i + 1));
      else if (key.upArrow || input === "k") setModelIdx((i) => Math.max(0, i - 1));
      else if (key.return && models[modelIdx]) setStep("mode");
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
      const proj = projects[projectIdx];
      const mod = models[modelIdx];
      const mode = RUNTIME_MODES[modeIdx];
      if (proj && mod && mode) {
        onCreate({
          projectId: proj.id,
          title: title.trim() || "New thread",
          modelSelection: {
            instanceId: mod.instanceId,
            model: mod.modelSlug,
            options: [],
          },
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
        {`${CLAUDE_GLYPHS.bullet} New Thread  ·  ${step === "project" ? "1/4 Project" : step === "model" ? "2/4 Provider & Model" : step === "mode" ? "3/4 Permissions" : "4/4 Title & Branch"}`}
      </Text>
      <Text color={theme.secondaryBorder}>{horizontalRule(width - 2)}</Text>

      <Box flexDirection="column" marginY={1}>
        {step === "project" ? (
          projects.length === 0 ? (
            <Text color={theme.secondaryText}>No projects registered on T3 server.</Text>
          ) : (
            projects.slice(0, maxList).map((p, i) => (
              <Text
                key={p.id}
                wrap="truncate"
                backgroundColor={i === projectIdx ? theme.userMessageBackground : undefined}
              >
                <Text color={i === projectIdx ? theme.claude : theme.secondaryText}>
                  {i === projectIdx ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                </Text>
                <Text color={theme.text} bold={i === projectIdx}>
                  {p.title}
                </Text>
                <Text color={theme.secondaryText}>{`  ${p.workspaceRoot}`}</Text>
              </Text>
            ))
          )
        ) : step === "model" ? (
          models.length === 0 ? (
            <Text color={theme.secondaryText}>Loading models from ServerConfig...</Text>
          ) : (
            (() => {
              const start = Math.max(0, modelIdx - Math.floor(maxList / 2));
              return models.slice(start, start + maxList).map((m, i) => {
                const abs = start + i;
                return (
                  <Text
                    key={`${m.instanceId}:${m.modelSlug}`}
                    wrap="truncate"
                    backgroundColor={abs === modelIdx ? theme.userMessageBackground : undefined}
                  >
                    <Text color={abs === modelIdx ? theme.claude : theme.secondaryText}>
                      {abs === modelIdx ? `${CLAUDE_GLYPHS.prompt} ` : "  "}
                    </Text>
                    <Text color={theme.inlineCode}>{`[${m.providerBadge}]`.padEnd(10)}</Text>
                    <Text color={theme.text} bold={abs === modelIdx}>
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
            <Box>
              <Text color={field === "title" ? theme.permission : theme.secondaryText}>{"Title  : "}</Text>
              <Text color={theme.text}>{title || (field === "title" ? "" : "New thread")}</Text>
              {field === "title" ? <Text color={theme.claude}>_</Text> : null}
            </Box>
            <Box>
              <Text color={field === "branch" ? theme.permission : theme.secondaryText}>{"Branch : "}</Text>
              <Text color={theme.text}>{branch || (field === "branch" ? "" : "(default)")}</Text>
              {field === "branch" ? <Text color={theme.claude}>_</Text> : null}
            </Box>
          </Box>
        )}
      </Box>

      <Text color={theme.secondaryText}>
        {step === "details"
          ? "Tab switch field · Enter create · Esc back"
          : "↑/↓ select · Enter next · Esc back/cancel"}
      </Text>
    </Box>
  );
}
