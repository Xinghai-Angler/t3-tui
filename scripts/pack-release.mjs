#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP_DIR = join(ROOT, "apps/tui");
const DIST_ENTRY = join(APP_DIR, "dist/main.mjs");
const PACK_DIR = join(ROOT, "dist-pack");
const RELEASE_DIR = join(ROOT, "release");

const skipBuild = process.argv.includes("--skip-build");

function findNonNodeImports(source) {
  const specs = new Set();
  const staticRe = /^(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/gm;
  const dynamicRe = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  const requireRe = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;

  // Strip block and line-start comments so JSDoc examples do not trigger false positives.
  const uncommented = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const re of [staticRe, dynamicRe, requireRe]) {
    let match;
    while ((match = re.exec(uncommented)) !== null) {
      const spec = match[1];
      if (!spec.startsWith("node:") && !spec.startsWith("./") && !spec.startsWith("../")) {
        specs.add(spec);
      }
    }
  }
  return [...specs].sort();
}

function main() {
  if (!skipBuild) {
    execFileSync("pnpm", ["--filter", "t3-tui", "build"], {
      cwd: ROOT,
      stdio: "inherit",
    });
  }

  if (!existsSync(DIST_ENTRY)) {
    throw new Error(`Missing bundle at ${DIST_ENTRY}. Run "pnpm run build" first.`);
  }

  const bundleSource = readFileSync(DIST_ENTRY, "utf8");
  const badImports = findNonNodeImports(bundleSource);
  if (badImports.length > 0) {
    throw new Error(
      `Bundle contains non-node external imports (${badImports.join(", ")}). Cannot emit standalone package.`,
    );
  }

  const appPkg = JSON.parse(readFileSync(join(APP_DIR, "package.json"), "utf8"));
  const version = appPkg.version;
  const description = appPkg.description || "Claude Code style dual-view TUI for T3 Code";

  rmSync(PACK_DIR, { recursive: true, force: true });
  mkdirSync(join(PACK_DIR, "bin"), { recursive: true });
  mkdirSync(RELEASE_DIR, { recursive: true });

  const outBin = join(PACK_DIR, "bin/t3-tui.mjs");
  copyFileSync(DIST_ENTRY, outBin);
  chmodSync(outBin, 0o755);

  for (const doc of ["README.md", "README.zh-CN.md", "LICENSE", "THIRD_PARTY_NOTICES.md"]) {
    const src = join(ROOT, doc);
    if (!existsSync(src)) {
      throw new Error(`Missing required release file: ${src}`);
    }
    copyFileSync(src, join(PACK_DIR, doc));
  }

  const packPkg = {
    name: "t3-tui",
    version,
    description,
    type: "module",
    license: "MIT",
    engines: { node: ">=22" },
    bin: { "t3-tui": "./bin/t3-tui.mjs" },
    files: ["bin/", "README.md", "README.zh-CN.md", "LICENSE", "THIRD_PARTY_NOTICES.md"],
    repository: {
      type: "git",
      url: "git+https://github.com/Xinghai-Angler/t3-tui.git",
    },
    homepage: "https://github.com/Xinghai-Angler/t3-tui#readme",
    bugs: {
      url: "https://github.com/Xinghai-Angler/t3-tui/issues",
    },
  };
  writeFileSync(join(PACK_DIR, "package.json"), `${JSON.stringify(packPkg, null, 2)}\n`, "utf8");

  const tarballName = execFileSync(
    "npm",
    ["pack", "--pack-destination", RELEASE_DIR],
    {
      cwd: PACK_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    },
  )
    .trim()
    .split(/\r?\n/)
    .pop();

  if (!tarballName) {
    throw new Error("npm pack did not report a tarball filename.");
  }

  const tarballPath = join(RELEASE_DIR, tarballName);
  const tmpDir = mkdtempSync(join(tmpdir(), "t3-tui-pack-check-"));
  try {
    execFileSync("tar", ["-xzf", tarballPath, "-C", tmpDir], { stdio: "inherit" });
    const smokeBin = join(tmpDir, "package/bin/t3-tui.mjs");
    const helpOut = execFileSync(process.execPath, [smokeBin, "--help"], {
      cwd: tmpDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });
    if (!helpOut.includes("t3-tui")) {
      throw new Error(`Smoke test output did not contain "t3-tui":\n${helpOut}`);
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`Packed standalone release: ${tarballPath}`);
  console.log(`Smoke test passed (zero non-node imports).`);
}

main();
