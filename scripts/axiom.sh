#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/../.env"

DATASET="topbin"
API="https://api.axiom.co/v1/datasets/_apl?format=legacy"
AUTH="Bearer $AXIOM_ADMIN_TOKEN"

# Defaults
TIMEFRAME="6h"
LIMIT=30

usage() {
  cat <<EOF
Usage: $(basename "$0") <command> [options]

Commands:
  errors          Recent errors and warnings
  requests        Recent API requests
  etl             ETL workflow activity
  twitter         Twitter extraction logs
  stories         Story generation logs
  highlights      Highlights collector summary
  feeds           Feed endpoint activity
  users           Active users
  slow            Slow requests (>500ms)
  query <apl>     Run a raw APL query

Options:
  -t, --time <duration>   Time window (default: 6h). Examples: 15m, 1h, 6h, 24h, 7d
  -n, --limit <n>         Max results (default: 30)
  -v, --verbose           Show full log fields (no truncation)

Examples:
  $(basename "$0") errors
  $(basename "$0") etl -t 24h
  $(basename "$0") twitter -t 7d -n 50
  $(basename "$0") slow -t 1h
  $(basename "$0") query '["topbin"] | where level == "error" | count'
EOF
  exit 1
}

# Parse time string to ISO start/end times
time_range() {
  local tf="$1"
  local num="${tf%[mhd]}"
  local unit="${tf: -1}"
  case "$unit" in
    m) local secs=$((num * 60)) ;;
    h) local secs=$((num * 3600)) ;;
    d) local secs=$((num * 86400)) ;;
    *) echo "Invalid time unit: $unit (use m, h, or d)" >&2; exit 1 ;;
  esac

  if [[ "$OSTYPE" == darwin* ]]; then
    START=$(date -u -v-${secs}S +%Y-%m-%dT%H:%M:%SZ)
  else
    START=$(date -u -d "-${secs} seconds" +%Y-%m-%dT%H:%M:%SZ)
  fi
  END=$(date -u +%Y-%m-%dT%H:%M:%SZ)
}

# Run APL query and return matches
axiom_query() {
  local apl="$1"
  time_range "$TIMEFRAME"

  curl -s -H "Authorization: $AUTH" \
    -H "Content-Type: application/json" \
    -d "{\"startTime\":\"$START\",\"endTime\":\"$END\",\"apl\":$(echo "$apl" | python3 -c 'import sys,json; print(json.dumps(sys.stdin.read()))')}" \
    "$API"
}

# Format output with python
format_logs() {
  local fields="$1"
  python3 -c "
import sys, json

data = json.load(sys.stdin)
status = data.get('status', {})
matched = status.get('rowsMatched', 0)
examined = status.get('rowsExamined', 0)
elapsed = status.get('elapsedTime', 0)

print(f'\033[90m{matched} matches ({examined} examined, {elapsed}ms)\033[0m')
print()

fields = '''$fields'''.strip().split(',')
matches = data.get('matches', [])
if not matches:
    print('No results.')
    sys.exit(0)

for m in matches:
    r = m.get('data', {})
    t = m.get('_time', '')[:19].replace('T', ' ')
    level = r.get('level', '')
    color = {'error': '\033[31m', 'warn': '\033[33m', 'info': '\033[32m'}.get(level, '\033[0m')
    reset = '\033[0m'

    parts = [f'\033[90m{t}\033[0m {color}[{level}]{reset}']
    for f in fields:
        f = f.strip()
        val = r.get(f)
        if val is not None and val != '' and val != 0:
            if isinstance(val, dict):
                val = json.dumps(val, separators=(',', ':'))
            if f == 'message':
                parts.append(str(val))
            else:
                parts.append(f'\033[90m{f}=\033[0m{val}')
    print(' '.join(parts))
"
}

# Verbose format — all non-null fields
format_verbose() {
  python3 -c "
import sys, json

data = json.load(sys.stdin)
status = data.get('status', {})
matched = status.get('rowsMatched', 0)
print(f'\033[90m{matched} matches\033[0m\n')

for m in data.get('matches', []):
    r = m.get('data', {})
    t = m.get('_time', '')[:19].replace('T', ' ')
    level = r.get('level', '')
    color = {'error': '\033[31m', 'warn': '\033[33m', 'info': '\033[32m'}.get(level, '\033[0m')
    reset = '\033[0m'
    print(f'\033[90m{t}\033[0m {color}[{level}]{reset} {r.get(\"message\", \"\")}')
    for k, v in sorted(r.items()):
        if v is not None and v != '' and k not in ('level', 'message'):
            if isinstance(v, dict):
                v = json.dumps(v, separators=(',', ':'))
            print(f'  \033[90m{k}:\033[0m {v}')
    print()
"
}

# Parse args
COMMAND=""
VERBOSE=false
RAW_APL=""
POSITIONAL=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    -t|--time) TIMEFRAME="$2"; shift 2 ;;
    -n|--limit) LIMIT="$2"; shift 2 ;;
    -v|--verbose) VERBOSE=true; shift ;;
    -h|--help) usage ;;
    *) POSITIONAL+=("$1"); shift ;;
  esac
done

COMMAND="${POSITIONAL[0]:-}"
[[ -z "$COMMAND" ]] && usage

run_and_format() {
  local apl="$1"
  local fields="$2"
  if $VERBOSE; then
    axiom_query "$apl" | format_verbose
  else
    axiom_query "$apl" | format_logs "$fields"
  fi
}

case "$COMMAND" in
  errors)
    run_and_format \
      "[\"$DATASET\"] | where level in ('error', 'warn') | sort by _time desc | limit $LIMIT" \
      "message,error_message,workflow,path,matchKey"
    ;;

  requests)
    run_and_format \
      "[\"$DATASET\"] | where message == 'request' | sort by _time desc | limit $LIMIT" \
      "message,path,method,status,duration_ms,cache,user"
    ;;

  etl)
    run_and_format \
      "[\"$DATASET\"] | where isnotnull(workflow) | sort by _time desc | limit $LIMIT" \
      "message,workflow,matchKey,workflowId,error_message"
    ;;

  twitter)
    run_and_format \
      "[\"$DATASET\"] | where message contains 'twitter' or message contains 'Twitter' or (workflow == 'highlights-collector' and isnotnull(twitter)) | sort by _time desc | limit $LIMIT" \
      "message,twitter,reddit,scorebat,total,source,count,error_message"
    ;;

  stories)
    run_and_format \
      "[\"$DATASET\"] | where message contains 'story' or message contains 'Story' or message contains 'narrative' or workflow == 'story' | sort by _time desc | limit $LIMIT" \
      "message,matchKey,workflow,tokens,model,error_message"
    ;;

  highlights)
    run_and_format \
      "[\"$DATASET\"] | where workflow == 'highlights-collector' or message contains 'highlight-collector' or message contains 'highlights-collector' | sort by _time desc | limit $LIMIT" \
      "message,twitter,reddit,scorebat,total,inserted,source,error_message"
    ;;

  feeds)
    run_and_format \
      "[\"$DATASET\"] | where message == 'request' and (path contains 'feed' or path contains 'batch' or path contains 'next') | sort by _time desc | limit $LIMIT" \
      "message,path,status,duration_ms,cache,user"
    ;;

  users)
    axiom_query "[\"$DATASET\"] | where message == 'request' and isnotnull(user) | summarize count() by user | sort by count_ desc | limit $LIMIT" | \
    python3 -c "
import sys, json
data = json.load(sys.stdin)
status = data.get('status', {})
print(f'\033[90m{status.get(\"rowsExamined\", 0)} requests examined\033[0m\n')

for entry in data.get('buckets', {}).get('totals', []):
    user = entry.get('group', {}).get('user', '?')
    count = int(entry.get('aggregations', [{}])[0].get('value', 0))
    bar = '#' * min(count // 5, 40)
    print(f'  {user:<30} {count:>5}  \033[36m{bar}\033[0m')
"
    ;;

  slow)
    run_and_format \
      "[\"$DATASET\"] | where message == 'request' and duration_ms > 500 | sort by duration_ms desc | limit $LIMIT" \
      "message,path,method,status,duration_ms,user"
    ;;

  query)
    RAW_APL="${POSITIONAL[1]:-}"
    [[ -z "$RAW_APL" ]] && { echo "Usage: $(basename "$0") query '<APL query>'" >&2; exit 1; }
    if $VERBOSE; then
      axiom_query "$RAW_APL" | format_verbose
    else
      axiom_query "$RAW_APL" | python3 -c "
import sys, json
data = json.load(sys.stdin)
status = data.get('status', {})
print(f'\033[90m{status.get(\"rowsMatched\", 0)} matches\033[0m\n')

# Show aggregation results if present
totals = data.get('buckets', {}).get('totals', [])
if totals:
    for entry in totals:
        group = entry.get('group', {})
        aggs = {a['op']: a['value'] for a in entry.get('aggregations', [])}
        parts = [f'{k}={v}' for k, v in group.items()]
        parts += [f'{k}={v}' for k, v in aggs.items()]
        print('  '.join(parts))
else:
    matches = data.get('matches', [])
    if matches:
        for m in matches:
            r = m.get('data', {})
            t = m.get('_time', '')[:19].replace('T', ' ')
            items = [f'\033[90m{t}\033[0m']
            for k, v in r.items():
                if v is not None and v != '':
                    items.append(f'{k}={v}')
            print(' '.join(items))
    else:
        print('No results.')
"
    fi
    ;;

  *)
    echo "Unknown command: $COMMAND" >&2
    usage
    ;;
esac
