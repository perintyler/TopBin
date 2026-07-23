#!/usr/bin/env bash
set -euo pipefail

# Upload shared assets (logos, icons) to Cloudflare R2
# Usage: ./upload-r2-assets.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
BUCKET_NAME="barry-share-assets"

# Load env
set -a; source "$REPO_ROOT/.env"; set +a

echo "=== R2 Asset Upload ==="
echo "Bucket: $BUCKET_NAME"
echo ""

upload() {
  local src="$1"
  local key="$2"
  echo "  ↑ $key"
  npx wrangler r2 object put "$BUCKET_NAME/$key" \
    --file="$src" \
    --remote
}

# --- Shared assets ---
echo "→ Shared assets..."
upload "$REPO_ROOT/assets/Barry.png" "Barry.png"
upload "$REPO_ROOT/assets/Barry-rounded-32.png" "Barry-rounded-32.png"
upload "$REPO_ROOT/assets/Barry-rounded-16.png" "Barry-rounded-16.png"

# --- Team logos JSON ---
echo ""
echo "→ Team logos manifest..."
upload "$SCRIPT_DIR/data/team-logos.json" "team-logos.json"

# --- Team logo images ---
echo ""
echo "→ Team logos ($(ls "$SCRIPT_DIR/data/logos/"*.png 2>/dev/null | wc -l | tr -d ' ') files)..."
for logo in "$SCRIPT_DIR/data/logos/"*.png; do
  name=$(basename "$logo")
  upload "$logo" "logos/$name"
done

echo ""
echo "=== Upload complete ==="
