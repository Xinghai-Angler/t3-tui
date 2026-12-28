#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
INSTALL_DIR="${T3_TUI_INSTALL_DIR:-$HOME/.t3/t3-tui/bin}"
BIN_DIR="${T3_TUI_BIN_DIR:-$HOME/.local/bin}"
TARBALL=""
REBUILD=0
UNINSTALL=0

while [ $# -gt 0 ]; do
  case "$1" in
    --tarball)
      [ $# -ge 2 ] || { echo "t3-tui install: missing path for --tarball" >&2; exit 1; }
      TARBALL="$2"
      shift 2
      ;;
    --rebuild)
      REBUILD=1
      shift
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    -h|--help)
      cat <<EOF
Usage: sh scripts/install.sh [options]

Options:
  --tarball <path.tgz>  Install from a release tarball (no repo/pnpm needed)
  --rebuild             Force rebuilding apps/tui/dist/main.mjs from repo
  --uninstall           Remove binary and wrapper (keeps ~/.t3/t3-tui/ config)
EOF
      exit 0
      ;;
    *)
      echo "t3-tui install: unknown argument '$1'" >&2
      exit 1
      ;;
  esac
done

if [ "$UNINSTALL" -eq 1 ]; then
  rm -f "$BIN_DIR/t3-tui"
  rm -f "$INSTALL_DIR/t3-tui.mjs" "$INSTALL_DIR/LICENSE" "$INSTALL_DIR/THIRD_PARTY_NOTICES.md"
  rmdir "$INSTALL_DIR" 2>/dev/null || true
  echo "Removed $BIN_DIR/t3-tui and installed files in $INSTALL_DIR (user config under ~/.t3/t3-tui/ preserved)."
  exit 0
fi

if ! command -v node >/dev/null 2>&1; then
  echo "t3-tui install: node (>= 22) is required but not found in PATH." >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "t3-tui install: node >= 22 is required (found $(node -v))." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR" "$BIN_DIR"

if [ -n "$TARBALL" ]; then
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT HUP INT TERM
  tar -xzf "$TARBALL" -C "$TMP_DIR"
  cp "$TMP_DIR/package/bin/t3-tui.mjs" "$INSTALL_DIR/t3-tui.mjs"
  for doc in LICENSE THIRD_PARTY_NOTICES.md; do
    if [ -f "$TMP_DIR/package/$doc" ]; then
      cp "$TMP_DIR/package/$doc" "$INSTALL_DIR/$doc"
    fi
  done
else
  DIST_ENTRY="$REPO_ROOT/apps/tui/dist/main.mjs"
  if [ "$REBUILD" -eq 1 ] || [ ! -f "$DIST_ENTRY" ]; then
    (cd "$REPO_ROOT" && pnpm run build)
  fi
  cp "$DIST_ENTRY" "$INSTALL_DIR/t3-tui.mjs"
  for doc in LICENSE THIRD_PARTY_NOTICES.md; do
    if [ -f "$REPO_ROOT/$doc" ]; then
      cp "$REPO_ROOT/$doc" "$INSTALL_DIR/$doc"
    fi
  done
fi

chmod 755 "$INSTALL_DIR/t3-tui.mjs"

WRAPPER="$BIN_DIR/t3-tui"
cat > "$WRAPPER" <<EOF
#!/bin/sh
exec node '$INSTALL_DIR/t3-tui.mjs' "\$@"
EOF
chmod 755 "$WRAPPER"

"$WRAPPER" --help >/dev/null
echo "Installed t3-tui to $WRAPPER -> $INSTALL_DIR/t3-tui.mjs"

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *)
    echo "Warning: $BIN_DIR is not in your PATH. Add: export PATH=\"$BIN_DIR:\$PATH\"" >&2
    ;;
esac
