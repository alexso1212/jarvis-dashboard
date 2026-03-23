#!/usr/bin/env bash
# Jarvis Bridge Watchdog — 每 30s 检测桥接状态，断了自动重启
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

BRIDGE_DIR="/Users/alex/claude-bridge/openclaw-local-model-bridge/scripts"
LOG="/tmp/jarvis-bridge-watchdog.log"
INTERVAL=30

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "$LOG"; }

restart_bridge() {
  log "⚡ claude-bridge 断线，尝试重启..."
  bash "$BRIDGE_DIR/stop_bridge.sh" >> "$LOG" 2>&1 || true
  sleep 1
  if bash "$BRIDGE_DIR/start_bridge.sh" >> "$LOG" 2>&1; then
    log "✅ claude-bridge 重启成功"
  else
    log "❌ claude-bridge 重启失败，下次再试"
  fi
}

log "🚀 Bridge Watchdog 启动，每 ${INTERVAL}s 检测一次"

while true; do
  # 检测 claude-bridge (port 3099)
  if ! curl --noproxy '*' -fsS --max-time 3 "http://127.0.0.1:3099/health" > /dev/null 2>&1; then
    restart_bridge
  fi

  # 检测 ollama (只报告，不重启)
  if ! curl --noproxy '*' -fsS --max-time 3 "http://127.0.0.1:11434/api/tags" > /dev/null 2>&1; then
    log "⚠️  Ollama 离线（需手动启动：ollama serve）"
  fi

  sleep "$INTERVAL"
done
