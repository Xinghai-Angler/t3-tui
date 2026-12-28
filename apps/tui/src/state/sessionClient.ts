import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import {
  T3Connection,
  T3State,
  type EnvironmentId,
  type ExecutionEnvironmentDescriptor,
  type OrchestrationV2ShellSnapshot,
} from "../t3-bridge/index.ts";
import { issueLocalSessionToken } from "../platform/auth.ts";
import { ensureI18nInitialized } from "../platform/i18n.ts";
import {
  discoverLocalT3Server,
  type DiscoverLocalT3ServerOptions,
  type LocalT3ServerDiscovery,
} from "../platform/discovery.ts";
import { makeNodePlatformLayer } from "../platform/layers.ts";

export interface ThreadSummaryRow {
  readonly id: string;
  readonly shortId: string;
  readonly title: string;
  readonly project: string;
  readonly branch: string | null;
  readonly provider: string;
  readonly model: string;
  readonly state: "needs-you" | "running" | "failed" | "idle";
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly updatedAt: string;
}

export interface ConnectedEnvironmentInfo {
  readonly discovery: LocalT3ServerDiscovery;
  readonly descriptor: ExecutionEnvironmentDescriptor;
  readonly tokenSource: string;
}

export async function probeEnvironment(
  options?: DiscoverLocalT3ServerOptions,
): Promise<ConnectedEnvironmentInfo & { readonly token: string }> {
  const discovery = discoverLocalT3Server(options);
  const issued = issueLocalSessionToken(discovery, {
    env: options?.env,
    homeDir: options?.homeDir,
  });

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

export function extractThreadSummaries(
  snapshot: OrchestrationV2ShellSnapshot,
): readonly ThreadSummaryRow[] {
  const projectById = new Map<string, string>();
  for (const project of snapshot.projects) {
    projectById.set(project.id, project.title);
  }
  const rows: ThreadSummaryRow[] = [];
  for (const thread of snapshot.threads) {
    const rawStatus = thread.status;
    const hasPending = thread.pendingRuntimeRequest !== null && thread.pendingRuntimeRequest !== undefined;
    const state: ThreadSummaryRow["state"] = hasPending
      ? "needs-you"
      : rawStatus === "preparing" ||
          rawStatus === "queued" ||
          rawStatus === "starting" ||
          rawStatus === "running" ||
          rawStatus === "waiting"
        ? "running"
        : rawStatus === "failed"
          ? "failed"
          : "idle";
    const shortId = thread.id.startsWith("mcp:launch:")
      ? thread.id.slice("mcp:launch:".length, "mcp:launch:".length + 8)
      : thread.id.slice(0, 8);
    rows.push({
      id: thread.id,
      shortId,
      title: thread.title,
      project: projectById.get(thread.projectId) ?? thread.projectId,
      branch: thread.branch ?? null,
      provider: thread.providerInstanceId || thread.modelSelection.instanceId,
      model: thread.modelSelection.model,
      state,
      pinned: thread.pinnedAt !== null && thread.pinnedAt !== undefined,
      archived: thread.archivedAt !== null && thread.archivedAt !== undefined,
      updatedAt: DateTime.formatIso(thread.updatedAt),
    });
  }
  rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return rows;
}

export interface LiveShellSession {
  readonly info: ConnectedEnvironmentInfo;
  readonly subscribe: (
    onUpdate: (state: T3State.ShellState.EnvironmentShells.EnvironmentShellState) => void,
    onError: (err: Error) => void,
  ) => () => void;
  readonly dispose: () => Promise<void>;
}

export async function createLiveShellSession(
  options?: DiscoverLocalT3ServerOptions,
): Promise<LiveShellSession> {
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
  const appLayer = T3State.ShellState.EnvironmentShells.layer.pipe(
    Layer.provideMerge(T3State.ShellState.ShellSnapshotLoader.layer),
    Layer.provideMerge(connectionLayer),
  );

  const runtime = ManagedRuntime.make(appLayer);

  const subscribe = (
    onUpdate: (state: T3State.ShellState.EnvironmentShells.EnvironmentShellState) => void,
    onError: (err: Error) => void,
  ) => {
    const controller = new AbortController();
    const program = Effect.gen(function* () {
      const shells = yield* T3State.ShellState.EnvironmentShells.EnvironmentShells;
      yield* shells.changes(environmentId).pipe(
        Stream.runForEach((state) =>
          Effect.sync(() => {
            onUpdate(state);
          }),
        ),
      );
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          if (!controller.signal.aborted) {
            onError(new Error(Cause.pretty(cause)));
          }
        }),
      ),
    );
    const fiber = runtime.runFork(program);
    return () => {
      controller.abort();
      void runtime.runPromise(Fiber.interrupt(fiber));
    };
  };

  return {
    info: {
      discovery: probed.discovery,
      descriptor: probed.descriptor,
      tokenSource: probed.tokenSource,
    },
    subscribe,
    dispose: () => runtime.dispose(),
  };
}

export async function fetchShellSnapshotOnce(
  options?: DiscoverLocalT3ServerOptions & { readonly timeoutMs?: number },
): Promise<{
  readonly info: ConnectedEnvironmentInfo;
  readonly snapshot: OrchestrationV2ShellSnapshot;
  readonly status: T3State.ShellState.EnvironmentShells.EnvironmentShellStatus;
}> {
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const session = await createLiveShellSession(options);
  try {
    return await new Promise((resolve, reject) => {
      let settled = false;
      let unsubscribe = () => {};
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        unsubscribe();
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for T3 shell snapshot`));
      }, timeoutMs);

      unsubscribe = session.subscribe(
        (state) => {
          if (settled) return;
          if (Option.isSome(state.snapshot) && (state.status === "live" || state.snapshot.value.threads.length >= 0)) {
            if (state.status === "live") {
              settled = true;
              clearTimeout(timer);
              unsubscribe();
              resolve({ info: session.info, snapshot: state.snapshot.value, status: state.status });
            }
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
  } finally {
    await session.dispose();
  }
}
