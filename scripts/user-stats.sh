#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DB_NAME="footlama"

wrangler() {
  "$SCRIPT_DIR/cf.sh" "$@"
}

query() {
  wrangler d1 execute "$DB_NAME" --remote --command "$1" --json 2>/dev/null
}

parse() {
  echo "$1" | python3 -c "
import sys, json
data = json.load(sys.stdin)
results = data[0]['results']
for row in results:
    for k, v in row.items():
        print(v)
" 2>/dev/null
}

echo "========================================="
echo "  TopBin User Stats"
echo "========================================="
echo ""

# Get all users
users_json=$(query "SELECT id, email, name FROM users ORDER BY created_at")
user_list=$(echo "$users_json" | python3 -c "
import sys, json
data = json.load(sys.stdin)
for row in data[0]['results']:
    print(f\"{row['id']}|{row['email']}|{row['name']}\")
" 2>/dev/null)

if [ -z "$user_list" ]; then
  echo "No users found."
  exit 0
fi

while IFS='|' read -r user_id email name; do
  echo "-----------------------------------------"
  echo "  $name ($email)"
  echo "-----------------------------------------"

  # Videos watched all time
  watched_all=$(parse "$(query "SELECT COUNT(*) as c FROM user_interactions WHERE user_id = '$user_id' AND watched = 1")")
  echo "  Videos watched (all time):  ${watched_all:-0}"

  # Videos watched this week
  watched_week=$(parse "$(query "SELECT COUNT(*) as c FROM user_interactions WHERE user_id = '$user_id' AND watched = 1 AND watched_at >= datetime('now', '-7 days')")")
  echo "  Videos watched (this week): ${watched_week:-0}"

  # Videos liked all time
  liked_all=$(parse "$(query "SELECT COUNT(*) as c FROM user_interactions WHERE user_id = '$user_id' AND liked = 1")")
  echo "  Videos liked (all time):    ${liked_all:-0}"

  # Videos disliked all time
  disliked_all=$(parse "$(query "SELECT COUNT(*) as c FROM user_interactions WHERE user_id = '$user_id' AND disliked = 1")")
  echo "  Videos disliked (all time): ${disliked_all:-0}"

  echo ""
done <<< "$user_list"

echo "========================================="
echo "  Global Stats"
echo "========================================="

total_highlights=$(parse "$(query "SELECT COUNT(*) as c FROM highlights")")
total_interactions=$(parse "$(query "SELECT COUNT(*) as c FROM user_interactions")")
total_users=$(parse "$(query "SELECT COUNT(*) as c FROM users")")

echo "  Total users:      ${total_users:-0}"
echo "  Total highlights:  ${total_highlights:-0}"
echo "  Total interactions: ${total_interactions:-0}"
echo ""
