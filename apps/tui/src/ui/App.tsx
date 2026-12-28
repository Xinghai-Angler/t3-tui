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
import { ConfirmModal } from "./overlays/ConfirmModal.tsx";
import { ModelPickerModal } from "./overlays/ModelPickerModal.tsx";
import { NewThreadModal } from "./overlays/NewThreadModal.tsx";
import { DiffModal } from "./overlays/DiffModal.tsx";
import { ThemePickerModal } from "./overlays/ThemePickerModal.tsx";
import { SnoozeModal } from "./overlays/SnoozeModal.tsx";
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
import type { MouseEventBus, SpecialKeyBus } from "../platform/mouseInput.ts";
import type { SelectionHandle } from "../platform/screenSelection.ts";
import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadShell,
  ServerConfig,
} from "../t3-bridge/index.ts";

export interface AppProps {
  readonly initialTheme: ClaudeThemeTokens;
  readonly client: T3AppClient;
  readonly mouseBus?: MouseEventBus;
  readonly specialKeyBus?: SpecialKeyBus;
  readonly selection?: SelectionHandle;
  readonly hubKeybinding?: string;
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
  const [hubNowMs, setHubNowMs] = useState(() => Date.now());

  const draftCacheRef = useRef<Map<string, ComposerState>>(new Map());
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
      () => {
        // Non-fatal; model picker will show status message if unavailable.
      },
    );
    return () => {
      unsubShell();
      unsubCfg();
    };
  }, [client]);

  const refreshArchived = useCallback(() => {
    client
      .getArchivedThreads()
      .then((list) => setArchivedThreads(list))
      .catch(() => {
        // Older servers without archive snapshot RPC degrade cleanly.
      });
  }, [client]);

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
    () => (snapshot ? projectSnapshotToHubRows(snapshot, hubNowMs, archivedThreads) : []),
    [snapshot, hubNowMs, archivedThreads],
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

  return (
    <Box flexDirection="column" width={cols} height={rows}>
      {router.overlay ? (
        <Box flexDirection="column" width={cols} height={rows} justifyContent="center" alignItems="center">
          {router.overlay.kind === "help" ? (
            <HelpModal
              theme={theme}
              cols={cols}
              view={router.route.view}
              hubKeybinding={hubKeybinding}
              onClose={() => setRouter((r) => setOverlay(r, null))}
            />
          ) : router.overlay.kind === "themePicker" ? (
            <ThemePickerModal
              theme={theme}
              cols={cols}
              mouseBus={mouseBus}
              currentBase={theme.base}
              onSelect={(base: ThemeBaseName) => {
                setTheme(BUILTIN_THEMES[base]);
                setRouter((r) => setStatusMessage(setOverlay(r, null), `theme -> ${base}`));
              }}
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
                  client.deleteThread(targetId).then(() => refreshArchived()),
                  "thread deleted",
                );
              }}
              onCancel={() => setRouter((r) => setOverlay(r, null))}
            />
          ) : router.overlay.kind === "modelPicker" ? (
            (() => {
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
                  onSelect={(selection) => {
                    setRouter((r) => setOverlay(r, null));
                    runHubAction(
                      client.setModelSelection(pickerOverlay.threadId, selection),
                      `model -> ${selection.instanceId} / ${selection.model}`,
                    );
                  }}
                  onClose={() => setRouter((r) => setOverlay(r, null))}
                />
              );
            })()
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
          theme={theme}
          cols={cols}
          rows={rows}
          client={client}
          mouseBus={mouseBus}
          specialKeyBus={specialKeyBus}
          hubKeybinding={hubKeybinding}
          threadId={router.route.threadId}
          projectTitle={currentProjectMeta?.title ?? currentThreadRow?.projectTitle ?? "project"}
          projectCwd={currentProjectMeta?.workspaceRoot ?? null}
          fallbackTitle={currentThreadRow?.title ?? router.route.threadId.slice(0, 8)}
          fallbackBranch={currentThreadRow?.branch ?? null}
          draftCache={draftCacheRef.current}
          activeInput={!hasOverlay}
          statusMessage={router.statusMessage}
          onSetStatus={flashStatus}
          onReturnToHub={() => setRouter((r) => returnToHub(r))}
          onOpenNewThread={() => setRouter((r) => setOverlay(r, { kind: "newThread" }))}
          onOpenModelPicker={(currentInstanceId, currentModel) =>
            setRouter((r) =>
              r.route.view === "session"
                ? setOverlay(r, {
                    kind: "modelPicker",
                    threadId: r.route.threadId,
                    currentInstanceId,
                    currentModel,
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
          onOpenHelp={() => setRouter((r) => setOverlay(r, { kind: "help" }))}
          onOpenTheme={handleOpenTheme}
          onViewModelChange={setActiveSessionVm}
        />
      )}
    </Box>
  );
}
