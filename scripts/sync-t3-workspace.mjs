#!/usr/bin/env node
/**
 * Syncs root pnpm-workspace.yaml from t3/ submodule's pnpm-workspace.yaml and
 * transitive workspace:* package closure of the three public @t3tools entry packages.
 *
 * Run after updating t3/:
 *   node scripts/sync-t3-workspace.mjs && pnpm install
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const T3_ROOT = join(ROOT, "t3");
const T3_PACKAGES_DIR = join(T3_ROOT, "packages");
const T3_WORKSPACE_YAML = join(T3_ROOT, "pnpm-workspace.yaml");
const ROOT_WORKSPACE_YAML = join(ROOT, "pnpm-workspace.yaml");

const ENTRY_PACKAGES = [
  "@t3tools/client-runtime",
  "@t3tools/contracts",
  "@t3tools/shared",
];

function stripInlineComment(value) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble && i > 0 && /\s/.test(value[i - 1])) {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

function unquote(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function parseYamlMapSection(yamlText, sectionName) {
  const result = {};
  const lines = yamlText.split(/\r?\n/);
  let inSection = false;
  for (const rawLine of lines) {
    if (!inSection) {
      if (rawLine.trim() === `${sectionName}:`) {
        inSection = true;
      }
      continue;
    }
    if (
      rawLine.length > 0 &&
      !rawLine.startsWith(" ") &&
      !rawLine.startsWith("\t") &&
      !rawLine.startsWith("#")
    ) {
      break;
    }
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^(?:"([^"]+)"|'([^']+)'|([^:\s]+))\s*:\s*(.+)$/);
    if (!match) continue;
    const key = match[1] ?? match[2] ?? match[3];
    const value = unquote(stripInlineComment(match[4]));
    if (key && value) {
      result[key] = value;
    }
  }
  return result;
}

function yamlKey(key) {
  return /^[a-zA-Z0-9._-]+$/.test(key) ? key : JSON.stringify(key);
}

function yamlValue(value) {
  return /^[a-zA-Z0-9._^~*+/-]+$/.test(value) ? value : JSON.stringify(value);
}

function main() {
  if (!existsSync(T3_WORKSPACE_YAML)) {
    throw new Error(`Missing ${T3_WORKSPACE_YAML}. Initialize the t3/ submodule first.`);
  }

  const t3Yaml = readFileSync(T3_WORKSPACE_YAML, "utf8");
  const t3Catalog = parseYamlMapSection(t3Yaml, "catalog");
  const t3Patched = parseYamlMapSection(t3Yaml, "patchedDependencies");

  const pkgByName = new Map();
  for (const entry of readdirSync(T3_PACKAGES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = join(T3_PACKAGES_DIR, entry.name, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (manifest.name) {
      pkgByName.set(manifest.name, { dir: `t3/packages/${entry.name}`, manifest });
    }
  }

  const visited = new Set();
  const queue = [...ENTRY_PACKAGES];
  const closureDirs = [];
  const referencedCatalogKeys = new Set([
    "effect",
    "@types/node",
    "@types/react",
    "@effect/platform-node",
    "@effect/platform-node-shared",
    "react",
    "remark-parse",
    "remark-gfm",
    "remark-cjk-friendly",
    "unified",
  ]);
  const referencedPkgNames = new Set();

  while (queue.length > 0) {
    const name = queue.shift();
    if (visited.has(name)) continue;
    const found = pkgByName.get(name);
    if (!found) {
      throw new Error(`Workspace package ${name} not found under t3/packages/`);
    }
    visited.add(name);
    closureDirs.push(found.dir);
    const allDeps = {
      ...found.manifest.dependencies,
      ...found.manifest.devDependencies,
      ...found.manifest.optionalDependencies,
      ...found.manifest.peerDependencies,
    };
    for (const [depName, spec] of Object.entries(allDeps)) {
      if (typeof spec !== "string") continue;
      if (spec.startsWith("workspace:")) {
        if (!visited.has(depName) && pkgByName.has(depName)) {
          queue.push(depName);
        }
      } else if (spec === "catalog:") {
        referencedCatalogKeys.add(depName);
      }
      referencedPkgNames.add(depName);
    }
  }

  closureDirs.sort();

  const catalogEntries = Object.entries(t3Catalog).sort(([a], [b]) => a.localeCompare(b));

  // Keep only patches relevant to our closure / core deps; prefix paths with t3/.
  const relevantPatchEntries = Object.entries(t3Patched)
    .filter(([patchKey]) => {
      const atIdx = patchKey.lastIndexOf("@");
      const pkgName = atIdx > 0 ? patchKey.slice(0, atIdx) : patchKey;
      return (
        pkgName === "effect" ||
        pkgName === "@effect/platform-node-shared" ||
        pkgName === "@pierre/diffs" ||
        pkgName === "@pierre/trees" ||
        referencedPkgNames.has(pkgName) ||
        referencedCatalogKeys.has(pkgName)
      );
    })
    .filter(([, patchPath]) => existsSync(join(T3_ROOT, patchPath)))
    .sort(([a], [b]) => a.localeCompare(b));

  const lines = [
    "# Generated by scripts/sync-t3-workspace.mjs from t3/pnpm-workspace.yaml.",
    "# Do not edit by hand; run `pnpm run sync:t3` after updating t3/.",
    "packages:",
    "  - apps/tui",
    ...closureDirs.map((dir) => `  - ${dir}`),
    "",
    "allowUnusedPatches: true",
    "",
    "allowBuilds:",
    "  esbuild: true",
    "  koffi: false",
    "  protobufjs: false",
    "",
    "permissions:",
    "  tsdown:",
    "    skills: false",
    "",
    "catalog:",
    ...catalogEntries.map(([k, v]) => `  ${yamlKey(k)}: ${yamlValue(v)}`),
    "",
    "overrides:",
    '  effect: "catalog:"',
    '  "@types/node": "catalog:"',
    '  "@effect/platform-node": "catalog:"',
    '  "@effect/platform-node-shared": "catalog:"',
    "",
  ];

  if (relevantPatchEntries.length > 0) {
    lines.push("patchedDependencies:");
    for (const [k, v] of relevantPatchEntries) {
      lines.push(`  ${yamlKey(k)}: ${yamlValue(`t3/${v}`)}`);
    }
    lines.push("");
  }

  // Ensure transitive catalog references inside closure are always satisfied.
  const missingCatalog = [...referencedCatalogKeys].filter((k) => !(k in t3Catalog));
  if (missingCatalog.length > 0) {
    throw new Error(`Catalog keys missing in t3/pnpm-workspace.yaml: ${missingCatalog.join(", ")}`);
  }

  writeFileSync(ROOT_WORKSPACE_YAML, lines.join("\n"), "utf8");
  console.log(
    `Synced ${closureDirs.length} t3 packages, ${catalogEntries.length} catalog entries, ${relevantPatchEntries.length} patches -> pnpm-workspace.yaml`,
  );
}

main();
