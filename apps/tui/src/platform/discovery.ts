import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface CliConnectionArgs {
  readonly url?: string;
  readonly token?: string;
  readonly tokenFile?: string;
  readonly baseDir?: string;
}

export interface T3ServerRuntimeMetadata {
  readonly version: 1;
  readonly pid: number;
  readonly port: number;
  readonly origin: string;
  readonly startedAt: string;
  readonly serviceManaged?: boolean;
  readonly serverVersion?: string;
  readonly host?: string;
  readonly privateNetworkOnly?: boolean;
  readonly ownerId?: string;
  readonly connectTunnel?: {
    readonly pid?: number;
    readonly hostname?: string;
    readonly unreachable?: boolean;
  };
}

export interface LocalT3ServerDiscovery {
  readonly origin: string;
  readonly httpBaseUrl: string;
  readonly wsBaseUrl: string;
  readonly token?: string;
  readonly tokenSource?: "cli" | "cli-file" | "env" | "cache";
  readonly source: "cli" | "env" | "runtime-file";
  readonly baseDir: string;
  readonly runtimeStatePath?: string;
  readonly runtime?: T3ServerRuntimeMetadata;
  readonly isLoopback: boolean;
}

export interface DiscoverLocalT3ServerOptions {
  readonly argv?: ReadonlyArray<string>;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly isProcessAlive?: (pid: number) => boolean;
}

function trimValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

export function normalizeServerOrigin(value: string): string {
  const url = new URL(value);
  url.pathname = url.pathname.replace(/\/+$/, "");
  url.search = "";
  url.hash = "";
  const pathname = url.pathname === "/" ? "" : url.pathname;
  return `${url.origin}${pathname}`;
}

export function websocketBaseUrl(httpBaseUrl: string): string {
  const url = new URL(httpBaseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString().replace(/\/$/, "");
}

export function isLoopbackOrigin(origin: string): boolean {
  const { hostname } = new URL(origin);
  return (
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

export function parseCliConnectionArgs(argv: ReadonlyArray<string>): CliConnectionArgs {
  const parsed: { url?: string; token?: string; tokenFile?: string; baseDir?: string } = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    for (const flag of ["--url", "--token", "--token-file", "--base-dir"] as const) {
      let value: string | undefined;
      if (arg.startsWith(`${flag}=`)) {
        value = trimValue(arg.slice(flag.length + 1));
      } else if (arg === flag) {
        value = trimValue(argv[i + 1]);
        if (value === undefined) {
          throw new Error(`Missing value for CLI flag ${flag}`);
        }
        i += 1;
      } else {
        continue;
      }
      if (value === undefined) {
        throw new Error(`Empty value for CLI flag ${flag}`);
      }
      if (flag === "--url") parsed.url = value;
      else if (flag === "--token") parsed.token = value;
      else if (flag === "--token-file") parsed.tokenFile = value;
      else parsed.baseDir = value;
      break;
    }
  }
  return parsed;
}

export function resolveT3BaseDir(
  env: NodeJS.ProcessEnv = process.env,
  homeDir = homedir(),
): string {
  return trimValue(env.T3_HOME) ?? join(homeDir, ".t3");
}

export function resolveT3TuiConfigDir(
  env: NodeJS.ProcessEnv = process.env,
  homeDir = homedir(),
): string {
  return trimValue(env.T3_TUI_CONFIG_DIR) ?? join(resolveT3BaseDir(env, homeDir), "t3-tui");
}

function defaultIsProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

function readTokenFile(path: string): string {
  if (!existsSync(path)) {
    throw new Error(`Token file not found: ${path}`);
  }
  const content = readFileSync(path, "utf8").trim();
  if (!content) {
    throw new Error(`Token file is empty: ${path}`);
  }
  return content;
}

function readRuntimeMetadata(runtimePath: string): T3ServerRuntimeMetadata | undefined {
  if (!existsSync(runtimePath)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(runtimePath, "utf8"));
  } catch (err) {
    throw new Error(`Failed to parse ${runtimePath}: ${(err as Error).message}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid runtime metadata in ${runtimePath}: expected object`);
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== 1 || typeof obj.pid !== "number" || typeof obj.origin !== "string") {
    return undefined;
  }
  return parsed as T3ServerRuntimeMetadata;
}

export function discoverLocalT3Server(
  options: DiscoverLocalT3ServerOptions = {},
): LocalT3ServerDiscovery {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? homedir();
  const argv = options.argv ?? [];
  const isAlive = options.isProcessAlive ?? defaultIsProcessAlive;
  const cli = parseCliConnectionArgs(argv);
  const baseDir = cli.baseDir ?? resolveT3BaseDir(env, homeDir);

  let token: string | undefined;
  let tokenSource: LocalT3ServerDiscovery["tokenSource"];
  if (cli.token) {
    token = cli.token;
    tokenSource = "cli";
  } else if (cli.tokenFile) {
    token = readTokenFile(cli.tokenFile);
    tokenSource = "cli-file";
  } else {
    const envToken = trimValue(env.T3_TOKEN);
    if (envToken) {
      token = envToken;
      tokenSource = "env";
    }
  }

  // Priority 1: CLI --url
  if (cli.url) {
    const origin = normalizeServerOrigin(cli.url);
    return {
      origin,
      httpBaseUrl: origin,
      wsBaseUrl: websocketBaseUrl(origin),
      token,
      tokenSource,
      source: "cli",
      baseDir,
      isLoopback: isLoopbackOrigin(origin),
    };
  }

  // Priority 2: Environment T3_URL
  const envUrl = trimValue(env.T3_URL);
  if (envUrl) {
    const origin = normalizeServerOrigin(envUrl);
    return {
      origin,
      httpBaseUrl: origin,
      wsBaseUrl: websocketBaseUrl(origin),
      token,
      tokenSource,
      source: "env",
      baseDir,
      isLoopback: isLoopbackOrigin(origin),
    };
  }

  // Priority 3: Read-only ~/.t3/userdata/server-runtime.json with PID liveness check
  const runtimeStatePath = join(baseDir, "userdata", "server-runtime.json");
  const runtime = readRuntimeMetadata(runtimeStatePath);
  if (runtime) {
    if (!isAlive(runtime.pid)) {
      throw new Error(
        `Stale T3 server runtime file at ${runtimeStatePath}: PID ${runtime.pid} is not running. Start t3 server or pass --url.`,
      );
    }
    const origin = normalizeServerOrigin(runtime.origin);
    return {
      origin,
      httpBaseUrl: origin,
      wsBaseUrl: websocketBaseUrl(origin),
      token,
      tokenSource,
      source: "runtime-file",
      baseDir,
      runtimeStatePath,
      runtime,
      isLoopback: isLoopbackOrigin(origin),
    };
  }

  throw new Error(
    `Could not discover a running T3 server (checked --url, T3_URL, and ${runtimeStatePath}). Start t3 or pass --url <origin>.`,
  );
}
