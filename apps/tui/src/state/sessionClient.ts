import { randomUUID } from "node:crypto";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import {
  CommandId,
  MessageId,
  ORCHESTRATION_V2_WS_METHODS,
  ThreadId,
  WS_METHODS,
  T3Connection,
  T3State,
  type EnvironmentId,
  type ExecutionEnvironmentDescriptor,
  type ModelSelection,
  type OrchestrationGetFullThreadDiffResult,
  type OrchestrationMessageContext,
  type OrchestrationV2Command,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2ThreadShell,
  type ProjectEntry,
  type ProjectId,
  type ProviderApprovalDecision,
  type ProviderUserInputAnswers,
  type RunId,
  type RuntimeMode,
  type RuntimeRequestId,
  type ServerConfig,
} from "../t3-bridge/index.ts";
import { issueLocalSessionToken, verifyLocalSessionToken } from "../platform/auth.ts";
import {
  discoverLocalT3Server,
  type DiscoverLocalT3ServerOptions,
  type LocalT3ServerDiscovery,
} from "../platform/discovery.ts";
import { ensureI18nInitialized } from "../platform/i18n.ts";
import { makeNodePlatformLayer } from "../platform/layers.ts";

export interface ConnectedEnvironmentInfo {
  readonly discovery: LocalT3ServerDiscovery;
  readonly descriptor: ExecutionEnvironmentDescriptor;
  readonly tokenSource: string;
}

export async function probeEnvironment(
  options?: DiscoverLocalT3ServerOptions,
): Promise<ConnectedEnvironmentInfo & { readonly token: string }> {
  const discovery = discoverLocalT3Server(options);
  let issued = issueLocalSessionToken(discovery, {
    env: options?.env,
    homeDir: options?.homeDir,
  });
  if (issued.source === "cache") {
    const valid = await verifyLocalSessionToken(discovery.httpBaseUrl, issued.token);
    if (!valid) {
      issued = issueLocalSessionToken(discovery, {
        forceRefresh: true,
        env: options?.env,
        homeDir: options?.homeDir,
      });
    }
  }

  const descriptor = await Effect.runPromise(
    T3Connection.Environment.fetchRemoteEnvironmentDescriptor({
      httpBaseUrl: discovery.httpBaseUrl,
      timeoutMs: 10_000,
    }).pipe(Effect.provide(FetchHttpClient.layer)),
  );

  const incompatibility = T3Connection.orchestrationProtocolCompatibilityError(descriptor);
  if (incompatibility) {
    throw new Error(incompatibility.message);
  }

  return {
    discovery,
    descriptor,
    token: issued.token,
    tokenSource: issued.source,
  };
}

export function formatShellError(
  error: T3State.ShellState.EnvironmentShells.ShellSyncError,
): string {
  const detail = error.cause instanceof Error ? error.cause.message : "";
  const base = T3State.ShellState.EnvironmentShells.shellErrorText(error);
  return detail ? `${base}: ${detail}` : base;
}

function makeCommandId(): CommandId {
  return `cmd:${randomUUID()}` as CommandId;
}

function makeMessageId(): MessageId {
  return `msg:${randomUUID()}` as MessageId;
}

function makeThreadId(): ThreadId {
  return randomUUID() as ThreadId;
}

export interface T3AppClient {
  readonly info: ConnectedEnvironmentInfo;
  readonly subscribeShell: (
    onUpdate: (state: T3State.ShellState.EnvironmentShells.EnvironmentShellState) => void,
    onError: (err: Error) => void,
  ) => () => void;
  readonly subscribeServerConfig: (
    onUpdate: (config: ServerConfig | null) => void,
    onError: (err: Error) => void,
  ) => () => void;
  readonly subscribeThread: (
    threadId: string,
    onUpdate: (state: T3State.ThreadsState.EnvironmentThreadState) => void,
    onError: (err: Error) => void,
  ) => () => void;
  readonly loadEarlierHistory: (threadId: string) => Promise<void>;
  readonly dispatchCommand: (command: OrchestrationV2Command) => Promise<void>;
  readonly createThread: (input: {
    readonly projectId: ProjectId;
    readonly title: string;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
    readonly branch: string | null;
  }) => Promise<ThreadId>;
  readonly sendMessage: (input: {
    readonly threadId: string;
    readonly text: string;
    readonly modelSelection?: ModelSelection;
    readonly activeRunId?: RunId | null;
    readonly mode: "auto" | "queue" | "steer";
    readonly deliveryIntent?: "auto" | "steer" | "restart";
    readonly senderThreadId?: string;
    readonly context?: OrchestrationMessageContext;
  }) => Promise<void>;
  readonly stopThread: (threadId: string, activeRunId?: RunId | null) => Promise<void>;
  readonly cancelQueuedRun: (threadId: string, runId: RunId) => Promise<void>;
  readonly respondToRequest: (input: {
    readonly threadId: string;
    readonly requestId: RuntimeRequestId;
    readonly decision?: ProviderApprovalDecision;
    readonly answers?: ProviderUserInputAnswers;
  }) => Promise<void>;
  readonly setModelSelection: (
    threadId: string,
    modelSelection: ModelSelection,
    currentInstanceId?: string,
  ) => Promise<void>;
  readonly setRuntimeMode: (threadId: string, runtimeMode: RuntimeMode) => Promise<void>;
  readonly setPinned: (threadId: string, pinned: boolean) => Promise<void>;
  readonly setArchived: (threadId: string, archived: boolean) => Promise<void>;
  readonly getArchivedThreads: () => Promise<readonly OrchestrationV2ThreadShell[]>;
  readonly snoozeThread: (threadId: string, snoozedUntilIso: string) => Promise<void>;
  readonly unsnoozeThread: (threadId: string) => Promise<void>;
  readonly settleThread: (threadId: string, settled: boolean) => Promise<void>;
  readonly deleteThread: (threadId: string) => Promise<void>;
  readonly getFullThreadDiff: (
    threadId: string,
    toTurnCount: number,
  ) => Promise<OrchestrationGetFullThreadDiffResult>;
  readonly searchProjectFiles: (
    cwd: string,
    query: string,
    limit?: number,
  ) => Promise<readonly ProjectEntry[]>;
  readonly dispose: () => Promise<void>;
}

export async function createT3AppClient(
  options?: DiscoverLocalT3ServerOptions,
): Promise<T3AppClient> {
  await ensureI18nInitialized();
  const probed = await probeEnvironment(options);
  const environmentId: EnvironmentId = probed.descriptor.environmentId;

  const platformLayer = makeNodePlatformLayer({
    discovery: probed.discovery,
    environmentId,
    label: probed.descriptor.label,
    token: probed.token,
  });

  const connectionLayer = T3Connection.Connection.layer.pipe(Layer.provideMerge(platformLayer));
  const loaderLayer = Layer.mergeAll(
    T3State.ShellState.ShellSnapshotLoader.layer,
    T3State.ThreadsState.BoundedThreadSnapshotLoader.layer,
    T3State.ThreadsState.ThreadHistoryController.layer,
  );
  const appLayer = Layer.mergeAll(
    T3State.ShellState.EnvironmentShells.layer,
    T3State.ThreadsState.EnvironmentThreads.layer,
    T3State.ServerState.EnvironmentServers.layer(),
  ).pipe(Layer.provideMerge(loaderLayer), Layer.provideMerge(connectionLayer));

  type AppServices = typeof appLayer extends Layer.Layer<infer A, unknown, unknown> ? A : never;
  const runtime = ManagedRuntime.make(appLayer);

  const subscribeStream = <T, R extends AppServices>(
    makeStream: Effect.Effect<Stream.Stream<T, unknown, never>, unknown, R>,
    onUpdate: (value: T) => void,
    onError: (err: Error) => void,
  ) => {
    const controller = new AbortController();
    const program = makeStream.pipe(
      Effect.flatMap((stream) => Stream.runForEach(stream, (value) => Effect.sync(() => onUpdate(value)))),
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          if (!controller.signal.aborted) onError(new Error(Cause.pretty(cause)));
        }),
      ),
    );
    const fiber = runtime.runFork(program);
    return () => {
      controller.abort();
      void runtime.runPromise(Fiber.interrupt(fiber)).catch(() => {});
    };
  };

  const subscribeShell: T3AppClient["subscribeShell"] = (onUpdate, onError) =>
    subscribeStream(
      Effect.map(T3State.ShellState.EnvironmentShells.EnvironmentShells, (shells) =>
        shells.changes(environmentId),
      ),
      onUpdate,
      onError,
    );

  const subscribeServerConfig: T3AppClient["subscribeServerConfig"] = (onUpdate, onError) =>
    subscribeStream(
      Effect.map(T3State.ServerState.EnvironmentServers.EnvironmentServers, (servers) =>
        servers.config(environmentId),
      ),
      onUpdate,
      onError,
    );

  const subscribeThread: T3AppClient["subscribeThread"] = (threadId, onUpdate, onError) =>
    subscribeStream(
      Effect.map(T3State.ThreadsState.EnvironmentThreads.EnvironmentThreads, (threads) =>
        threads.changes({ environmentId, threadId: threadId as ThreadId }),
      ),
      onUpdate,
      onError,
    );

  const loadEarlierHistory = async (threadId: string) => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const threads = yield* T3State.ThreadsState.EnvironmentThreads.EnvironmentThreads;
        yield* threads.loadEarlier({ environmentId, threadId: threadId as ThreadId });
      }),
    );
  };

  const dispatchEnv = <T>(
    run: () => Effect.Effect<
      T,
      unknown,
      T3Connection.EnvironmentSupervisor.EnvironmentSupervisor
    >,
  ): Promise<T> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const registry = yield* T3Connection.EnvironmentRegistry.EnvironmentRegistry;
        return yield* registry.run(environmentId, run());
      }),
    );

  const dispatchCommand = async (command: OrchestrationV2Command) => {
    await dispatchEnv(() =>
      T3Connection.request(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, command),
    );
  };

  const createThread: T3AppClient["createThread"] = async (input) => {
    const threadId = makeThreadId();
    const title = input.title.trim() || "New thread";
    await dispatchCommand({
      type: "thread.create",
      commandId: makeCommandId(),
      threadId,
      projectId: input.projectId,
      title,
      modelSelection: input.modelSelection,
      runtimeMode: input.runtimeMode,
      interactionMode: "default",
      branch: input.branch?.trim() || null,
      worktreePath: null,
      createdBy: "user",
      creationSource: "web",
    });
    return threadId;
  };

  const sendMessage: T3AppClient["sendMessage"] = async (input) => {
    const dispatchMode: Extract<OrchestrationV2Command, { type: "message.dispatch" }>["dispatchMode"] =
      input.mode === "steer" && input.activeRunId
        ? { type: "steer_active", targetRunId: input.activeRunId }
        : input.mode === "queue" && input.activeRunId
          ? { type: "queue_after_active" }
          : input.activeRunId
            ? { type: "queue_after_active" }
            : { type: "start_immediately" };
    await dispatchCommand({
      type: "message.dispatch",
      commandId: makeCommandId(),
      threadId: input.threadId as ThreadId,
      messageId: makeMessageId(),
      text: input.text,
      attachments: [],
      ...(input.modelSelection ? { modelSelection: input.modelSelection } : {}),
      ...(input.deliveryIntent ? { deliveryIntent: input.deliveryIntent } : {}),
      ...(input.senderThreadId ? { senderThreadId: input.senderThreadId as ThreadId } : {}),
      ...(input.context ? { context: input.context } : {}),
      dispatchMode,
      createdBy: "user",
      creationSource: "web",
    });
  };

  const stopThread = async (threadId: string, activeRunId?: RunId | null) => {
    if (activeRunId) {
      await dispatchCommand({
        type: "run.interrupt",
        commandId: makeCommandId(),
        threadId: threadId as ThreadId,
        runId: activeRunId,
      });
    } else {
      await dispatchCommand({
        type: "thread.stop",
        commandId: makeCommandId(),
        threadId: threadId as ThreadId,
      });
    }
  };

  const cancelQueuedRun = async (threadId: string, runId: RunId) => {
    await dispatchCommand({
      type: "queued-run.cancel",
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
      runId,
    });
  };

  const respondToRequest: T3AppClient["respondToRequest"] = async (input) => {
    await dispatchCommand({
      type: "runtime-request.respond",
      commandId: makeCommandId(),
      threadId: input.threadId as ThreadId,
      requestId: input.requestId,
      ...(input.decision ? { decision: input.decision } : {}),
      ...(input.answers ? { answers: input.answers } : {}),
    });
  };

  const setModelSelection = async (
    threadId: string,
    modelSelection: ModelSelection,
    currentInstanceId?: string,
  ) => {
    const commandType =
      currentInstanceId && currentInstanceId !== modelSelection.instanceId
        ? "provider.switch"
        : "thread.model-selection.set";
    await dispatchCommand({
      type: commandType,
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
      modelSelection,
    });
  };

  const setRuntimeMode = async (threadId: string, runtimeMode: RuntimeMode) => {
    await dispatchCommand({
      type: "thread.runtime-mode.set",
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
      runtimeMode,
    });
  };

  const setPinned = async (threadId: string, pinned: boolean) => {
    await dispatchCommand({
      type: pinned ? "thread.pin" : "thread.unpin",
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
    });
  };

  const setArchived = async (threadId: string, archived: boolean) => {
    await dispatchCommand({
      type: archived ? "thread.archive" : "thread.unarchive",
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
    });
  };

  const getArchivedThreads = async (): Promise<readonly OrchestrationV2ThreadShell[]> => {
    const result = await dispatchEnv<{ readonly threads: readonly OrchestrationV2ThreadShell[] }>(() =>
      T3Connection.request(ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot, {}),
    );
    return result.threads;
  };

  const snoozeThread = async (threadId: string, snoozedUntilIso: string) => {
    await dispatchCommand({
      type: "thread.snooze",
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
      snoozedUntil: snoozedUntilIso,
    });
  };

  const unsnoozeThread = async (threadId: string) => {
    await dispatchCommand({
      type: "thread.unsnooze",
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
      reason: "user",
    });
  };

  const settleThread = async (threadId: string, settled: boolean) => {
    if (settled) {
      await dispatchCommand({
        type: "thread.settle",
        commandId: makeCommandId(),
        threadId: threadId as ThreadId,
      });
    } else {
      await dispatchCommand({
        type: "thread.unsettle",
        commandId: makeCommandId(),
        threadId: threadId as ThreadId,
        reason: "user",
      });
    }
  };

  const deleteThread = async (threadId: string) => {
    await dispatchCommand({
      type: "thread.delete",
      commandId: makeCommandId(),
      threadId: threadId as ThreadId,
    });
  };

  const getFullThreadDiff = (
    threadId: string,
    toTurnCount: number,
  ): Promise<OrchestrationGetFullThreadDiffResult> =>
    dispatchEnv(() =>
      T3Connection.request(ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff, {
        threadId: threadId as ThreadId,
        toTurnCount: Math.max(0, toTurnCount),
      }),
    );

  const searchProjectFiles = async (
    cwd: string,
    query: string,
    limit = 12,
  ): Promise<readonly ProjectEntry[]> => {
    const result = await dispatchEnv<{ readonly entries: readonly ProjectEntry[] }>(() =>
      T3Connection.request(WS_METHODS.projectsSearchEntries, { cwd, query, limit }),
    );
    return result.entries;
  };

  return {
    info: {
      discovery: probed.discovery,
      descriptor: probed.descriptor,
      tokenSource: probed.tokenSource,
    },
    subscribeShell,
    subscribeServerConfig,
    subscribeThread,
    loadEarlierHistory,
    dispatchCommand,
    createThread,
    sendMessage,
    stopThread,
    cancelQueuedRun,
    respondToRequest,
    setModelSelection,
    setRuntimeMode,
    setPinned,
    setArchived,
    getArchivedThreads,
    snoozeThread,
    unsnoozeThread,
    settleThread,
    deleteThread,
    getFullThreadDiff,
    searchProjectFiles,
    dispose: () => runtime.dispose(),
  };
}

export async function waitForShellSnapshot(
  client: T3AppClient,
  timeoutMs = 15_000,
): Promise<{
  readonly info: ConnectedEnvironmentInfo;
  readonly snapshot: OrchestrationV2ShellSnapshot;
  readonly status: T3State.ShellState.EnvironmentShells.EnvironmentShellStatus;
}> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let unsubscribe = () => {};
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      unsubscribe();
      reject(new Error(`Timed out after ${timeoutMs}ms waiting for T3 shell snapshot`));
    }, timeoutMs);

    unsubscribe = client.subscribeShell(
      (state) => {
        if (settled) return;
        if (Option.isSome(state.snapshot) && state.status === "live") {
          settled = true;
          clearTimeout(timer);
          unsubscribe();
          resolve({ info: client.info, snapshot: state.snapshot.value, status: state.status });
          return;
        }
        if (Option.isSome(state.error) && state.status === "empty") {
          settled = true;
          clearTimeout(timer);
          unsubscribe();
          reject(new Error(T3State.ShellState.EnvironmentShells.shellErrorText(state.error.value)));
        }
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        reject(err);
      },
    );
  });
}

export async function fetchShellSnapshotOnce(
  options?: DiscoverLocalT3ServerOptions & { readonly timeoutMs?: number },
): Promise<{
  readonly info: ConnectedEnvironmentInfo;
  readonly snapshot: OrchestrationV2ShellSnapshot;
  readonly status: T3State.ShellState.EnvironmentShells.EnvironmentShellStatus;
}> {
  const client = await createT3AppClient(options);
  try {
    return await waitForShellSnapshot(client, options?.timeoutMs ?? 15_000);
  } finally {
    await client.dispose();
  }
}
