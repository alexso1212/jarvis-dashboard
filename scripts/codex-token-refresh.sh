#!/usr/bin/env bash
# Codex OAuth Token 自动刷新脚本
# 用 refresh_token 换取新的 access_token + id_token，无需浏览器

set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

CODEX_AUTH="/Users/alex/.codex/auth.json"
OPENCLAW_AUTH="/Users/alex/.openclaw/agents/main/agent/auth-profiles.json"
CLIENT_ID="app_EMoamEEZ73f0CkXaXp7hrann"
TOKEN_ENDPOINT="https://auth.openai.com/oauth/token"
NOTIFY="/Users/alex/.claude/scripts/telegram-notify.sh"
LOG="/tmp/codex-token-refresh.log"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "$LOG"; }

# 检查 access_token 是否在 2 天内过期（access_token 10天有效期，id_token 仅1小时）
check_expiry() {
  python3 -c "
import json, base64, sys, datetime
with open('$CODEX_AUTH') as f:
    d = json.load(f)
access_token = d.get('tokens', {}).get('access_token', '')
if not access_token:
    sys.exit(1)  # 需要刷新
parts = access_token.split('.')
payload = json.loads(base64.urlsafe_b64decode(parts[1] + '=='))
exp = payload.get('exp', 0)
days_left = (exp - datetime.datetime.now().timestamp()) / 86400
print(f'days_left={days_left:.1f}')
# 如果 2 天内过期或已过期，需要刷新
sys.exit(0 if days_left > 2 else 1)
"
}

# 执行刷新
do_refresh() {
  local refresh_token
  refresh_token=$(python3 -c "
import json
with open('$CODEX_AUTH') as f:
    d = json.load(f)
print(d['tokens']['refresh_token'])
")

  if [ -z "$refresh_token" ]; then
    log "❌ 找不到 refresh_token，需要手动执行 codex auth login"
    bash "$NOTIFY" "❌ Codex OAuth: refresh_token 丢失，需要手动运行 codex auth login" || true
    exit 1
  fi

  log "🔄 正在刷新 Codex OAuth token..."

  local response
  response=$(curl -s -X POST "$TOKEN_ENDPOINT" \
    -H "Content-Type: application/json" \
    -d "{
      \"grant_type\": \"refresh_token\",
      \"client_id\": \"$CLIENT_ID\",
      \"refresh_token\": \"$refresh_token\"
    }")

  # 检查是否有错误
  local error
  error=$(echo "$response" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('error',''))" 2>/dev/null || echo "parse_error")

  if [ -n "$error" ] && [ "$error" != "None" ] && [ "$error" != "" ]; then
    log "❌ Token 刷新失败: $error"
    bash "$NOTIFY" "❌ Codex OAuth 刷新失败: $error — 需要手动运行 codex auth login" || true
    exit 1
  fi

  # 写回 ~/.codex/auth.json
  python3 -c "
import json, datetime

with open('$CODEX_AUTH') as f:
    auth = json.load(f)

response = json.loads('''$response'''.replace(\"'\", \"'\"))

# 更新 tokens
auth['tokens']['access_token'] = response['access_token']
auth['tokens']['id_token'] = response['id_token']
if 'refresh_token' in response:
    auth['tokens']['refresh_token'] = response['refresh_token']
auth['last_refresh'] = datetime.datetime.now().isoformat()

with open('$CODEX_AUTH', 'w') as f:
    json.dump(auth, f, indent=2)
print('✅ ~/.codex/auth.json 已更新')
"

  # 同步更新 OpenClaw auth-profiles.json
  python3 -c "
import json, datetime, base64

with open('$OPENCLAW_AUTH') as f:
    oc = json.load(f)

response = json.loads('''$response'''.replace(\"'\", \"'\"))

# 解码新 access_token 的 exp
access = response['access_token']
parts = access.split('.')
payload = json.loads(base64.urlsafe_b64decode(parts[1] + '=='))
exp_ms = payload['exp'] * 1000

# 更新 openai-codex:default profile
prof = oc['profiles'].get('openai-codex:default', {})
prof['access'] = access
prof['expires'] = exp_ms
if 'refresh_token' in response:
    prof['refresh'] = response['refresh_token']
oc['profiles']['openai-codex:default'] = prof

with open('$OPENCLAW_AUTH', 'w') as f:
    json.dump(oc, f, indent=2)
print('✅ OpenClaw auth-profiles.json 已更新')
" || log "⚠️  OpenClaw auth 更新失败（不影响 Codex CLI）"

  # 计算新 token 的过期时间
  local new_exp
  new_exp=$(python3 -c "
import json, base64, datetime
response = json.loads('''$response''')
access = response['access_token']
parts = access.split('.')
payload = json.loads(base64.urlsafe_b64decode(parts[1] + '=='))
exp = payload['exp']
dt = datetime.datetime.fromtimestamp(exp)
days = (exp - datetime.datetime.now().timestamp()) / 86400
print(f'{dt.strftime(\"%m-%d %H:%M\")} (剩 {days:.0f} 天)')
")

  log "✅ Token 刷新成功，有效至 $new_exp"
  bash "$NOTIFY" "✅ Codex OAuth token 已自动刷新，有效至 $new_exp" || true
}

main() {
  log "🔍 检查 Codex OAuth token 状态..."

  if check_expiry 2>/dev/null; then
    log "✅ Token 有效期 > 2 天，无需刷新"
    exit 0
  fi

  do_refresh
}

main "$@"
