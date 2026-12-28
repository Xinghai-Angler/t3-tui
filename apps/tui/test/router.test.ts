import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_COLLAPSED_GROUPS,
  createInitialRouterState,
  enterSession,
  returnToHub,
  setOverlay,
  setStatusMessage,
  toggleHubGroup,
  updateHubState,
} from "../src/state/router.ts";

describe("router", () => {
  it("starts on Hub with settled and archived collapsed", () => {
    const state = createInitialRouterState();
    assert.equal(state.route.view, "hub");
    assert.deepEqual(state.route.collapsedGroups, DEFAULT_COLLAPSED_GROUPS);
    assert.equal(state.overlay, null);
    assert.equal(state.statusMessage, null);
  });

  it("preserves filter, collapsedGroups, and cursor across Hub -> Session -> Hub", () => {
    let state = createInitialRouterState();
    state = updateHubState(state, { filter: "agy", cursorThreadId: "thread-1" });
    state = toggleHubGroup(state, "settled");
    assert.equal(state.route.view === "hub" && state.route.collapsedGroups.has("settled"), false);

    state = enterSession(state, "thread-2");
    assert.equal(state.route.view, "session");
    assert.equal(state.route.view === "session" && state.route.threadId, "thread-2");
    assert.equal(state.overlay, null);

    state = setOverlay(state, {
      kind: "modelPicker",
      threadId: "thread-2",
      currentInstanceId: "claudeAgent",
      currentModel: "claude-sonnet-4",
    });
    state = setStatusMessage(state, "switching");

    state = returnToHub(state);
    assert.equal(state.route.view, "hub");
    if (state.route.view === "hub") {
      assert.equal(state.route.filter, "agy");
      assert.equal(state.route.cursorThreadId, "thread-2");
      assert.equal(state.route.collapsedGroups.has("settled"), false);
      assert.equal(state.route.collapsedGroups.has("archived"), true);
    }
    assert.equal(state.overlay, null);
    assert.equal(state.statusMessage, null);
  });

  it("persists cursorKey on group headers and restores thread key after Session", () => {
    let state = createInitialRouterState();
    state = updateHubState(state, { cursorKey: "group:snoozed", cursorThreadId: undefined });
    assert.equal(state.route.view === "hub" && state.route.cursorKey, "group:snoozed");

    state = enterSession(state, "t1");
    const unchanged = updateHubState(state, { filter: "ignored" });
    assert.equal(unchanged, state);
    const unchangedGroup = toggleHubGroup(state, "archived");
    assert.equal(unchangedGroup, state);

    state = returnToHub(state);
    assert.equal(state.route.view === "hub" && state.route.cursorKey, "thread:t1");
    state = toggleHubGroup(state, "archived");
    assert.equal(state.route.view === "hub" && state.route.collapsedGroups.has("archived"), false);
    state = toggleHubGroup(state, "archived");
    assert.equal(state.route.view === "hub" && state.route.collapsedGroups.has("archived"), true);
  });
});
