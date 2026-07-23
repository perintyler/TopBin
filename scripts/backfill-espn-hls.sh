#!/usr/bin/env bash
# Backfill ESPN iframe-only highlights with direct HLS URLs derived from thumbnail paths.
#
# Thumbnail pattern:
#   https://a.espncdn.com/media/motion/wsc/{YYYY}/{MMDD}/{UUID}/{UUID}.jpg
# HLS pattern:
#   https://service-pkgespn.akamaized.net/opp/hls/espn/wsc/{YYYY}/{MMDD}/{UUID}/{UUID}/playlist.m3u8
#
# Usage: ./scripts/backfill-espn-hls.sh [--dry-run]

set -euo pipefail

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
  echo "=== DRY RUN ==="
fi

DB="footlama"

# Fetch all ESPN highlights that have an iframe embed but no direct video_url
rows=$(npx wrangler d1 execute "$DB" \
  --command="SELECT id, thumbnail_url FROM highlights WHERE source = 'espn' AND video_url IS NULL AND video_embed IS NOT NULL AND thumbnail_url IS NOT NULL" \
  --remote --json 2>/dev/null)

count=$(echo "$rows" | python3 -c "import json,sys; print(len(json.load(sys.stdin)[0]['results']))")
echo "Found $count ESPN highlights to backfill"

updated=0
skipped=0

echo "$rows" | python3 -c "
import json, sys, re
data = json.load(sys.stdin)
for r in data[0]['results']:
    thumb = r['thumbnail_url'] or ''
    m = re.search(r'/media/motion/wsc/(\d{4})/(\d{4})/([0-9a-f-]{36})/\3\.jpg', thumb)
    if m:
        yyyy, mmdd, uuid = m.group(1), m.group(2), m.group(3)
        hls = f'https://service-pkgespn.akamaized.net/opp/hls/espn/wsc/{yyyy}/{mmdd}/{uuid}/{uuid}/playlist.m3u8'
        print(f\"{r['id']}\t{hls}\")
    else:
        print(f\"{r['id']}\tSKIP\", file=sys.stderr)
" 2>/dev/null | while IFS=$'\t' read -r id hls_url; do
  if [[ "$hls_url" == "SKIP" ]]; then
    ((skipped++)) || true
    continue
  fi

  # Verify the HLS URL is actually reachable
  status=$(curl -s -o /dev/null -w "%{http_code}" "$hls_url")
  if [[ "$status" != "200" ]]; then
    echo "  SKIP $id (HLS returned $status)"
    ((skipped++)) || true
    continue
  fi

  if $DRY_RUN; then
    echo "  WOULD UPDATE $id -> $hls_url"
  else
    npx wrangler d1 execute "$DB" \
      --command="UPDATE highlights SET video_url = '$hls_url', video_embed = NULL WHERE id = '$id'" \
      --remote --json 2>/dev/null > /dev/null
    echo "  UPDATED $id"
  fi
  ((updated++)) || true
done

echo ""
echo "Done. Updated: ${updated:-0}, Skipped: ${skipped:-0}"
