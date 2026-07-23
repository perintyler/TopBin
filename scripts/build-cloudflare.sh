#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="$REPO_ROOT/dist"

mkdir -p "$DIST_DIR"

BUILD_COMMIT="$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"

echo "Building topbin worker (commit: $BUILD_COMMIT)..."
"$REPO_ROOT/node_modules/.pnpm/esbuild@0.27.3/node_modules/esbuild/bin/esbuild" "$REPO_ROOT/src/index.ts" \
  --bundle \
  --format=esm \
  --target=esnext \
  --platform=neutral \
  --main-fields=main,module \
  --external:cloudflare:workers \
  --external:node:async_hooks \
  --define:__BUILD_COMMIT__="\"$BUILD_COMMIT\"" \
  --outfile="$DIST_DIR/worker.js" \
  --minify

echo "Built worker → $DIST_DIR/worker.js"
