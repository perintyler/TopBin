#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ETL_DIR="$REPO_ROOT/workers/etl"
DIST_DIR="$ETL_DIR/dist"

mkdir -p "$DIST_DIR"

echo "Building topbin-etl worker..."
"$REPO_ROOT/node_modules/.pnpm/esbuild@0.27.3/node_modules/esbuild/bin/esbuild" "$ETL_DIR/src/index.ts" \
  --bundle \
  --format=esm \
  --target=esnext \
  --platform=neutral \
  --main-fields=main,module \
  --external:cloudflare:workers \
  --external:node:async_hooks \
  --outfile="$DIST_DIR/worker.js" \
  --minify

echo "Built ETL worker → $DIST_DIR/worker.js"
