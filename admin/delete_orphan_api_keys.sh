#!/bin/bash

# Clean up orphaned API Gateway API keys that are not attached to any Usage Plan.
# Default mode is dry-run; pass --execute to delete keys.
# Never fetches or prints secret API key values (--no-include-values).

set -euo pipefail

REGION="${AWS_REGION:-us-east-1}"
EXECUTE=false
AUTO_YES=false
DELAY_SECONDS="0.25"

usage() {
    cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Find and optionally delete API Gateway API keys not attached to any Usage Plan.
Runs in dry-run mode by default.

Options:
  --region <region>   AWS region (default: \${AWS_REGION:-us-east-1})
  --execute           Delete orphaned API keys (without this flag, dry-run only)
  --yes               Skip confirmation prompt when --execute is set
  --delay <seconds>   Pause between deletes to reduce throttling (default: 0.25)
  -h, --help          Show this help message
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --region)
            [ $# -ge 2 ] || { echo "Error: --region requires a value" >&2; exit 2; }
            REGION="$2"
            shift 2
            ;;
        --execute)
            EXECUTE=true
            shift
            ;;
        --yes)
            AUTO_YES=true
            shift
            ;;
        --delay)
            [ $# -ge 2 ] || { echo "Error: --delay requires a value" >&2; exit 2; }
            DELAY_SECONDS="$2"
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Error: Unknown option '$1'" >&2
            usage >&2
            exit 2
            ;;
    esac
done

for cmd in aws jq; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Error: '$cmd' is required but not installed." >&2
        exit 1
    fi
done

echo "=== Cleanup Orphaned API Gateway Keys ==="
echo "Region : $REGION"
echo "Mode   : $([ "$EXECUTE" = true ] && echo "EXECUTE (destructive)" || echo "DRY-RUN (no changes)")"
echo ""

echo "Fetching usage plans..."
USAGE_PLANS_JSON=$(aws apigateway get-usage-plans \
    --region "$REGION" \
    --no-cli-pager \
    --output json)

PLAN_COUNT=$(echo "$USAGE_PLANS_JSON" | jq '.items | length')
echo "Found $PLAN_COUNT usage plan(s):"

ATTACHED_IDS_FILE=$(mktemp)
ORPHANS_TSV_FILE=$(mktemp)
trap 'rm -f "$ATTACHED_IDS_FILE" "$ORPHANS_TSV_FILE"' EXIT

while IFS=$'\t' read -r PLAN_ID PLAN_NAME; do
    [ -z "$PLAN_ID" ] && continue
    PLAN_KEYS_JSON=$(aws apigateway get-usage-plan-keys \
        --usage-plan-id "$PLAN_ID" \
        --region "$REGION" \
        --no-cli-pager \
        --output json)
    PLAN_KEY_COUNT=$(echo "$PLAN_KEYS_JSON" | jq '.items | length')
    echo "  - $PLAN_ID ($PLAN_NAME): $PLAN_KEY_COUNT key(s)"
    echo "$PLAN_KEYS_JSON" | jq -r '.items[]?.id // empty' >> "$ATTACHED_IDS_FILE"
done < <(echo "$USAGE_PLANS_JSON" | jq -r '.items[]? | [.id, (.name // "(unnamed)")] | @tsv')

sort -u -o "$ATTACHED_IDS_FILE" "$ATTACHED_IDS_FILE"
ATTACHED_IDS_JSON=$(jq -R . "$ATTACHED_IDS_FILE" | jq -s .)

echo ""
echo "Fetching all API keys (--no-include-values)..."
ALL_KEYS_JSON=$(aws apigateway get-api-keys \
    --no-include-values \
    --region "$REGION" \
    --no-cli-pager \
    --output json)

TOTAL_KEYS=$(echo "$ALL_KEYS_JSON" | jq '.items | length')

echo "$ALL_KEYS_JSON" | jq -r --argjson attached "$ATTACHED_IDS_JSON" '
    ($attached | map({(.): true}) | add // {}) as $keep
    | .items[]?
    | select(($keep[.id] // false) | not)
    | [
        .id,
        ((.name // "(unnamed)") | gsub("[\t\r\n]+"; " ")),
        ((.enabled // false) | tostring),
        (.createdDate // "")
      ]
    | @tsv
' > "$ORPHANS_TSV_FILE"

ORPHAN_COUNT=$(wc -l < "$ORPHANS_TSV_FILE" | tr -d ' ')
ATTACHED_COUNT=$((TOTAL_KEYS - ORPHAN_COUNT))

echo "Summary:"
echo "  Total API keys in region : $TOTAL_KEYS"
echo "  Attached to usage plans  : $ATTACHED_COUNT (preserved)"
echo "  Orphaned (no usage plan) : $ORPHAN_COUNT"
echo ""

if [ "$ORPHAN_COUNT" -eq 0 ]; then
    echo "No orphaned API keys found. Nothing to do."
    exit 0
fi

echo "Orphaned keys (id | name | enabled | createdDate):"
while IFS=$'\t' read -r KEY_ID KEY_NAME KEY_ENABLED KEY_CREATED; do
    printf "  %-12s | %-34s | enabled=%-5s | %s\n" "$KEY_ID" "$KEY_NAME" "$KEY_ENABLED" "$KEY_CREATED"
done < "$ORPHANS_TSV_FILE"
echo ""

if [ "$EXECUTE" = false ]; then
    echo "Dry-run complete. No keys were deleted."
    echo "Re-run with --execute to delete these $ORPHAN_COUNT orphaned API key(s):"
    echo "  $0 --region $REGION --execute"
    exit 0
fi

if [ "$AUTO_YES" = false ]; then
    read -r -p "Delete $ORPHAN_COUNT orphaned API key(s) in $REGION? (yes/no): " CONFIRM
    if [ "$CONFIRM" != "yes" ]; then
        echo "Aborted by user."
        exit 0
    fi
fi

delete_key_with_retry() {
    local key_id="$1"
    local attempt=0
    local max_retries=6
    local backoff=1
    local err_out=""

    while true; do
        if err_out=$(aws apigateway delete-api-key \
            --api-key "$key_id" \
            --region "$REGION" \
            --no-cli-pager 2>&1); then
            return 0
        fi
        if echo "$err_out" | grep -qE "TooManyRequestsException|ThrottlingException|LimitExceededException|Rate exceeded"; then
            attempt=$((attempt + 1))
            if [ "$attempt" -gt "$max_retries" ]; then
                echo "  ! Exhausted retries deleting $key_id: $err_out" >&2
                return 1
            fi
            echo "  ~ Throttled deleting $key_id; retrying in ${backoff}s (attempt $attempt/$max_retries)..." >&2
            sleep "$backoff"
            backoff=$((backoff * 2))
            continue
        fi
        echo "  ! Failed deleting $key_id: $err_out" >&2
        return 1
    done
}

echo ""
echo "Deleting $ORPHAN_COUNT orphaned API key(s)..."
DELETED_COUNT=0
FAILED_COUNT=0
INDEX=0

while IFS=$'\t' read -r KEY_ID KEY_NAME _KEY_ENABLED _KEY_CREATED; do
    INDEX=$((INDEX + 1))
    if delete_key_with_retry "$KEY_ID"; then
        DELETED_COUNT=$((DELETED_COUNT + 1))
        echo "[$INDEX/$ORPHAN_COUNT] Deleted $KEY_ID ($KEY_NAME)"
    else
        FAILED_COUNT=$((FAILED_COUNT + 1))
        echo "[$INDEX/$ORPHAN_COUNT] FAILED  $KEY_ID ($KEY_NAME)" >&2
    fi
    if [ "$DELAY_SECONDS" != "0" ] && [ "$INDEX" -lt "$ORPHAN_COUNT" ]; then
        sleep "$DELAY_SECONDS"
    fi
done < "$ORPHANS_TSV_FILE"

echo ""
echo "=== Cleanup Complete ==="
echo "Deleted : $DELETED_COUNT"
echo "Failed  : $FAILED_COUNT"
echo "Kept    : $ATTACHED_COUNT"

[ "$FAILED_COUNT" -eq 0 ]
