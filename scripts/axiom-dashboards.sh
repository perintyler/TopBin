#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/../.env"

API="https://api.axiom.co/v2/dashboards"
AUTH="Bearer $AXIOM_ADMIN_TOKEN"
DATASET="topbin"

create_dashboard() {
  local payload="$1"
  curl -s -X POST "$API" \
    -H "Authorization: $AUTH" \
    -H "Content-Type: application/json" \
    -d "$payload"
}

echo "Creating TopBin Overview dashboard..."
create_dashboard "$(cat <<'PAYLOAD'
{
  "dashboard": {
    "name": "TopBin Overview",
    "description": "Request volume, latency, errors, and user activity",
    "owner": "X-AXIOM-EVERYONE",
    "refreshTime": 60,
    "schemaVersion": 2,
    "timeWindowStart": "qr-now-24h",
    "timeWindowEnd": "qr-now",
    "charts": [
      {
        "id": "requests-total",
        "type": "Statistic",
        "name": "Total Requests",
        "colorScheme": "Blue",
        "query": {
          "apl": "['topbin'] | where message == 'request' | count"
        }
      },
      {
        "id": "errors-total",
        "type": "Statistic",
        "name": "Errors",
        "colorScheme": "Red",
        "query": {
          "apl": "['topbin'] | where level == 'error' | count"
        }
      },
      {
        "id": "avg-latency",
        "type": "Statistic",
        "name": "Avg Latency (ms)",
        "colorScheme": "Teal",
        "customUnits": "ms",
        "query": {
          "apl": "['topbin'] | where message == 'request' | summarize avg(duration_ms)"
        }
      },
      {
        "id": "p95-latency",
        "type": "Statistic",
        "name": "P95 Latency (ms)",
        "colorScheme": "Orange",
        "customUnits": "ms",
        "warningThreshold": "Above",
        "warningThresholdValue": "500",
        "errorThreshold": "Above",
        "errorThresholdValue": "1000",
        "query": {
          "apl": "['topbin'] | where message == 'request' | summarize percentile(duration_ms, 95)"
        }
      },
      {
        "id": "requests-over-time",
        "type": "TimeSeries",
        "name": "Requests Over Time",
        "query": {
          "apl": "['topbin'] | where message == 'request' | summarize count() by bin(_time, 1h)",
          "queryOptions": {
            "timeSeriesVariant": "bars"
          }
        }
      },
      {
        "id": "errors-over-time",
        "type": "TimeSeries",
        "name": "Errors Over Time",
        "query": {
          "apl": "['topbin'] | where level == 'error' | summarize count() by bin(_time, 1h)",
          "queryOptions": {
            "timeSeriesVariant": "bars"
          }
        }
      },
      {
        "id": "latency-over-time",
        "type": "TimeSeries",
        "name": "Latency Over Time",
        "query": {
          "apl": "['topbin'] | where message == 'request' | summarize avg(duration_ms), percentile(duration_ms, 95) by bin(_time, 1h)",
          "queryOptions": {
            "timeSeriesVariant": "line"
          }
        }
      },
      {
        "id": "top-endpoints",
        "type": "TopK",
        "name": "Top Endpoints",
        "query": {
          "apl": "['topbin'] | where message == 'request' | summarize count() by path | top 10 by count_"
        }
      },
      {
        "id": "slowest-endpoints",
        "type": "TopK",
        "name": "Slowest Endpoints (avg ms)",
        "query": {
          "apl": "['topbin'] | where message == 'request' | summarize avg(duration_ms) by path | top 10 by avg_duration_ms"
        }
      },
      {
        "id": "status-codes",
        "type": "TopK",
        "name": "Status Codes",
        "query": {
          "apl": "['topbin'] | where message == 'request' | summarize count() by tostring(status) | top 10 by count_"
        }
      },
      {
        "id": "active-users",
        "type": "TopK",
        "name": "Active Users",
        "query": {
          "apl": "['topbin'] | where message == 'request' and isnotnull(user) | summarize count() by user | top 10 by count_"
        }
      },
      {
        "id": "recent-errors",
        "type": "Table",
        "name": "Recent Errors",
        "query": {
          "apl": "['topbin'] | where level == 'error' | project _time, message, error_message, error_name, path, user | order by _time desc | take 20"
        }
      }
    ],
    "layout": [
      { "i": "requests-total", "x": 0, "y": 0, "w": 3, "h": 2, "minW": 1, "minH": 1 },
      { "i": "errors-total", "x": 3, "y": 0, "w": 3, "h": 2, "minW": 1, "minH": 1 },
      { "i": "avg-latency", "x": 6, "y": 0, "w": 3, "h": 2, "minW": 1, "minH": 1 },
      { "i": "p95-latency", "x": 9, "y": 0, "w": 3, "h": 2, "minW": 1, "minH": 1 },
      { "i": "requests-over-time", "x": 0, "y": 2, "w": 6, "h": 4, "minW": 2, "minH": 2 },
      { "i": "errors-over-time", "x": 6, "y": 2, "w": 6, "h": 4, "minW": 2, "minH": 2 },
      { "i": "latency-over-time", "x": 0, "y": 6, "w": 12, "h": 4, "minW": 2, "minH": 2 },
      { "i": "top-endpoints", "x": 0, "y": 10, "w": 4, "h": 4, "minW": 2, "minH": 2 },
      { "i": "slowest-endpoints", "x": 4, "y": 10, "w": 4, "h": 4, "minW": 2, "minH": 2 },
      { "i": "status-codes", "x": 8, "y": 10, "w": 4, "h": 4, "minW": 2, "minH": 2 },
      { "i": "active-users", "x": 0, "y": 14, "w": 4, "h": 4, "minW": 2, "minH": 2 },
      { "i": "recent-errors", "x": 4, "y": 14, "w": 8, "h": 4, "minW": 2, "minH": 2 }
    ]
  }
}
PAYLOAD
)"

echo ""
echo ""

echo "Creating TopBin User Engagement dashboard..."
create_dashboard "$(cat <<'PAYLOAD'
{
  "dashboard": {
    "name": "TopBin User Engagement",
    "description": "Button clicks, interactions, and user behavior",
    "owner": "X-AXIOM-EVERYONE",
    "refreshTime": 60,
    "schemaVersion": 2,
    "timeWindowStart": "qr-now-7d",
    "timeWindowEnd": "qr-now",
    "charts": [
      {
        "id": "total-clicks",
        "type": "Statistic",
        "name": "Total Button Clicks",
        "colorScheme": "Purple",
        "query": {
          "apl": "['topbin'] | where message != 'request' and level == 'info' and isnotnull(event) | count"
        }
      },
      {
        "id": "total-likes",
        "type": "Statistic",
        "name": "Likes",
        "colorScheme": "Pink",
        "query": {
          "apl": "['topbin'] | where message == 'like' and liked == true | count"
        }
      },
      {
        "id": "total-dislikes",
        "type": "Statistic",
        "name": "Dislikes",
        "colorScheme": "Grey",
        "query": {
          "apl": "['topbin'] | where message == 'dislike' and disliked == true | count"
        }
      },
      {
        "id": "clicks-over-time",
        "type": "TimeSeries",
        "name": "Button Clicks Over Time",
        "query": {
          "apl": "['topbin'] | where message != 'request' and level == 'info' and isnotnull(event) | summarize count() by bin(_time, 1h)",
          "queryOptions": {
            "timeSeriesVariant": "bars"
          }
        }
      },
      {
        "id": "top-buttons",
        "type": "TopK",
        "name": "Most Clicked Buttons",
        "query": {
          "apl": "['topbin'] | where message != 'request' and level == 'info' and isnotnull(event) | summarize count() by event | top 20 by count_"
        }
      },
      {
        "id": "clicks-by-user",
        "type": "TopK",
        "name": "Clicks by User",
        "query": {
          "apl": "['topbin'] | where message != 'request' and level == 'info' and isnotnull(event) | summarize count() by user | top 10 by count_"
        }
      },
      {
        "id": "likes-over-time",
        "type": "TimeSeries",
        "name": "Likes & Dislikes Over Time",
        "query": {
          "apl": "['topbin'] | where message in ('like', 'dislike') | summarize count() by bin(_time, 1d), message",
          "queryOptions": {
            "timeSeriesVariant": "bars"
          }
        }
      },
      {
        "id": "recent-interactions",
        "type": "Table",
        "name": "Recent Interactions",
        "query": {
          "apl": "['topbin'] | where message in ('like', 'dislike') | project _time, message, user, highlightId | order by _time desc | take 30"
        }
      }
    ],
    "layout": [
      { "i": "total-clicks", "x": 0, "y": 0, "w": 4, "h": 2, "minW": 1, "minH": 1 },
      { "i": "total-likes", "x": 4, "y": 0, "w": 4, "h": 2, "minW": 1, "minH": 1 },
      { "i": "total-dislikes", "x": 8, "y": 0, "w": 4, "h": 2, "minW": 1, "minH": 1 },
      { "i": "clicks-over-time", "x": 0, "y": 2, "w": 12, "h": 4, "minW": 2, "minH": 2 },
      { "i": "top-buttons", "x": 0, "y": 6, "w": 6, "h": 5, "minW": 2, "minH": 2 },
      { "i": "clicks-by-user", "x": 6, "y": 6, "w": 6, "h": 5, "minW": 2, "minH": 2 },
      { "i": "likes-over-time", "x": 0, "y": 11, "w": 12, "h": 4, "minW": 2, "minH": 2 },
      { "i": "recent-interactions", "x": 0, "y": 15, "w": 12, "h": 4, "minW": 2, "minH": 2 }
    ]
  }
}
PAYLOAD
)"

echo ""
echo ""

echo "Creating TopBin Scheduled Jobs dashboard..."
create_dashboard "$(cat <<'PAYLOAD'
{
  "dashboard": {
    "name": "TopBin Scheduled Jobs",
    "description": "Cron job health: YouTube RSS, ETL, daily stats email",
    "owner": "X-AXIOM-EVERYONE",
    "refreshTime": 300,
    "schemaVersion": 2,
    "timeWindowStart": "qr-now-7d",
    "timeWindowEnd": "qr-now",
    "charts": [
      {
        "id": "job-runs",
        "type": "Statistic",
        "name": "Total Job Runs",
        "colorScheme": "Blue",
        "query": {
          "apl": "['topbin'] | where source == 'scheduled' and message endswith ':start' | count"
        }
      },
      {
        "id": "job-failures",
        "type": "Statistic",
        "name": "Failures",
        "colorScheme": "Red",
        "query": {
          "apl": "['topbin'] | where source == 'scheduled' and message endswith ':failed' | count"
        }
      },
      {
        "id": "youtube-highlights",
        "type": "Statistic",
        "name": "YouTube Highlights Imported",
        "colorScheme": "Teal",
        "query": {
          "apl": "['topbin'] | where message == 'youtube-rss:complete' | summarize sum(longCount) + sum(shortsCount)"
        }
      },
      {
        "id": "job-timeline",
        "type": "TimeSeries",
        "name": "Job Runs Over Time",
        "query": {
          "apl": "['topbin'] | where source == 'scheduled' and message endswith ':start' | summarize count() by bin(_time, 6h), message",
          "queryOptions": {
            "timeSeriesVariant": "bars"
          }
        }
      },
      {
        "id": "job-failures-timeline",
        "type": "TimeSeries",
        "name": "Job Failures Over Time",
        "query": {
          "apl": "['topbin'] | where source == 'scheduled' and level == 'error' | summarize count() by bin(_time, 6h), message",
          "queryOptions": {
            "timeSeriesVariant": "bars"
          }
        }
      },
      {
        "id": "recent-jobs",
        "type": "Table",
        "name": "Recent Job Activity",
        "query": {
          "apl": "['topbin'] | where source == 'scheduled' | project _time, message, level, cron, error_message, longCount, shortsCount | order by _time desc | take 30"
        }
      }
    ],
    "layout": [
      { "i": "job-runs", "x": 0, "y": 0, "w": 4, "h": 2, "minW": 1, "minH": 1 },
      { "i": "job-failures", "x": 4, "y": 0, "w": 4, "h": 2, "minW": 1, "minH": 1 },
      { "i": "youtube-highlights", "x": 8, "y": 0, "w": 4, "h": 2, "minW": 1, "minH": 1 },
      { "i": "job-timeline", "x": 0, "y": 2, "w": 6, "h": 4, "minW": 2, "minH": 2 },
      { "i": "job-failures-timeline", "x": 6, "y": 2, "w": 6, "h": 4, "minW": 2, "minH": 2 },
      { "i": "recent-jobs", "x": 0, "y": 6, "w": 12, "h": 5, "minW": 2, "minH": 2 }
    ]
  }
}
PAYLOAD
)"

echo ""
echo "Done! View dashboards at https://app.axiom.co/barry-v5qp/dashboards"
