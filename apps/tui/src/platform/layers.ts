import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Socket from "effect/socket/Socket";

import {
  T3Connection,
  type EnvironmentId,
} from "../t3-bridge/index.ts";
import type { LocalT3ServerDiscovery } from "./discovery.ts";

const unsupported = (detail: string) =>
  new T3Connection.ConnectionBlockedError({
    reason: "unsupported",
    detail,
  });

export function makeNodePlatformLayer(input: {
  readonly discovery: LocalT3ServerDiscovery;
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly token: string;
}) {
  const { discovery, environmentId, label, token } = input;

  const layerConnectivity = T3Connection.Connectivity.layer({
    status: Effect.succeed("unknown" as const),
    changes: Stream.empty,
  });

  const layerWakeups = T3Connection.Wakeups.layer({
    changes: Stream.empty,
  });

  const layerCapabilities = Layer.succeedContext(
    Context.make(
      T3Connection.ClientCapabilities.CloudSession,
      T3Connection.ClientCapabilities.CloudSession.of({
        identity: Effect.succeedNone,
        clerkToken: Effect.fail(unsupported("T3 Connect cloud sign-in is not used in local t3-tui mode.")),
      }),
    ).pipe(
      Context.add(
        T3Connection.ClientCapabilities.PrimaryEnvironmentAuth,
        T3Connection.ClientCapabilities.PrimaryEnvironmentAuth.of({
          bearerToken: Effect.succeed(Option.some(token)),
        }),
      ),
      Context.add(
        T3Connection.ClientCapabilities.RelayDeviceIdentity,
        T3Connection.ClientCapabilities.RelayDeviceIdentity.of({
          deviceId: Effect.succeedNone,
        }),
      ),
      Context.add(
        T3Connection.ClientCapabilities.ClientPresentation,
        T3Connection.ClientCapabilities.ClientPresentation.of({
          metadata: {
            label: "t3-tui",
            deviceType: "desktop",
            os: process.platform,
            surface: "cli",
          },
        }),
      ),
      Context.add(
        T3Connection.ClientCapabilities.SshEnvironmentGateway,
        T3Connection.ClientCapabilities.SshEnvironmentGateway.of({
          provision: () => Effect.fail(unsupported("SSH provisioning is not supported in t3-tui.")),
          prepare: () => Effect.fail(unsupported("SSH connections are not supported in t3-tui.")),
          disconnect: () => Effect.fail(unsupported("SSH connections are not supported in t3-tui.")),
        }),
      ),
    ),
  );

  // Local bearer-only relay stubs (cloud relay is not invoked for direct primary connections).
  const layerRelayStubs = Layer.succeedContext(
    Context.make(
      T3Connection.Relay.ManagedRelay.ManagedRelayDpopSigner,
      T3Connection.Relay.ManagedRelay.ManagedRelayDpopSigner.of({
        proof: () =>
          Effect.fail(
            new T3Connection.Relay.ManagedRelay.ManagedRelayDpopProofCreationError({
              url: "",
              method: "POST",
              cause: new Error("Managed relay DPoP is disabled in local t3-tui mode."),
            }),
          ),
        thumbprint: () =>
          Effect.fail(
            new T3Connection.Relay.ManagedRelay.ManagedRelayDpopKeyLoadError({
              keyStore: "indexed-db",
              cause: new Error("Managed relay DPoP is disabled in local t3-tui mode."),
            }),
          ),
        publicJwk: () =>
          Effect.fail(
            new T3Connection.Relay.ManagedRelay.ManagedRelayDpopKeyLoadError({
              keyStore: "indexed-db",
              cause: new Error("Managed relay DPoP is disabled in local t3-tui mode."),
            }),
          ),
      } as unknown as T3Connection.Relay.ManagedRelay.ManagedRelayDpopSigner["Service"]),
    ).pipe(
      Context.add(
        T3Connection.Relay.ManagedRelay.ManagedRelayClient,
        T3Connection.Relay.ManagedRelay.ManagedRelayClient.of({} as unknown as T3Connection.Relay.ManagedRelay.ManagedRelayClient["Service"]),
      ),
    ),
  );

  const layerStores = Layer.mergeAll(
    Layer.succeed(
      T3Connection.CredentialStore.ConnectionCredentialStore,
      T3Connection.CredentialStore.make({
        get: () => Effect.succeedNone,
        put: () => Effect.void,
        remove: () => Effect.void,
      }),
    ),
    Layer.succeed(
      T3Connection.ProfileStore.ConnectionProfileStore,
      T3Connection.ProfileStore.make({
        get: () => Effect.succeedNone,
        put: () => Effect.void,
        remove: () => Effect.void,
      }),
    ),
    Layer.succeed(
      T3Connection.Persistence.ConnectionTargetStore,
      T3Connection.Persistence.ConnectionTargetStore.of({
        list: Effect.succeed([]),
        listDisabled: Effect.succeed([]),
        listRemoved: Effect.succeed([]),
        listPinned: Effect.succeed([]),
        listLastConnectedRoutes: Effect.succeed(new Map()),
      }),
    ),
    Layer.succeed(
      T3Connection.Persistence.ConnectionRegistrationStore,
      T3Connection.Persistence.ConnectionRegistrationStore.of({
        register: () => Effect.void,
        setRoutes: () => Effect.void,
        remove: () => Effect.void,
        setEnabled: () => Effect.void,
        forgetRemoved: Effect.void,
        setPinned: () => Effect.void,
        setLastConnectedRoute: () => Effect.void,
      }),
    ),
    Layer.succeed(
      T3Connection.Authorization.TokenStore.RemoteDpopAccessTokenStore,
      T3Connection.Authorization.TokenStore.make({
        get: () => Effect.succeedNone,
        put: () => Effect.void,
        remove: () => Effect.void,
      }),
    ),
    Layer.succeed(
      T3Connection.Persistence.EnvironmentCacheStore,
      T3Connection.Persistence.EnvironmentCacheStore.of({
        loadShell: () => Effect.succeedNone,
        saveShell: () => Effect.void,
        loadThread: () => Effect.succeedNone,
        saveThread: () => Effect.void,
        saveThreadIfNewer: () => Effect.succeed(false),
        removeThread: () => Effect.void,
        loadServerConfig: () => Effect.succeedNone,
        saveServerConfig: () => Effect.void,
        loadVcsRefs: () => Effect.succeedNone,
        saveVcsRefs: () => Effect.void,
        removeVcsRefs: () => Effect.void,
        clearVcsRefs: () => Effect.void,
        clear: () => Effect.void,
      }),
    ),
  );

  const primaryRegistration = new T3Connection.PrimaryConnectionRegistration({
    target: new T3Connection.PrimaryConnectionTarget({
      environmentId,
      label,
      httpBaseUrl: discovery.httpBaseUrl,
      wsBaseUrl: discovery.wsBaseUrl,
    }),
  });

  const layerSource = Layer.succeed(
    T3Connection.PlatformConnectionSource.PlatformConnectionSource,
    T3Connection.PlatformConnectionSource.PlatformConnectionSource.of({
      registrations: Stream.make([primaryRegistration]),
    }),
  );

  return Layer.mergeAll(
    layerConnectivity,
    layerWakeups,
    layerCapabilities,
    layerRelayStubs,
    layerStores,
    layerSource,
    FetchHttpClient.layer,
    Socket.layerWebSocketConstructorGlobal,
  );
}
