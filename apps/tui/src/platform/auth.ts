import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LocalT3ServerDiscovery } from "./discovery.ts";
import { resolveT3TuiConfigDir } from "./discovery.ts";

export interface CachedLocalSession {
  readonly origin: string;
  readonly token: string;
  readonly issuedAt: string;
}

export function writeFileAtomically(filePath: string, content: string, mode = 0o600): void {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  writeFileSync(tmpPath, content, { encoding: "utf8", mode });
  try {
    chmodSync(tmpPath, mode);
  } catch {
    // Best-effort on filesystems without POSIX chmod support.
  }
  renameSync(tmpPath, filePath);
}

export function getLocalSessionPath(env?: NodeJS.ProcessEnv, homeDir?: string): string {
  return join(resolveT3TuiConfigDir(env, homeDir), "local-session.json");
}

function readCachedSession(sessionPath: string, origin: string): string | undefined {
  if (!existsSync(sessionPath)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(sessionPath, "utf8"));
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  const obj = parsed as Partial<CachedLocalSession>;
  if (obj.origin === origin && typeof obj.token === "string" && obj.token.trim().length > 0) {
    return obj.token.trim();
  }
  return undefined;
}

function resolveT3CommandPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.T3_COMMAND && env.T3_COMMAND.trim().length > 0) {
    return env.T3_COMMAND.trim();
  }
  return "t3";
}

export function issueLocalSessionToken(
  discovery: LocalT3ServerDiscovery,
  options?: { readonly forceRefresh?: boolean; readonly env?: NodeJS.ProcessEnv; readonly homeDir?: string },
): { readonly token: string; readonly source: "cli" | "cli-file" | "env" | "cache" | "issued" } {
  if (discovery.token) {
    return { token: discovery.token, source: discovery.tokenSource ?? "cli" };
  }

  if (!discovery.isLoopback) {
    throw new Error(
      `Refusing to auto-issue or reuse a local session token for non-loopback origin ${discovery.origin}. Pass --token, --token-file, or set T3_TOKEN.`,
    );
  }

  const sessionPath = getLocalSessionPath(options?.env, options?.homeDir);
  if (!options?.forceRefresh) {
    const cached = readCachedSession(sessionPath, discovery.origin);
    if (cached) {
      return { token: cached, source: "cache" };
    }
  }

  const t3Cmd = resolveT3CommandPath(options?.env);
  let output: string;
  try {
    output = execFileSync(t3Cmd, ["auth", "session", "issue", "--token-only"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15_000,
    }).trim();
  } catch (err) {
    const detail = (err as { stderr?: string }).stderr?.trim() || (err as Error).message;
    throw new Error(`Failed to issue local session token via "${t3Cmd} auth session issue --token-only": ${detail}`);
  }

  if (!output) {
    throw new Error(`"${t3Cmd} auth session issue --token-only" returned an empty token`);
  }

  const payload: CachedLocalSession = {
    origin: discovery.origin,
    token: output,
    issuedAt: new Date().toISOString(),
  };
  writeFileAtomically(sessionPath, `${JSON.stringify(payload, null, 2)}\n`, 0o600);
  return { token: output, source: "issued" };
}

export async function verifyLocalSessionToken(
  httpBaseUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(`${httpBaseUrl}/api/auth/session`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (res.status === 401 || res.status === 403) return false;
    if (!res.ok) return true;
    const body = (await res.json()) as { readonly authenticated?: unknown };
    return typeof body?.authenticated === "boolean" ? body.authenticated : true;
  } catch {
    return true;
  }
}
