import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, useApp, useInput } from "ink";
import {
  BUILTIN_THEMES,
  isValidBaseTheme,
  type ClaudeThemeTokens,
  type ThemeBaseName,
} from "./theme/claudeTheme.ts";
import { useTerminalSize } from "./hooks/useTerminalSize.ts";
import { HubView } from "./hub/HubView.tsx";
import { SessionView } from "./session/SessionView.tsx";
import { HelpModal } from "./overlays/HelpModal.tsx";
import { ContextModal } from "./overlays/ContextModal.tsx";
import { ConfirmModal } from "./overlays/ConfirmModal.tsx";
import { ModelPickerModal } from "./overlays/ModelPickerModal.tsx";
import { EffortPickerModal } from "./overlays/EffortPickerModal.tsx";
import { NewThreadModal } from "./overlays/NewThreadModal.tsx";
import { findModelEffortSpec, getCurrentEffortValue } from "../state/modelOptions.ts";
import { DiffModal } from "./overlays/DiffModal.tsx";
import { ThemePickerModal } from "./overlays/ThemePickerModal.tsx";
import { SnoozeModal } from "./overlays/SnoozeModal.tsx";
import { CrossSessionModal } from "./overlays/CrossSessionModal.tsx";
import {
  buildAgentRelayPayload,
  rankCrossSessionTargets,
  type CrossSessionMode,
} from "../state/crossSession.ts";
import {
  createInitialRouterState,
  enterSession,
  returnToHub,
  setOverlay,
  setStatusMessage,
  toggleHubGroup,
  updateHubState,
  type AppRouterState,
  type RouteState,
} from "../state/router.ts";
import { projectSnapshotToHubRows, type HubThreadRow } from "../state/hubProjection.ts";
import type { ComposerState } from "../state/composerBuffer.ts";
import type { SessionViewModel } from "../state/sessionProjection.ts";
import { formatShellError, type T3AppClient } from "../state/sessionClient.ts";
import { DEFAULT_HUD_CONFIG, type HudConfig } from "../platform/config.ts";
import type { MouseEventBus, SpecialKeyBus } from "../platform/mouseInput.ts";
import type { SelectionHandle } from "../platform/screenSelection.ts";
import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadShell,
  ProjectId,
  ServerConfig,
} from "../t3-bridge/index.ts";

export interface AppProps {
  readonly initialTheme: ClaudeThemeTokens;
  readonly client: T3AppClient;
  readonly mouseBus?: MouseEventBus;
  readonly specialKeyBus?: SpecialKeyBus;
  readonly selection?: SelectionHandle;
  readonly hubKeybinding?: string;
  readonly hudConfig?: HudConfig;
  readonly aliases?: Readonly<Record<string, string>>;
  readonly initialRoute?: RouteState;
  readonly initialNewThreadProject?: string;
}

export function App({
  initialTheme,
  client,
  mouseBus,
  specialKeyBus,
  selection,
  hubKeybinding,
  hudConfig = DEFAULT_HUD_CONFIG,
  aliases,
  initialRoute,
  initialNewThreadProject,
}: AppProps) {
  const { exit } = useApp();
  const { cols, rows } = useTerminalSize();

  const [theme, setTheme] = useState<ClaudeThemeTokens>(initialTheme);
  const [router, setRouter] = useState<AppRouterState>(() =>
    createInitialRouterState(
      initialRoute,
      initialNewThreadProject !== undefined
        ? { kind: "newThread", preselectedProject: initialNewThreadProject }
        : null,
    ),
  );
  const [connStatus, setConnStatus] = useState("synchronizing");
  const [snapshot, setSnapshot] = useState<OrchestrationV2ShellSnapshot | null>(null);
  const [archivedThreads, setArchivedThreads] = useState<readonly OrchestrationV2ThreadShell[]>([]);
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeSessionVm, setActiveSessionVm] = useState<SessionViewModel | null>(null);
  const [recentTargetIds, setRecentTargetIds] = useState<readonly string[]>([]);
  const [hubNowMs, setHubNowMs] = useState(() => Date.now());

  const draftCacheRef = useRef<Map<string, ComposerState>>(new Map());
  const commandRunnerRef = useRef<((command: string) => void) | null>(null);
  const handleRegisterCommandRunner = useCallback((runner: ((command: string) => void) | null) => {
    commandRunnerRef.current = runner;
  }, []);
  const activeSessionVmRef = useRef<SessionViewModel | null>(null);
  activeSessionVmRef.current = activeSessionVm;
  const lastCtrlCRef = useRef<number>(0);
  const ctrlCTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashStatus = useCallback(
    (msg: string | null) => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
      setRouter((r) => setStatusMessage(r, msg));
      if (
        msg &&
        !msg.startsWith("Error:") &&
        !msg.startsWith("Selected ") &&
        !msg.startsWith("Press Ctrl+c again")
      ) {
        statusTimerRef.current = setTimeout(() => {
          statusTimerRef.current = null;
          setRouter((r) => (r.statusMessage === msg ? setStatusMessage(r, null) : r));
        }, 3000);
      }
    },
    [],
  );

  useEffect(() => {
    if (!selection) return;
    return selection.onNotice((msg) => flashStatus(msg));
  }, [selection, flashStatus]);

  useEffect(() => {
    return () => {
      if (ctrlCTimerRef.current) clearTimeout(ctrlCTimerRef.current);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  // Double Ctrl+c safely exits; single Ctrl+c copies active selection when present.
  useInput((input, key) => {
    if (key.ctrl && input === "c") {
      if (selection?.hasSelection()) {
        const res = selection.copyActiveSelection();
        flashStatus(res.ok ? `Copied ${res.length} chars` : "Clipboard unavailable");
        lastCtrlCRef.current = 0;
        return;
      }
      const now = Date.now();
      if (now - lastCtrlCRef.current < 2000) {
        if (ctrlCTimerRef.current) clearTimeout(ctrlCTimerRef.current);
        exit();
      } else {
        lastCtrlCRef.current = now;
        flashStatus("Press Ctrl+c again to exit (server keeps running)");
        if (ctrlCTimerRef.current) clearTimeout(ctrlCTimerRef.current);
        ctrlCTimerRef.current = setTimeout(() => {
          lastCtrlCRef.current = 0;
          flashStatus(null);
        }, 2000);
      }
      return;
    }
    if (selection?.hasSelection()) {
      selection.clearSelection();
    }
  });

  useEffect(() => {
    const unsubShell = client.subscribeShell(
      (state) => {
        setConnStatus(state.status);
        if (state.snapshot._tag === "Some") {
          setSnapshot(state.snapshot.value);
        }
        if (state.error._tag === "Some") {
          setError(formatShellError(state.error.value));
        } else {
          setError(null);
        }
      },
      (err) => {
        setError(err.message);
      },
    );
    const unsubCfg = client.subscribeServerConfig(
      (cfg) => setServerConfig(cfg),
      (err) => {
        flashStatus(`Error loading server config: ${err.message}`);
      },
    );
    return () => {
      unsubShell();
      unsubCfg();
    };
  }, [client, flashStatus]);

  const refreshArchived = useCallback(() => {
    client
      .getArchivedThreads()
      .then((list) => setArchivedThreads(list))
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        // Only degrade silently when older servers lack the archive snapshot RPC.
        if (!/not found|unknown method|unsupported|unimplemented/i.test(msg)) {
          flashStatus(`Error loading archived threads: ${msg}`);
        }
      });
  }, [client, flashStatus]);

  useEffect(() => {
    const timer = setInterval(() => setHubNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (connStatus === "live") {
      refreshArchived();
    }
  }, [connStatus, refreshArchived]);

  const hubRows = useMemo(
    () =>
      snapshot
        ? projectSnapshotToHubRows(snapshot, hubNowMs, archivedThreads, serverConfig?.providers)
        : [],
    [snapshot, hubNowMs, archivedThreads, serverConfig],
  );

  const projectsById = useMemo(() => {
    const map = new Map<string, { readonly title: string; readonly workspaceRoot: string }>();
    if (snapshot) {
      for (const p of snapshot.projects) {
        map.set(p.id, { title: p.title, workspaceRoot: p.workspaceRoot });
      }
    }
    return map;
  }, [snapshot]);

  const handleReturnToHub = useCallback(() => setRouter((r) => returnToHub(r)), []);

  const recordRecentTarget = useCallback((targetId: string) => {
    setRecentTargetIds((prev) => [targetId, ...prev.filter((id) => id !== targetId)].slice(0, 10));
  }, []);

  const handleOpenCrossSession = useCallback(
    (opts: {
      readonly initialMode: CrossSessionMode;
      readonly initialFilter?: string;
      readonly initialTargetThreadId?: string;
    }) => {
      setRouter((r) =>
        r.route.view === "session"
          ? setOverlay(r, {
              kind: "crossSession",
              sourceThreadId: r.route.threadId,
              initialMode: opts.initialMode,
              initialFilter: opts.initialFilter,
              initialTargetThreadId: opts.initialTargetThreadId,
            })
          : r,
      );
    },
    [],
  );

  const handleCrossSessionSend = useCallback(
    (input: {
      readonly sourceThreadId: string;
      readonly target: HubThreadRow;
      readonly mode: CrossSessionMode;
      readonly message: string;
      readonly jumpToTarget: boolean;
    }) => {
      const vm = activeSessionVmRef.current;
      const req =
        input.mode === "direct"
          ? client.sendMessage({
              threadId: input.target.id,
              text: input.message,
              mode: "auto",
              deliveryIntent: "auto",
              senderThreadId: input.sourceThreadId,
            })
          : (() => {
              const payload = buildAgentRelayPayload({
                environmentId: client.info.descriptor.environmentId,
                target: input.target,
                message: input.message,
              });
              return client.sendMessage({
                threadId: input.sourceThreadId,
                text: payload.text,
                context: payload.context,
                activeRunId: vm?.activeRunId,
                mode: vm?.isRunning ? "queue" : "auto",
              });
            })();
      req
        .then(() => {
          recordRecentTarget(input.target.id);
          if (input.jumpToTarget) {
            setRouter((r) => enterSession(r, input.target.id));
          }
          const verb = input.mode === "direct" ? "Sent to" : "Asked agent →";
          flashStatus(`${verb} ${input.target.title} (${input.target.shortId})`);
        })
        .catch((err: unknown) => {
          flashStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
        });
    },
    [client, recordRecentTarget, flashStatus],
  );

  const handleOpenTheme = useCallback(
    (nameArg?: string) => {
      const trimmed = nameArg?.trim().toLowerCase();
      if (trimmed) {
        if (isValidBaseTheme(trimmed)) {
          setTheme(BUILTIN_THEMES[trimmed]);
          flashStatus(`theme -> ${trimmed}`);
        } else {
          flashStatus(`Unknown theme "${trimmed}" (try /theme)`);
        }
        return;
      }
      setRouter((r) => setOverlay(r, { kind: "themePicker" }));
    },
    [flashStatus],
  );

  const runHubAction = (promise: Promise<unknown>, okMsg: string) => {
    promise
      .then(() => flashStatus(okMsg))
      .catch((err: unknown) => flashStatus(`Error: ${err instanceof Error ? err.message : String(err)}`));
  };

  const hasOverlay = router.overlay !== null;
  const serverVersion = client.info.descriptor.serverVersion ?? "unknown";
  const connectOn = Boolean(client.info.discovery.runtime?.connectTunnel?.hostname);

  const currentThreadRow: HubThreadRow | undefined =
    router.route.view === "session"
      ? hubRows.find((r) => r.id === (router.route as { threadId: string }).threadId)
      : undefined;

  const currentProjectMeta = currentThreadRow
    ? projectsById.get(currentThreadRow.projectId)
    : activeSessionVm
      ? projectsById.get(activeSessionVm.projectId)
      : undefined;

  // Render active overlay full-screen on top of the clean alternate screen (no leftover artifacts).
  if (router.overlay?.kind === "diff") {
    const { threadId, title, turnCount } = router.overlay;
    return (
      <DiffModal
        theme={theme}
        cols={cols}
        rows={rows}
        client={client}
        mouseBus={mouseBus}
        threadId={threadId}
        turnCount={turnCount}
        threadTitle={title}
        onClose={() => setRouter((r) => setOverlay(r, null))}
      />
    );
  }

  const isSessionInlineOverlay =
    router.route.view === "session" &&
    (router.overlay?.kind === "modelPicker" ||
      router.overlay?.kind === "effortPicker" ||
      router.overlay?.kind === "themePicker" ||
      router.overlay?.kind === "context" ||
      router.overlay?.kind === "help");

  const inlineDrawer = isSessionInlineOverlay
    ? router.overlay?.kind === "help"
      ? (
          <HelpModal
            theme={theme}
            cols={cols}
            rows={rows}
            mouseBus={mouseBus}
            view="session"
            hubKeybinding={hubKeybinding}
            inline
            onRunCommand={(cmd) => {
              setRouter((r) => setOverlay(r, null));
              if (cmd !== "/help") commandRunnerRef.current?.(cmd);
            }}
            onClose={() => setRouter((r) => setOverlay(r, null))}
          />
        )
      : router.overlay?.kind === "context"
        ? (
            <ContextModal
              theme={theme}
              cols={cols}
              vm={activeSessionVm}
              onClose={() => setRouter((r) => setOverlay(r, null))}
            />
          )
        : router.overlay?.kind === "themePicker"
        ? (
            <ThemePickerModal
              theme={theme}
              cols={cols}
              rows={rows}
              mouseBus={mouseBus}
              currentBase={theme.base}
              onSelect={(base: ThemeBaseName) => {
                setTheme(BUILTIN_THEMES[base]);
                setRouter((r) => setOverlay(r, null));
                flashStatus(`theme -> ${base}`);
              }}
              onClose={() => setRouter((r) => setOverlay(r, null))}
            />
          )
        : router.overlay?.kind === "modelPicker"
          ? (() => {
              const pickerOverlay = router.overlay;
              return (
                <ModelPickerModal
                  theme={theme}
                  cols={cols}
                  rows={rows}
                  mouseBus={mouseBus}
                  serverConfig={serverConfig}
                  currentInstanceId={pickerOverlay.currentInstanceId}
                  currentModel={pickerOverlay.currentModel}
                  currentSelection={pickerOverlay.currentSelection}
                  onSelect={(selection) => {
                    const spec = findModelEffortSpec(
                      serverConfig,
                      selection.instanceId,
                      selection.model,
                    );
                    const effortId = getCurrentEffortValue(spec, selection);
                    const effortLabel =
                      spec?.choices.find((c) => c.id === effortId)?.label ?? effortId;
                    setRouter((r) => setOverlay(r, null));
                    runHubAction(
                      client.setModelSelection(
                        pickerOverlay.threadId,
                        selection,
                        pickerOverlay.currentInstanceId,
                      ),
                      `model -> ${selection.instanceId} / ${selection.model}${effortLabel ? ` · ${effortLabel}` : ""}`,
                    );
                  }}
                  onClose={() => setRouter((r) => setOverlay(r, null))}
                />
              );
            })()
          : router.overlay?.kind === "effortPicker"
            ? (() => {
                const effortOverlay = router.overlay;
                return (
                  <EffortPickerModal
                    theme={theme}
                    cols={cols}
                    mouseBus={mouseBus}
                    serverConfig={serverConfig}
                    currentSelection={effortOverlay.currentSelection}
                    onSelect={(selection) => {
                      const spec = findModelEffortSpec(
                        serverConfig,
                        selection.instanceId,
                        selection.model,
                      );
                      const effortId = getCurrentEffortValue(spec, selection);
                      const effortLabel =
                        spec?.choices.find((c) => c.id === effortId)?.label ?? effortId;
                      setRouter((r) => setOverlay(r, null));
                      runHubAction(
                        client.setModelSelection(
                          effortOverlay.threadId,
                          selection,
                          effortOverlay.currentSelection.instanceId,
                        ),
                        `effort -> ${effortLabel ?? effortId ?? "updated"}${effortId ? ` (${effortId})` : ""}`,
                      );
                    }}
                    onClose={() => setRouter((r) => setOverlay(r, null))}
                  />
                );
              })()
            : null
    : null;

  return (
    <Box flexDirection="column" width={cols} height={rows}>
      {router.overlay && !isSessionInlineOverlay ? (
        <Box flexDirection="column" width={cols} height={rows} justifyContent="center" alignItems="center">
          {router.overlay.kind === "help" ? (
            <HelpModal
              theme={theme}
              cols={cols}
              view={router.route.view}
              hubKeybinding={hubKeybinding}
              onClose={() => setRouter((r) => setOverlay(r, null))}
            />
          ) : router.overlay.kind === "snoozePicker" ? (
            (() => {
              const snoozeOverlay = router.overlay;
              return (
                <SnoozeModal
                  theme={theme}
                  cols={cols}
                  mouseBus={mouseBus}
                  threadTitle={snoozeOverlay.title}
                  onSelect={(snoozedUntilIso) => {
                    setRouter((r) => setOverlay(r, null));
                    runHubAction(client.snoozeThread(snoozeOverlay.threadId, snoozedUntilIso), "snoozed");
                  }}
                  onClose={() => setRouter((r) => setOverlay(r, null))}
                />
              );
            })()
          ) : router.overlay.kind === "confirmDelete" ? (
            <ConfirmModal
              theme={theme}
              cols={cols}
              title="Delete thread"
              message={`Delete "${router.overlay.title}" permanently from T3 server?`}
              onConfirm={() => {
                const targetId = (router.overlay as { threadId: string }).threadId;
                setRouter((r) => setOverlay(r, null));
                runHubAction(
                  client.deleteThread(targetId).then(() => {
                    draftCacheRef.current.delete(targetId);
                    refreshArchived();
                  }),
                  "thread deleted",
                );
              }}
              onCancel={() => setRouter((r) => setOverlay(r, null))}
            />
          ) : router.overlay.kind === "newThread" ? (
            <NewThreadModal
              theme={theme}
              cols={cols}
              rows={rows}
              snapshot={snapshot}
              serverConfig={serverConfig}
              preselectedProject={router.overlay.preselectedProject}
              onCreate={(input) => {
                setRouter((r) => setOverlay(r, null));
                client
                  .createThread(input)
                  .then((newId) => {
                    setRouter((r) => enterSession(r, newId));
                  })
                  .catch((err: unknown) => {
                    flashStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
                  });
              }}
              onCancel={() => setRouter((r) => setOverlay(r, null))}
            />
          ) : router.overlay.kind === "crossSession" ? (
            (() => {
              const csOverlay = router.overlay;
              const candidates = rankCrossSessionTargets({
                threads: hubRows,
                currentThreadId: csOverlay.sourceThreadId,
                aliases,
                recentTargetIds,
              });
              return (
                <CrossSessionModal
                  theme={theme}
                  cols={cols}
                  rows={rows}
                  mouseBus={mouseBus}
                  candidates={candidates}
                  initialMode={csOverlay.initialMode}
                  initialFilter={csOverlay.initialFilter}
                  initialTargetThreadId={csOverlay.initialTargetThreadId}
                  onSend={(input) => {
                    setRouter((r) => setOverlay(r, null));
                    handleCrossSessionSend({
                      sourceThreadId: csOverlay.sourceThreadId,
                      target: input.target,
                      mode: input.mode,
                      message: input.message,
                      jumpToTarget: input.jumpToTarget,
                    });
                  }}
                  onClose={() => setRouter((r) => setOverlay(r, null))}
                />
              );
            })()
          ) : null}
        </Box>
      ) : router.route.view === "hub" ? (
        <HubView
          theme={theme}
          cols={cols}
          rows={rows}
          mouseBus={mouseBus}
          connectionStatus={connStatus}
          serverVersion={serverVersion}
          connectOn={connectOn}
          error={error}
          statusMessage={router.statusMessage}
          threads={hubRows}
          hubState={router.route}
          activeInput={!hasOverlay}
          onUpdateHub={(patch) => setRouter((r) => updateHubState(r, patch))}
          onToggleGroup={(group) => setRouter((r) => toggleHubGroup(r, group))}
          onEnterThread={(threadId) => setRouter((r) => enterSession(r, threadId))}
          onOpenNewThread={() => setRouter((r) => setOverlay(r, { kind: "newThread" }))}
          onOpenHelp={() => setRouter((r) => setOverlay(r, { kind: "help" }))}
          onStopThread={(t) => runHubAction(client.stopThread(t.id), `stop sent: ${t.shortId}`)}
          onTogglePin={(t) => runHubAction(client.setPinned(t.id, !t.pinned), t.pinned ? "unpinned" : "pinned")}
          onOpenSnooze={(t) =>
            setRouter((r) => setOverlay(r, { kind: "snoozePicker", threadId: t.id, title: t.title }))
          }
          onUnsnoozeThread={(t) => runHubAction(client.unsnoozeThread(t.id), "unsnoozed")}
          onToggleSettle={(t) =>
            runHubAction(client.settleThread(t.id, !t.settled), t.settled ? "unsettled" : "settled")
          }
          onToggleArchive={(t) =>
            runHubAction(
              client.setArchived(t.id, !t.archived).then(() => refreshArchived()),
              t.archived ? "unarchived" : "archived",
            )
          }
          onRequestDelete={(t) =>
            setRouter((r) => setOverlay(r, { kind: "confirmDelete", threadId: t.id, title: t.title }))
          }
          onRefresh={() => {
            refreshArchived();
            flashStatus("synced");
          }}
          onQuit={() => exit()}
        />
      ) : (
        <SessionView
          key={router.route.threadId}
          theme={theme}
          cols={cols}
          rows={rows}
          client={client}
          mouseBus={mouseBus}
          specialKeyBus={specialKeyBus}
          hubKeybinding={hubKeybinding}
          hudConfig={hudConfig}
          serverConfig={serverConfig}
          threadId={router.route.threadId}
          projectCwd={currentProjectMeta?.workspaceRoot ?? null}
          fallbackTitle={currentThreadRow?.title ?? router.route.threadId.slice(0, 8)}
          fallbackBranch={currentThreadRow?.branch ?? null}
          draftCache={draftCacheRef.current}
          activeInput={!hasOverlay}
          inlineDrawer={inlineDrawer}
          statusMessage={router.statusMessage}
          onSetStatus={flashStatus}
          onReturnToHub={handleReturnToHub}
          onOpenNewThread={() => setRouter((r) => setOverlay(r, { kind: "newThread" }))}
          onOpenModelPicker={(currentInstanceId, currentModel, currentSelection) =>
            setRouter((r) =>
              r.route.view === "session"
                ? setOverlay(r, {
                    kind: "modelPicker",
                    threadId: r.route.threadId,
                    currentInstanceId,
                    currentModel,
                    currentSelection,
                  })
                : r,
            )
          }
          onOpenEffortPicker={(currentSelection) =>
            setRouter((r) =>
              r.route.view === "session"
                ? setOverlay(r, {
                    kind: "effortPicker",
                    threadId: r.route.threadId,
                    currentSelection,
                  })
                : r,
            )
          }
          onOpenDiff={(title, turnCount) =>
            setRouter((r) =>
              r.route.view === "session"
                ? setOverlay(r, {
                    kind: "diff",
                    threadId: r.route.threadId,
                    title,
                    turnCount,
                  })
                : r,
            )
          }
          onOpenContext={() => setRouter((r) => setOverlay(r, { kind: "context" }))}
          onClearThread={(vm) => {
            client
              .createThread({
                projectId: vm.projectId as ProjectId,
                title: "New thread",
                modelSelection: vm.modelSelection,
                runtimeMode: vm.runtimeMode,
                branch: vm.branch,
              })
              .then((newId) => {
                setRouter((r) => enterSession(r, newId));
                flashStatus("Started fresh thread");
              })
              .catch((err: unknown) => {
                flashStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
              });
          }}
          onQuit={() => exit()}
          onRegisterCommandRunner={handleRegisterCommandRunner}
          onOpenHelp={() => setRouter((r) => setOverlay(r, { kind: "help" }))}
          onOpenTheme={handleOpenTheme}
          onViewModelChange={setActiveSessionVm}
          hubThreads={hubRows}
          aliases={aliases}
          recentTargetIds={recentTargetIds}
          onOpenCrossSession={handleOpenCrossSession}
          onCrossSessionSend={handleCrossSessionSend}
        />
      )}
    </Box>
  );
}
