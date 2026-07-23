#!/usr/bin/env bash
set -euo pipefail

# Check whether the live worker is running the latest commit.
# Usage: ./scripts/check-deploy.sh [url]

SITE_URL="${1:-https://topbin.live}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

LOCAL_COMMIT="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
REMOTE_JSON="$(curl -sf "$SITE_URL/api/health" 2>/dev/null || echo '{}')"
REMOTE_COMMIT="$(echo "$REMOTE_JSON" | grep -o '"commit":"[^"]*"' | cut -d'"' -f4)"

echo "Local HEAD:      $LOCAL_COMMIT"
echo "Deployed commit: ${REMOTE_COMMIT:-unknown}"

if [ -z "$REMOTE_COMMIT" ] || [ "$REMOTE_COMMIT" = "unknown" ]; then
  echo ""
  echo "⚠  Could not determine deployed commit."
  echo "   The worker may not include the build commit yet — deploy first."
  exit 1
fi

if [ "$LOCAL_COMMIT" = "$REMOTE_COMMIT" ]; then
  echo ""
  echo "✅ Worker is up to date."
  exit 0
else
  BEHIND="$(git -C "$REPO_ROOT" rev-list --count "$REMOTE_COMMIT".."$LOCAL_COMMIT" 2>/dev/null || echo "?")"
  echo ""
  echo "❌ Worker is ${BEHIND} commit(s) behind."
  echo ""
  git -C "$REPO_ROOT" log --oneline "$REMOTE_COMMIT".."$LOCAL_COMMIT" 2>/dev/null || \
    echo "   (could not list commits — deployed commit may not be in local history)"
  exit 1
fi
