#!/usr/bin/env bash
# OpenClaw agent-browser 开机启动脚本
# headed 模式 + 持久 profile，供 OpenClaw 日常任务使用
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

PROFILE="$HOME/.openclaw/browser/openclaw/user-data"

# 如果 daemon 已在运行就跳过
if agent-browser session list 2>/dev/null | grep -q "default"; then
  echo "agent-browser daemon 已在运行"
  exit 0
fi

# 启动 headed 模式，打开空白页保持 daemon 活跃
agent-browser --headed --profile "$PROFILE" open "about:blank" 2>&1
echo "agent-browser 已启动（headed + profile）"
