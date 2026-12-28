import * as DateTime from "effect/DateTime";
import {
  isListedThreadLineage,
  T3State,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2ThreadShell,
  type ServerProvider,
} from "../t3-bridge/index.ts";
import type { HubGroupKey } from "./router.ts";

export type ThreadVisualState = "needs-you" | "running" | "failed" | "idle";

export interface HubThreadRow {
  readonly id: string;
  readonly shortId: string;
  readonly projectId: string;
  readonly projectTitle: string;
  readonly title: string;
  readonly branch: string | null;
  readonly providerInstanceId: string;
  readonly providerBadge: string;
  readonly model: string;
  readonly runtimeMode: string;
  readonly state: ThreadVisualState;
  readonly pendingKind: string | null;
  readonly pinned: boolean;
  readonly pinnedAtMs: number;
  readonly pinOrderKey: string | null;
  readonly snoozed: boolean;
  readonly snoozedUntilIso: string | null;
  readonly snoozedUntilMs: number;
  readonly snoozedAtMs: number;
  readonly snoozeLabel: string | null;
  readonly settled: boolean;
  readonly settledAtMs: number;
  readonly archived: boolean;
  readonly isSubagent?: boolean;
  readonly activityAtMs: number;
  readonly updatedAtIso: string;
  readonly updatedAtMs: number;
}

export interface HubGroup {
  readonly key: HubGroupKey;
  readonly label: string;
  readonly items: readonly HubThreadRow[];
  readonly collapsed: boolean;
}

export type HubDisplayLine =
  | { readonly kind: "group"; readonly group: HubGroup }
  | { readonly kind: "thread"; readonly thread: HubThreadRow; readonly groupKey: HubGroupKey };

export function getHubDisplayLineKey(line: HubDisplayLine): string {
  return line.kind === "group" ? `group:${line.group.key}` : `thread:${line.thread.id}`;
}

export type ProviderDisplayEntry = Pick<
  ServerProvider,
  "instanceId" | "driver" | "displayName" | "enabled"
>;

export function formatProviderBadge(
  providerInstanceId: string,
  providers?: readonly ProviderDisplayEntry[],
): string {
  if (providers) {
    const entry = providers.find((p) => p.instanceId === providerInstanceId);
    if (entry) {
      const siblingCount = providers.filter(
        (p) => p.driver === entry.driver && (entry.enabled ? p.enabled : true),
      ).length;
      if (siblingCount > 1) {
        return T3State.ProviderInstanceDisplay.resolveProviderInstanceDisplayName(entry);
      }
    }
  }
  const lower = providerInstanceId.toLowerCase();
  if (lower.startsWith("claude")) return "Claude";
  if (lower.startsWith("antigravity") || lower === "agy") return "Agy";
  if (lower.startsWith("codex")) return "Codex";
  if (lower.startsWith("opencode")) return "OpenCode";
  if (lower.startsWith("cursor")) return "Cursor";
  if (lower.startsWith("kiro")) return "Kiro";
  if (lower.startsWith("grok")) return "Grok";
  if (lower.startsWith("pi")) return "Pi";
  return providerInstanceId.slice(0, 8);
}

export function formatShortId(threadId: string): string {
  const lastColon = threadId.lastIndexOf(":");
  const core = lastColon >= 0 ? threadId.slice(lastColon + 1) : threadId;
  return core.slice(0, 8);
}

export function formatRelativeTime(timestampMs: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return "now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
  const diffMon = Math.floor(diffDay / 30);
  return `${diffMon}mo`;
}

function toMs(dt: DateTime.Utc | null | undefined): number {
  return dt ? DateTime.toEpochMillis(dt) : 0;
}

function toIsoOrNull(dt: DateTime.Utc | null | undefined): string | null {
  return dt ? DateTime.formatIso(dt) : null;
}

function compareIdAsc(a: HubThreadRow, b: HubThreadRow): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function projectSnapshotToHubRows(
  snapshot: OrchestrationV2ShellSnapshot,
  nowMs: number = Date.now(),
  extraArchivedThreads: readonly OrchestrationV2ThreadShell[] = [],
  providers?: readonly ProviderDisplayEntry[],
): readonly HubThreadRow[] {
  const projectById = new Map<string, string>();
  for (const project of snapshot.projects) {
    projectById.set(project.id, project.title);
  }
  const nowIso = new Date(nowMs).toISOString();

  // Merge active snapshot threads + bounded archived threads (deduplicated by id; active wins).
  const mergedById = new Map<string, OrchestrationV2ThreadShell>();
  for (const t of extraArchivedThreads) mergedById.set(t.id, t);
  for (const t of snapshot.archivedThreads ?? []) mergedById.set(t.id, t);
  for (const t of snapshot.threads) mergedById.set(t.id, t);

  const rows: HubThreadRow[] = [];
  for (const thread of mergedById.values()) {
    if (thread.deletedAt !== null && thread.deletedAt !== undefined) continue;
    const pending = thread.pendingRuntimeRequest;
    const rawStatus = thread.status;
    const state: ThreadVisualState =
      pending !== null && pending !== undefined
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
    const providerInstanceId = thread.providerInstanceId || thread.modelSelection.instanceId;
    const updatedAtIso = DateTime.formatIso(thread.updatedAt);
    const updatedAtMs = DateTime.toEpochMillis(thread.updatedAt);

    // Stable turn-level activity timestamp (mirrors official threadSort.ts) so streaming deltas
    // inside a running turn never reorder rows or cause the Hub cursor to jump.
    const latestUserMs = toMs(thread.latestUserMessageAt);
    const reqMs = toMs(thread.latestRunRequestedAt);
    const startMs = toMs(thread.latestRunStartedAt);
    const compMs = toMs(thread.latestRunCompletedAt);
    const turnActivityMs = Math.max(latestUserMs, reqMs, startMs, compMs);
    const activityAtMs = turnActivityMs > 0 ? turnActivityMs : toMs(thread.createdAt) || updatedAtMs;

    const snoozedUntilIso = toIsoOrNull(thread.snoozedUntil);
    const snoozedAtIso = toIsoOrNull(thread.snoozedAt);
    const snoozed = T3State.ThreadSettled.effectiveSnoozed(
      {
        snoozedUntil: snoozedUntilIso,
        snoozedAt: snoozedAtIso,
        hasPendingApprovals: pending !== null && pending !== undefined && pending.kind !== "user_input",
        hasPendingUserInput: pending?.kind === "user_input",
        pendingGuestMessageCount: thread.pendingGuestMessageCount,
        source: { pendingRuntimeRequest: pending },
        runtime: { status: rawStatus, updatedAt: updatedAtIso },
        latestRun: {
          status: rawStatus,
          requestedAt: toIsoOrNull(thread.latestRunRequestedAt),
          startedAt: toIsoOrNull(thread.latestRunStartedAt),
          completedAt: toIsoOrNull(thread.latestRunCompletedAt),
        },
        latestUserMessageAt: toIsoOrNull(thread.latestUserMessageAt),
      },
      { now: nowIso },
    );
    const snoozeLabel =
      snoozed && snoozedUntilIso
        ? T3State.ThreadSettled.snoozeWakeLabel(snoozedUntilIso, { now: nowIso })
        : null;

    const settled =
      thread.settledOverride === "settled" ||
      (thread.settledAt !== null &&
        thread.settledAt !== undefined &&
        thread.settledOverride !== "active");

    rows.push({
      id: thread.id,
      shortId: formatShortId(thread.id),
      projectId: thread.projectId,
      projectTitle: projectById.get(thread.projectId) ?? thread.projectId,
      title: thread.title,
      branch: thread.branch ?? null,
      providerInstanceId,
      providerBadge: formatProviderBadge(providerInstanceId, providers),
      model: thread.modelSelection.model,
      runtimeMode: thread.runtimeMode,
      state,
      pendingKind: pending ? String(pending.kind) : null,
      pinned: thread.pinnedAt !== null && thread.pinnedAt !== undefined,
      pinnedAtMs: toMs(thread.pinnedAt),
      pinOrderKey: thread.pinOrderKey ?? null,
      snoozed,
      snoozedUntilIso,
      snoozedUntilMs: toMs(thread.snoozedUntil),
      snoozedAtMs: toMs(thread.snoozedAt),
      snoozeLabel,
      settled,
      settledAtMs: toMs(thread.settledAt),
      archived: thread.archivedAt !== null && thread.archivedAt !== undefined,
      isSubagent: thread.lineage ? !isListedThreadLineage(thread.lineage) : false,
      activityAtMs,
      updatedAtIso,
      updatedAtMs,
    });
  }

  rows.sort((a, b) => b.activityAtMs - a.activityAtMs || compareIdAsc(a, b));
  return rows;
}

export function filterHubRows(
  rows: readonly HubThreadRow[],
  filter: string,
): readonly HubThreadRow[] {
  const q = filter.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => {
    const haystack = [
      row.title,
      row.projectTitle,
      row.branch ?? "",
      row.providerBadge,
      row.providerInstanceId,
      row.model,
      row.shortId,
      row.id,
    ]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).every((part) => haystack.includes(part));
  });
}

const GROUP_LABELS: Readonly<Record<HubGroupKey, string>> = {
  "needs-you": "Needs You",
  running: "Running",
  pinned: "Pinned",
  active: "Active",
  snoozed: "Snoozed (稍后处理)",
  settled: "Settled",
  archived: "Archived",
};

const GROUP_ORDER: readonly HubGroupKey[] = [
  "needs-you",
  "running",
  "pinned",
  "active",
  "snoozed",
  "settled",
  "archived",
];

function sortBucket(key: HubGroupKey, items: HubThreadRow[]): void {
  switch (key) {
    case "pinned":
      items.sort((a, b) => {
        if (a.pinOrderKey !== null && b.pinOrderKey !== null) {
          if (a.pinOrderKey !== b.pinOrderKey) return a.pinOrderKey < b.pinOrderKey ? -1 : 1;
        } else if (a.pinOrderKey !== null) {
          return -1;
        } else if (b.pinOrderKey !== null) {
          return 1;
        }
        return b.pinnedAtMs - a.pinnedAtMs || compareIdAsc(a, b);
      });
      break;
    case "snoozed":
      items.sort(
        (a, b) =>
          a.snoozedUntilMs - b.snoozedUntilMs ||
          b.snoozedAtMs - a.snoozedAtMs ||
          compareIdAsc(a, b),
      );
      break;
    case "settled":
      items.sort(
        (a, b) =>
          b.settledAtMs - a.settledAtMs || b.activityAtMs - a.activityAtMs || compareIdAsc(a, b),
      );
      break;
    default:
      items.sort((a, b) => b.activityAtMs - a.activityAtMs || compareIdAsc(a, b));
      break;
  }
}

export function groupHubRows(
  rows: readonly HubThreadRow[],
  filter: string,
  collapsedGroups: ReadonlySet<HubGroupKey>,
): {
  readonly groups: readonly HubGroup[];
  readonly displayLines: readonly HubDisplayLine[];
  readonly counts: {
    readonly needsYou: number;
    readonly running: number;
    readonly snoozed: number;
    readonly total: number;
  };
} {
  const filtered = filterHubRows(rows, filter);
  const hasFilter = filter.trim().length > 0;

  const buckets: Record<HubGroupKey, HubThreadRow[]> = {
    "needs-you": [],
    running: [],
    pinned: [],
    active: [],
    snoozed: [],
    settled: [],
    archived: [],
  };

  for (const row of filtered) {
    if (row.archived) {
      buckets.archived.push(row);
    } else if (row.state === "needs-you") {
      buckets["needs-you"].push(row);
    } else if (row.snoozed) {
      buckets.snoozed.push(row);
    } else if (row.state === "running") {
      buckets.running.push(row);
    } else if (row.pinned) {
      buckets.pinned.push(row);
    } else if (row.settled) {
      buckets.settled.push(row);
    } else {
      buckets.active.push(row);
    }
  }

  const groups: HubGroup[] = [];
  const displayLines: HubDisplayLine[] = [];

  for (const key of GROUP_ORDER) {
    const items = buckets[key];
    if (items.length === 0) continue;
    sortBucket(key, items);
    const collapsed = hasFilter ? false : collapsedGroups.has(key);
    const group: HubGroup = {
      key,
      label: GROUP_LABELS[key],
      items,
      collapsed,
    };
    groups.push(group);
    displayLines.push({ kind: "group", group });
    if (!collapsed) {
      for (const thread of items) {
        displayLines.push({ kind: "thread", thread, groupKey: key });
      }
    }
  }

  let needsYou = 0;
  let running = 0;
  let snoozed = 0;
  let total = 0;
  for (const row of rows) {
    if (row.archived) continue;
    total += 1;
    if (row.state === "needs-you") needsYou += 1;
    else if (row.snoozed) snoozed += 1;
    else if (row.state === "running") running += 1;
  }

  return { groups, displayLines, counts: { needsYou, running, snoozed, total } };
}
