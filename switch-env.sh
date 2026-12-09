#!/bin/bash

# Script to switch active target stack for admin scripts and local frontend dev
# Usage:
#   ./switch-env.sh prod     # Target Production (CloudProjectMarkerCdk, Game enabled)
#   ./switch-env.sh exam     # Target Exam Mode (CloudProjectMarkerCdkExam, Tasks only)
#   ./switch-env.sh stateful # Target Stateful Grader (CloudProjectMarkerCdkStateful)
#   ./switch-env.sh status   # Show current active environment

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET="${1:-status}"

get_stack_output() {
    local stack="$1"
    local region="$2"
    local key="$3"
    aws cloudformation describe-stacks \
        --stack-name "$stack" \
        --region "$region" \
        --no-cli-pager \
        --query "Stacks[0].Outputs[?OutputKey=='$key'].OutputValue" \
        --output text 2>/dev/null || echo ""
}

show_status() {
    echo "=== Current Environment Status ==="
    if [ -f "$SCRIPT_DIR/.env.local" ]; then
        source "$SCRIPT_DIR/.env.local"
        echo "Active config: .env.local"
    else
        source "$SCRIPT_DIR/.env"
        echo "Active config: .env (defaults)"
    fi
    local stack="${STACK_NAME:-CloudProjectMarkerCdk}"
    local region="${AWS_REGION:-us-east-1}"
    local website_url
    website_url=$(get_stack_output "$stack" "$region" "WebsiteUrl")
    echo "Stack Name:  ${stack}"
    echo "AWS Region:  ${region}"
    echo "Exam Mode:   ${REACT_APP_EXAM_MODE:-false}"
    if [ "${REACT_APP_EXAM_MODE}" = "true" ] || [ "${stack}" = "CloudProjectMarkerCdkExam" ]; then
        echo "Mode Type:   Exam Mode (Tasks Grader, 3D Game Disabled)"
    elif [ "${stack}" = "CloudProjectMarkerCdkStateful" ]; then
        echo "Mode Type:   Stateful Grader (C# + Python WebSocket Grader)"
    else
        echo "Mode Type:   Production (Classic & AWS Warrior V2 Game Enabled)"
    fi
    if [ -n "$website_url" ] && [ "$website_url" != "None" ]; then
        echo "Web App URL: ${website_url}"
    fi
    echo "=================================="
    echo ""
    echo "To switch environment:"
    echo "  ./switch-env.sh prod     # Target Production (CloudProjectMarkerCdk)"
    echo "  ./switch-env.sh exam     # Target Exam Mode (CloudProjectMarkerCdkExam)"
    echo "  ./switch-env.sh stateful # Target Stateful Grader (CloudProjectMarkerCdkStateful)"
}

switch_to_stack() {
    local stack="$1"
    local exam_mode="$2"
    local label="$3"
    local region="${AWS_REGION:-us-east-1}"

    echo "REACT_APP_EXAM_MODE=${exam_mode}" > "$SCRIPT_DIR/web-app/.env.local"

    local api_endpoint
    api_endpoint=$(get_stack_output "$stack" "$region" "WebApiEndpoint")
    local website_url
    website_url=$(get_stack_output "$stack" "$region" "WebsiteUrl")

    if [ -n "$api_endpoint" ] && [ "$api_endpoint" != "None" ]; then
        api_endpoint="${api_endpoint%/}"
        echo "export const baseUrl = '${api_endpoint}/Prod/';" > "$SCRIPT_DIR/web-app/src/Constant.js"
        echo "export const baseUrl = '${api_endpoint}/Prod/';" > "$SCRIPT_DIR/web-game/src/constant.js"
    fi

    echo "✓ Switched to ${label} (${stack})"
    [ -n "$website_url" ] && [ "$website_url" != "None" ] && echo "  - Web App:      ${website_url}"
    [ -n "$api_endpoint" ] && [ "$api_endpoint" != "None" ] && echo "  - Web API:      ${api_endpoint}/Prod/"
    echo "  - Exam Mode:    ${exam_mode}"
}

case "$TARGET" in
    prod|production)
        echo "Switching to Production environment..."
        cp "$SCRIPT_DIR/.env.production" "$SCRIPT_DIR/.env.local"
        switch_to_stack "CloudProjectMarkerCdk" "false" "Production"
        ;;

    exam)
        echo "Switching to Exam Mode environment..."
        cp "$SCRIPT_DIR/.env.exam" "$SCRIPT_DIR/.env.local"
        switch_to_stack "CloudProjectMarkerCdkExam" "true" "Exam Mode"
        ;;

    stateful)
        echo "Switching to Stateful Grader environment..."
        cat > "$SCRIPT_DIR/.env.local" << 'EOF'
# Stateful Grader Environment (C# + Python WebSocket Grader)
AWS_REGION=us-east-1
STACK_NAME=CloudProjectMarkerCdkStateful
ENABLE_VOICE_PRACTICE=false
REACT_APP_EXAM_MODE=false
EOF
        switch_to_stack "CloudProjectMarkerCdkStateful" "false" "Stateful Grader"
        ;;

    status|-s|--status)
        show_status
        ;;

    *)
        echo "Unknown option: $TARGET"
        echo "Usage: ./switch-env.sh [prod|exam|stateful|status]"
        exit 1
        ;;
esac
