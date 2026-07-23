#!/usr/bin/env bash
set -euo pipefail

# Build and deploy FootLama — main worker + ETL + highlight-cleaner + browser-fetch
#
# Usage:
#   ./scripts/deploy.sh                # deploy everything
#   ./scripts/deploy.sh main           # main worker only
#   ./scripts/deploy.sh etl            # ETL worker only
#   ./scripts/deploy.sh cleaner        # highlight-cleaner only
#   ./scripts/deploy.sh browser-fetch  # browser-fetch worker only

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TARGET="${1:-all}"

# Load CLOUDFLARE_API_TOKEN from .env if not already set
if [[ -z "${CLOUDFLARE_API_TOKEN:-}" && -f "$REPO_ROOT/.env" ]]; then
  export CLOUDFLARE_API_TOKEN
  CLOUDFLARE_API_TOKEN="$(grep '^CLOUDFLARE_API_TOKEN=' "$REPO_ROOT/.env" | cut -d= -f2-)"
fi
if [[ -z "${CLOUDFLARE_ACCOUNT_ID:-}" && -f "$REPO_ROOT/.env" ]]; then
  export CLOUDFLARE_ACCOUNT_ID
  CLOUDFLARE_ACCOUNT_ID="$(grep '^CLOUDFLARE_ACCOUNT_ID=' "$REPO_ROOT/.env" | cut -d= -f2-)"
fi

deploy_main() {
  # --- Build SPA ---
  echo "=== Building FootLama SPA ==="
  cd "$REPO_ROOT/app"
  pnpm install --frozen-lockfile 2>/dev/null || pnpm install
  pnpm run build
  echo ""

  # --- Build Worker ---
  echo "=== Building Worker ==="
  cd "$REPO_ROOT"
  bash scripts/build-cloudflare.sh

  # --- Deploy Worker ---
  echo "=== Deploying topbin ==="
  cd "$REPO_ROOT"
  npx wrangler deploy
  echo ""
}

deploy_etl() {
  echo "=== Building + Deploying topbin-etl ==="
  cd "$REPO_ROOT"
  bash scripts/build-etl.sh
  cd workers/etl
  npx wrangler deploy
  cd "$REPO_ROOT"
  echo ""
}

deploy_cleaner() {
  echo "=== Deploying topbin-highlight-cleaner ==="
  cd "$REPO_ROOT/workers/highlight-cleaner"
  npx wrangler deploy
  cd "$REPO_ROOT"
  echo ""
}

deploy_browser_fetch() {
  echo "=== Deploying topbin-browser-fetch ==="
  cd "$REPO_ROOT/workers/browser-fetch"
  npx wrangler deploy
  cd "$REPO_ROOT"
  echo ""
}

case "$TARGET" in
  main)          deploy_main ;;
  etl)           deploy_etl ;;
  cleaner)       deploy_cleaner ;;
  browser-fetch) deploy_browser_fetch ;;
  all)
    deploy_main
    deploy_etl
    deploy_cleaner
    deploy_browser_fetch
    ;;
  *)
    echo "Unknown target: $TARGET"
    echo "Usage: $0 [all|main|etl|cleaner|browser-fetch]"
    exit 1
    ;;
esac

echo "=== Deploy complete ==="
