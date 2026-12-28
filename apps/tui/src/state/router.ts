import type { ModelSelection } from "../t3-bridge/index.ts";
import type { CrossSessionMode } from "./crossSession.ts";

export type HubGroupKey =
  | "needs-you"
  | "running"
  | "pinned"
  | "active"
  | "snoozed"
  | "settled"
  | "archived";

export interface HubRouteState {
  readonly view: "hub";
  readonly filter: string;
  readonly cursorKey?: string;
  readonly cursorThreadId?: string;
  readonly collapsedGroups: ReadonlySet<HubGroupKey>;
}

export interface SessionRouteState {
  readonly view: "session";
  readonly threadId: string;
  readonly followTail: boolean;
}

export type RouteState = HubRouteState | SessionRouteState;

export type OverlayState =
  | null
  | { readonly kind: "newThread"; readonly preselectedProject?: string }
  | {
      readonly kind: "modelPicker";
      readonly threadId: string;
      readonly currentInstanceId: string;
      readonly currentModel: string;
      readonly currentSelection?: ModelSelection | null;
    }
  | {
      readonly kind: "effortPicker";
      readonly threadId: string;
      readonly currentSelection: ModelSelection;
    }
  | {
      readonly kind: "diff";
      readonly threadId: string;
      readonly title: string;
      readonly turnCount: number;
    }
  | { readonly kind: "help" }
  | { readonly kind: "context" }
  | { readonly kind: "themePicker" }
  | { readonly kind: "snoozePicker"; readonly threadId: string; readonly title: string }
  | { readonly kind: "confirmDelete"; readonly threadId: string; readonly title: string }
  | {
      readonly kind: "crossSession";
      readonly sourceThreadId: string;
      readonly initialMode: CrossSessionMode;
      readonly initialFilter?: string;
      readonly initialTargetThreadId?: string;
    };

export interface AppRouterState {
  readonly route: RouteState;
  readonly lastHub: Omit<HubRouteState, "view">;
  readonly overlay: OverlayState;
  readonly statusMessage: string | null;
}

export const DEFAULT_COLLAPSED_GROUPS: ReadonlySet<HubGroupKey> = new Set<HubGroupKey>([
  "settled",
  "archived",
]);

export function createInitialRouterState(initialRoute?: RouteState, initialOverlay: OverlayState = null): AppRouterState {
  const defaultHub: Omit<HubRouteState, "view"> = {
    filter: "",
    collapsedGroups: new Set(DEFAULT_COLLAPSED_GROUPS),
  };
  return {
    route: initialRoute ?? { view: "hub", ...defaultHub },
    lastHub: defaultHub,
    overlay: initialOverlay,
    statusMessage: null,
  };
}

export function enterSession(state: AppRouterState, threadId: string): AppRouterState {
  const savedHub: Omit<HubRouteState, "view"> =
    state.route.view === "hub"
      ? {
          filter: state.route.filter,
          cursorKey: `thread:${threadId}`,
          cursorThreadId: threadId,
          collapsedGroups: state.route.collapsedGroups,
        }
      : {
          ...state.lastHub,
          cursorKey: `thread:${threadId}`,
          cursorThreadId: threadId,
        };
  return {
    route: { view: "session", threadId, followTail: true },
    lastHub: savedHub,
    overlay: null,
    statusMessage: null,
  };
}

export function returnToHub(state: AppRouterState): AppRouterState {
  const cursorThreadId =
    state.route.view === "session" ? state.route.threadId : state.lastHub.cursorThreadId;
  const cursorKey = cursorThreadId ? `thread:${cursorThreadId}` : state.lastHub.cursorKey;
  return {
    route: {
      view: "hub",
      filter: state.lastHub.filter,
      cursorKey,
      cursorThreadId,
      collapsedGroups: state.lastHub.collapsedGroups,
    },
    lastHub: {
      ...state.lastHub,
      cursorKey,
      cursorThreadId,
    },
    overlay: null,
    statusMessage: null,
  };
}

export function updateHubState(
  state: AppRouterState,
  patch: Partial<Omit<HubRouteState, "view">>,
): AppRouterState {
  if (state.route.view !== "hub") return state;
  const nextHub: HubRouteState = {
    view: "hub",
    filter: patch.filter ?? state.route.filter,
    cursorKey: "cursorKey" in patch ? patch.cursorKey : state.route.cursorKey,
    cursorThreadId: "cursorThreadId" in patch ? patch.cursorThreadId : state.route.cursorThreadId,
    collapsedGroups: patch.collapsedGroups ?? state.route.collapsedGroups,
  };
  return {
    ...state,
    route: nextHub,
    lastHub: {
      filter: nextHub.filter,
      cursorKey: nextHub.cursorKey,
      cursorThreadId: nextHub.cursorThreadId,
      collapsedGroups: nextHub.collapsedGroups,
    },
  };
}

export function toggleHubGroup(state: AppRouterState, group: HubGroupKey): AppRouterState {
  if (state.route.view !== "hub") return state;
  const next = new Set(state.route.collapsedGroups);
  if (next.has(group)) next.delete(group);
  else next.add(group);
  return updateHubState(state, { collapsedGroups: next });
}

export function setOverlay(state: AppRouterState, overlay: OverlayState): AppRouterState {
  return { ...state, overlay };
}

export function setStatusMessage(state: AppRouterState, statusMessage: string | null): AppRouterState {
  return { ...state, statusMessage };
}
