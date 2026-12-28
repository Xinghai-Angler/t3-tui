import {
  T3ComposerContext,
  type EnvironmentId,
  type OrchestrationMessageContext,
  type ThreadId,
} from "../t3-bridge/index.ts";
import type { HubThreadRow } from "./hubProjection.ts";

export type CrossSessionMode = "direct" | "agent";

export interface CrossSessionCandidate {
  readonly thread: HubThreadRow;
  readonly alias: string | null;
  readonly recentRank: number;
  readonly token: string;
}

export function filterCrossSessionCandidates(
  candidates: readonly CrossSessionCandidate[],
  query: string,
): readonly CrossSessionCandidate[] {
  const qRaw = query.trim().toLowerCase();
  if (!qRaw) return candidates;
  const qTokens = qRaw.split(/\s+/);
  const matched = candidates.filter((c) => {
    const haystack = [
      c.alias ?? "",
      c.thread.title,
      c.thread.shortId,
      c.thread.id,
      c.thread.projectTitle,
      c.thread.branch ?? "",
      c.thread.providerBadge,
      c.thread.model,
    ]
      .join(" ")
      .toLowerCase();
    return qTokens.every((tok) => haystack.includes(tok));
  });
  const aliasPrefixRank = (c: CrossSessionCandidate): number => {
    if (!c.alias) return 1;
    const lower = c.alias.toLowerCase();
    if (lower === qRaw) return -1;
    if (lower.startsWith(qRaw)) return 0;
    return 1;
  };
  return [...matched].sort((a, b) => aliasPrefixRank(a) - aliasPrefixRank(b));
}

export function rankCrossSessionTargets(input: {
  readonly threads: readonly HubThreadRow[];
  readonly currentThreadId: string;
  readonly aliases?: Readonly<Record<string, string>>;
  readonly recentTargetIds?: readonly string[];
  readonly query?: string;
}): readonly CrossSessionCandidate[] {
  const { threads, currentThreadId, aliases, recentTargetIds, query } = input;
  const eligible = threads.filter((t) => t.id !== currentThreadId && !t.archived && !t.isSubagent);

  const aliasByThreadId = new Map<string, string>();
  if (aliases) {
    for (const [alias, rawSpec] of Object.entries(aliases)) {
      const spec = rawSpec.trim().toLowerCase();
      if (!spec) continue;
      const exact = eligible.find((t) => t.id.toLowerCase() === spec);
      const match =
        exact ??
        eligible.find(
          (t) => t.shortId.toLowerCase().startsWith(spec) || t.id.toLowerCase().startsWith(spec),
        );
      if (match && !aliasByThreadId.has(match.id)) {
        aliasByThreadId.set(match.id, alias);
      }
    }
  }

  const recentById = new Map<string, number>();
  if (recentTargetIds) {
    for (let i = 0; i < recentTargetIds.length; i += 1) {
      const id = recentTargetIds[i]!;
      if (!recentById.has(id)) recentById.set(id, i);
    }
  }

  const candidates: CrossSessionCandidate[] = eligible.map((thread) => {
    const alias = aliasByThreadId.get(thread.id) ?? null;
    return {
      thread,
      alias,
      recentRank: recentById.get(thread.id) ?? -1,
      token: alias ?? thread.shortId,
    };
  });

  candidates.sort((a, b) => {
    const ha = (a.alias !== null ? 0 : 1) - (b.alias !== null ? 0 : 1);
    if (ha !== 0) return ha;
    const hr = (a.recentRank >= 0 ? 0 : 1) - (b.recentRank >= 0 ? 0 : 1);
    if (hr !== 0) return hr;
    if (a.recentRank >= 0 && b.recentRank >= 0 && a.recentRank !== b.recentRank) {
      return a.recentRank - b.recentRank;
    }
    const hp = (a.thread.pinned ? 0 : 1) - (b.thread.pinned ? 0 : 1);
    if (hp !== 0) return hp;
    if (b.thread.activityAtMs !== a.thread.activityAtMs) {
      return b.thread.activityAtMs - a.thread.activityAtMs;
    }
    return a.thread.id < b.thread.id ? -1 : a.thread.id > b.thread.id ? 1 : 0;
  });

  return query ? filterCrossSessionCandidates(candidates, query) : candidates;
}

export function resolveCrossSessionTarget(
  spec: string,
  candidates: readonly CrossSessionCandidate[],
):
  | { readonly kind: "ok"; readonly candidate: CrossSessionCandidate }
  | { readonly kind: "not_found" }
  | { readonly kind: "ambiguous"; readonly matches: readonly CrossSessionCandidate[] } {
  const q = spec.trim().toLowerCase();
  if (!q) return { kind: "not_found" };

  const exactAlias = candidates.find((c) => c.alias?.toLowerCase() === q);
  if (exactAlias) return { kind: "ok", candidate: exactAlias };

  const exactId = candidates.find((c) => c.thread.id.toLowerCase() === q);
  if (exactId) return { kind: "ok", candidate: exactId };

  const idPrefix = candidates.filter(
    (c) =>
      c.thread.id.toLowerCase().startsWith(q) || c.thread.shortId.toLowerCase().startsWith(q),
  );
  if (idPrefix.length === 1) return { kind: "ok", candidate: idPrefix[0]! };
  if (idPrefix.length > 1) return { kind: "ambiguous", matches: idPrefix };

  const aliasPrefix = candidates.filter((c) => c.alias?.toLowerCase().startsWith(q));
  if (aliasPrefix.length === 1) return { kind: "ok", candidate: aliasPrefix[0]! };
  if (aliasPrefix.length > 1) return { kind: "ambiguous", matches: aliasPrefix };

  return { kind: "not_found" };
}

export function parseCrossSessionArgs(rawArgs: string): {
  readonly targetSpec: string;
  readonly message: string;
} | null {
  const leadingTrimmed = rawArgs.replace(/^\s+/, "");
  if (!leadingTrimmed) return null;
  const match = leadingTrimmed.match(/^(\S+)(?:[ \t]+([\s\S]*)|\r?\n([\s\S]*))?$/);
  if (!match) return null;
  return {
    targetSpec: match[1]!,
    message: (match[2] ?? match[3] ?? "").trim(),
  };
}

export function formatCandidateDetail(c: CrossSessionCandidate): string {
  const stateGlyph =
    c.thread.state === "needs-you" ? "[!]" : c.thread.state === "running" ? "●" : "○";
  return `${c.alias ? `[${c.thread.shortId}] ` : ""}${c.recentRank >= 0 ? "↻ " : ""}${c.thread.pinned ? "★ " : ""}${stateGlyph} ${c.thread.title} · ${c.thread.projectTitle} [${c.thread.providerBadge}]`;
}

export function buildAgentRelayPayload(input: {
  readonly environmentId: EnvironmentId;
  readonly target: Pick<HubThreadRow, "id" | "shortId" | "title">;
  readonly message: string;
}): { readonly text: string; readonly context: OrchestrationMessageContext } {
  const record = T3ComposerContext.threadContextRecord(
    { environmentId: input.environmentId, threadId: input.target.id as ThreadId },
    input.target.title,
  );
  const ref = T3ComposerContext.formatComposerContextReference(record);
  return {
    text: `Regarding ${ref} (threadId: ${input.target.id}):\n${input.message}`,
    context: { version: 1, records: [record] },
  };
}
