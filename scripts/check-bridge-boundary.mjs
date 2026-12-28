#!/usr/bin/env node
/**
 * Enforces the single anti-corruption boundary rule:
 * Only files under apps/tui/src/t3-bridge/ may import from @t3tools/*.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(ROOT, "apps/tui/src");
const BRIDGE_DIR = join(SRC_DIR, "t3-bridge");

const IMPORT_RE =
  /(?:from\s+["']@t3tools\/|import\s*\(\s*["']@t3tools\/|import\s+["']@t3tools\/|require\s*\(\s*["']@t3tools\/)/g;

const violations = [];

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full === BRIDGE_DIR) continue;
      walk(full);
    } else if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(entry.name)) {
      const content = readFileSync(full, "utf8");
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (IMPORT_RE.test(line)) {
          violations.push(`${relative(ROOT, full)}:${idx + 1}: ${line.trim()}`);
        }
        IMPORT_RE.lastIndex = 0;
      });
    }
  }
}

walk(SRC_DIR);

if (violations.length > 0) {
  console.error("Bridge boundary violation: direct @t3tools/* import outside apps/tui/src/t3-bridge/:");
  for (const v of violations) {
    console.error(`  ${v}`);
  }
  process.exit(1);
}

console.log("Bridge boundary check passed (0 violations).");
