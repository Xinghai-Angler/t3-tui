#!/usr/bin/env node
/**
 * Checks for or upgrades the pinned pingdotgg/t3code submodule (t3/).
 *
 * Usage:
 *   node scripts/upgrade-t3.mjs --check [--json] [--pre]
 *   node scripts/upgrade-t3.mjs --latest [--pre]
 *   node scripts/upgrade-t3.mjs <vX.Y.Z>
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const T3_DIR = join(ROOT, "t3");

function runGit(args, cwd = ROOT) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function parseSemver(tag) {
  const m = tag.match(/^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    tag,
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ?? null,
  };
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return a.prerelease.localeCompare(b.prerelease);
}

function readCurrentPin() {
  const currentSha = runGit(["rev-parse", "HEAD"], T3_DIR);
  let currentTag = null;
  try {
    currentTag = runGit(["describe", "--tags", "--exact-match"], T3_DIR);
  } catch {
    const ledger = join(ROOT, "INTEGRATION.md");
    if (existsSync(ledger)) {
      const m = readFileSync(ledger, "utf8").match(/tag\s+\*\*`(v[^`]+)`\*\*/);
      if (m) currentTag = m[1];
    }
  }
  return { currentTag, currentSha };
}

function fetchRemoteTags(includePre) {
  const out = runGit(["ls-remote", "--tags", "--refs", "origin", "v*"], T3_DIR);
  const parsed = [];
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/refs\/tags\/(v[^\s]+)$/);
    if (!m) continue;
    const sv = parseSemver(m[1]);
    if (!sv) continue;
    if (!includePre && sv.prerelease !== null) continue;
    parsed.push(sv);
  }
  parsed.sort(compareSemver);
  return parsed;
}

function updatePinnedRefs(oldTag, newTag, oldSha, newSha) {
  const files = ["INTEGRATION.md", "README.md", "README.zh-CN.md", "THIRD_PARTY_NOTICES.md"];
  for (const rel of files) {
    const full = join(ROOT, rel);
    if (!existsSync(full)) continue;
    let content = readFileSync(full, "utf8");
    if (oldTag && oldTag !== newTag) {
      content = content.split(oldTag).join(newTag);
    }
    if (oldSha && oldSha !== newSha) {
      content = content.split(oldSha).join(newSha);
    }
    writeFileSync(full, content, "utf8");
  }
}

function runStep(label, cmd, args) {
  console.log(`\n==> ${label}: ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: "inherit",
  });
  return res.status === 0;
}

function printUsage() {
  console.log(`Usage:
  node scripts/upgrade-t3.mjs --check [--json] [--pre]
  node scripts/upgrade-t3.mjs --latest [--pre]
  node scripts/upgrade-t3.mjs <vX.Y.Z>`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help") || args.length === 0) {
    printUsage();
    process.exit(args.length === 0 ? 1 : 0);
  }

  const checkMode = args.includes("--check");
  const jsonMode = args.includes("--json");
  const latestMode = args.includes("--latest");
  const includePre = args.includes("--pre");
  const positional = args.filter((a) => !a.startsWith("-"));

  if (!existsSync(T3_DIR)) {
    throw new Error(`Missing t3/ submodule at ${T3_DIR}. Run "git submodule update --init --recursive".`);
  }

  const { currentTag, currentSha } = readCurrentPin();
  const remoteTags = fetchRemoteTags(includePre);
  const latestTag = remoteTags[remoteTags.length - 1]?.tag ?? null;

  if (checkMode) {
    let updateAvailable = false;
    if (latestTag && currentTag) {
      const curSv = parseSemver(currentTag);
      const latSv = parseSemver(latestTag);
      updateAvailable = curSv && latSv ? compareSemver(latSv, curSv) > 0 : latestTag !== currentTag;
    } else if (latestTag) {
      updateAvailable = true;
    }
    const compareUrl =
      currentTag && latestTag
        ? `https://github.com/pingdotgg/t3code/compare/${currentTag}...${latestTag}`
        : null;
    const payload = { currentTag, currentSha, latestTag, updateAvailable, compareUrl };
    if (jsonMode) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(`Current: ${currentTag ?? "unknown"} (${currentSha})`);
      console.log(`Latest:  ${latestTag ?? "none"}`);
      console.log(`Update:  ${updateAvailable ? "available" : "up to date"}`);
      if (compareUrl && updateAvailable) {
        console.log(`Compare: ${compareUrl}`);
      }
    }
    return;
  }

  const targetTag = latestMode ? latestTag : positional[0];
  if (!targetTag) {
    throw new Error("No target tag specified or found on remote.");
  }

  const compareUrl = currentTag
    ? `https://github.com/pingdotgg/t3code/compare/${currentTag}...${targetTag}`
    : null;

  console.log(`Upgrading t3/ from ${currentTag ?? currentSha} -> ${targetTag}`);
  if (compareUrl) console.log(`Compare: ${compareUrl}`);

  execFileSync("git", ["-C", T3_DIR, "fetch", "--depth", "1", "origin", "tag", targetTag], {
    stdio: "inherit",
  });
  execFileSync("git", ["-C", T3_DIR, "checkout", targetTag], {
    stdio: "inherit",
  });

  const newSha = runGit(["rev-parse", "HEAD"], T3_DIR);
  updatePinnedRefs(currentTag, targetTag, currentSha, newSha);

  const steps = [
    ["Sync workspace", process.execPath, ["scripts/sync-t3-workspace.mjs"]],
    ["Install dependencies", "pnpm", ["install"]],
    ["Bridge boundary check", "pnpm", ["run", "check:boundary"]],
    ["Typecheck", "pnpm", ["run", "typecheck"]],
    ["Unit tests", "pnpm", ["run", "test"]],
    ["Standalone build", "pnpm", ["run", "build"]],
  ];

  for (const [label, cmd, cmdArgs] of steps) {
    if (!runStep(label, cmd, cmdArgs)) {
      console.error(`\nUpgrade to ${targetTag} failed at step: ${label}`);
      if (compareUrl) console.error(`Upstream diff: ${compareUrl}`);
      console.error("Inspect apps/tui/src/t3-bridge/ and INTEGRATION.md to adapt breaking changes.");
      process.exit(1);
    }
  }

  console.log(`\nSuccessfully upgraded t3/ to ${targetTag} (${newSha}).`);
  console.log("Run `sh scripts/install.sh --rebuild` (or `pnpm run install:local`) to update ~/.local/bin/t3-tui.");
}

main();
