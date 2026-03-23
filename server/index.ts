import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { cors } from 'hono/cors'
import fs from 'fs'
import path from 'path'
import http from 'http'
import https from 'https'
import crypto from 'crypto'
import { exec } from 'child_process'
import { promisify } from 'util'
import { readdir, readFile, rename, writeFile } from 'fs/promises'
import { createEventStreamResponse } from './sse.ts'
import { parseLogLine } from './log-parser.ts'

const execAsync = promisify(exec)

const app = new Hono()
const OPENCLAW_CONFIG = '/Users/alex/.openclaw/openclaw.json'
const WORKSPACE_SKILLS = '/Users/alex/.openclaw/workspace/skills'
const BUILTIN_SKILLS = '/Users/alex/.openclaw/skills'
const LOG_DIR = '/tmp/openclaw'
const AGENTS_DIR = '/Users/alex/.openclaw/agents'
const CRON_FILE = '/Users/alex/.openclaw/cron/jobs.json'
const CRON_RUNS_DIR = '/Users/alex/.openclaw/cron/runs'

app.use('*', cors())

// 获取当天日志文件路径
function getTodayLogPath() {
  const d = new Date()
  const ymd = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  return path.join(LOG_DIR, `openclaw-${ymd}.log`)
}

// SSE 日志流
app.get('/events/logs', async (c) => {
  const logPath = getTodayLogPath()

  return createEventStreamResponse(({ send, onClose }) => {
    // 先读取最后 200 行历史
    try {
      if (fs.existsSync(logPath)) {
        const content = fs.readFileSync(logPath, 'utf-8')
        const lines = content.split('\n').filter(Boolean)
        const recent = lines.slice(-200)
        for (const line of recent) {
          const parsed = parseLogLine(line)
          if (!send(`data: ${JSON.stringify(parsed)}\n\n`)) return
        }
      }
    } catch {}

    // 监听新增
    let size = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0

    const interval = setInterval(() => {
      // 检查日志文件是否切换（跨天）
      const newPath = getTodayLogPath()
      if (newPath !== logPath) {
        size = 0
      }

      try {
        if (!fs.existsSync(newPath)) return
        const currentSize = fs.statSync(newPath).size
        if (currentSize <= size) return

        const fd = fs.openSync(newPath, 'r')
        const chunk = Buffer.alloc(currentSize - size)
        fs.readSync(fd, chunk, 0, chunk.length, size)
        fs.closeSync(fd)
        size = currentSize

        const newContent = chunk.toString('utf-8')
        const lines = newContent.split('\n').filter(Boolean)
        for (const line of lines) {
          const parsed = parseLogLine(line)
          if (!send(`data: ${JSON.stringify(parsed)}\n\n`)) return
        }
      } catch {}
    }, 500)

    // 心跳
    const heartbeat = setInterval(() => {
      send(': heartbeat\n\n')
    }, 15000)

    onClose(() => {
      clearInterval(interval)
      clearInterval(heartbeat)
    })
  })
})

// 获取 skills 列表
async function listSkills(dir: string, type: 'workspace' | 'builtin') {
  const results: any[] = []
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const name = entry.name
      if (name.startsWith('.') || name === 'data') continue

      const skillPath = path.join(dir, name)
      const disabledPath = path.join(dir, `${name}.disabled`)

      // 检查是否是 disabled 版本
      if (name.endsWith('.disabled')) continue

      // 检查对应的 .disabled 文件夹是否存在（disabled 时重命名为 name.disabled）
      const isDisabled = fs.existsSync(disabledPath)

      // 读取 meta
      let meta: any = {}
      try {
        const metaRaw = await readFile(path.join(skillPath, '_meta.json'), 'utf-8')
        meta = JSON.parse(metaRaw)
      } catch {}

      results.push({
        id: name,
        name,
        type,
        enabled: !isDisabled,
        slug: meta.slug || name,
        version: meta.version,
        path: skillPath,
      })
    }
  } catch {}
  return results
}

app.get('/api/skills', async (c) => {
  const [workspace, builtin] = await Promise.all([
    listSkills(WORKSPACE_SKILLS, 'workspace'),
    listSkills(BUILTIN_SKILLS, 'builtin'),
  ])
  return c.json([...workspace, ...builtin])
})

// Toggle skill enable/disable
app.post('/api/skills/:id/toggle', async (c) => {
  const id = c.req.param('id')
  const { type, enabled } = await c.req.json()

  const baseDir = type === 'workspace' ? WORKSPACE_SKILLS : BUILTIN_SKILLS
  const skillPath = path.join(baseDir, id)
  const disabledPath = path.join(baseDir, `${id}.disabled`)

  try {
    if (enabled) {
      // 要启用：把 .disabled 文件夹改回来
      if (fs.existsSync(disabledPath)) {
        await rename(disabledPath, skillPath)
      }
    } else {
      // 要禁用：重命名为 .disabled
      if (fs.existsSync(skillPath)) {
        await rename(skillPath, disabledPath)
      }
    }
    return c.json({ ok: true })
  } catch (e: any) {
    return c.json({ ok: false, error: e.message }, 500)
  }
})

// 获取配置（模型、agents）
app.get('/api/config', async (c) => {
  try {
    const raw = await readFile(OPENCLAW_CONFIG, 'utf-8')
    const config = JSON.parse(raw)

    // 只返回需要的部分，不暴露密钥
    const models: any[] = []
    for (const [providerName, provider] of Object.entries(config.models?.providers || {}) as any) {
      for (const model of provider.models || []) {
        models.push({
          provider: providerName,
          baseUrl: provider.baseUrl,
          ...model,
        })
      }
    }

    const agents = (config.agents?.list || []).map((a: any) => ({
      id: a.id,
      name: a.identity?.name || a.name || a.id,
      emoji: a.identity?.emoji || '🤖',
      theme: a.identity?.theme,
      model: a.model || config.agents?.defaults?.model,
    }))

    const rawModel = config.agents?.defaults?.model
    const defaultModel = typeof rawModel === 'string' ? rawModel : (rawModel?.primary || '')

    return c.json({ models, agents, defaultModel })
  } catch (e: any) {
    return c.json({ error: e.message }, 500)
  }
})

// 用原生 http 模块直接请求（绕过代理）
function httpGet(url: string, headers: Record<string, string> = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const req = http.request({
      hostname: u.hostname,
      port: Number(u.port) || 80,
      path: u.pathname + u.search,
      method: 'GET',
      headers,
    }, (res) => {
      let body = ''
      res.on('data', d => body += d)
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(body) }) }
        catch { resolve({ status: res.statusCode, data: body }) }
      })
    })
    req.on('error', reject)
    req.setTimeout(3000, () => { req.destroy(new Error('timeout')) })
    req.end()
  })
}

// 获取 OpenClaw 状态（用原生 http 绕过代理）
app.get('/api/gateway/status', async (c) => {
  try {
    const raw = await readFile(OPENCLAW_CONFIG, 'utf-8')
    const config = JSON.parse(raw)
    const token = config.gateway?.auth?.token
    const port = config.gateway?.port || 18789

    const result = await httpGet(
      `http://127.0.0.1:${port}/`,
      { Authorization: `Bearer ${token}` }
    )
    if (result.status !== 200) return c.json({ online: false })

    // 读取配置里的模型信息作为状态
    const modelConfig = config.agents?.defaults?.model
    const defaultModel = typeof modelConfig === 'string' ? modelConfig : (modelConfig?.primary || '')
    const providers = Object.keys(config.models?.providers || {})
    return c.json({ online: true, defaultModel, providers })
  } catch {
    return c.json({ online: false })
  }
})

// ── 桥接状态 ──────────────────────────────────────────────────────────────────

const BRIDGE_SCRIPT_DIR = '/Users/alex/claude-bridge/openclaw-local-model-bridge/scripts'
const OPENCLAW_CODEX_AUTH = '/Users/alex/.openclaw/agents/main/agent/auth-profiles.json'
const CODEX_CLI_AUTH = '/Users/alex/.codex/auth.json'

// 检查 openai-codex OAuth token 状态（不走网络，只看本地文件）
async function checkCodexOAuth(): Promise<{ online: boolean; expiresAt?: string; daysLeft?: number; detail?: string }> {
  try {
    const [ocRaw, cdRaw] = await Promise.all([
      readFile(OPENCLAW_CODEX_AUTH, 'utf-8').catch(() => '{}'),
      readFile(CODEX_CLI_AUTH, 'utf-8').catch(() => '{}'),
    ])
    const oc = JSON.parse(ocRaw)
    const cd = JSON.parse(cdRaw)

    // OpenClaw 的 token
    const ocProfile = oc?.profiles?.['openai-codex:default']
    const ocExpMs = ocProfile?.expires ?? 0
    const ocExpDt = new Date(ocExpMs)
    const ocDaysLeft = Math.floor((ocExpMs - Date.now()) / 86400000)

    // Codex CLI 的 access_token（10天有效期，OpenClaw 实际调 API 用的是这个）
    let cliAccessDaysLeft = 0
    const accessToken = cd?.tokens?.access_token ?? ''
    if (accessToken) {
      try {
        const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64').toString())
        cliAccessDaysLeft = Math.floor((payload.exp * 1000 - Date.now()) / 86400000)
      } catch {}
    }

    // 以 OpenClaw auth-profiles 的 access token 为主判断（更稳定，10天有效期）
    const online = ocDaysLeft > 0

    return {
      online,
      expiresAt: new Date(ocExpMs).toISOString().slice(0, 10),
      daysLeft: ocDaysLeft,
      detail: ocDaysLeft <= 0
        ? `OpenClaw token 已过期（${Math.abs(ocDaysLeft)}天前）`
        : `Token 剩 ${ocDaysLeft}天（CLI access 剩 ${cliAccessDaysLeft}天）`,
    }
  } catch (e: any) {
    return { online: false, detail: e.message }
  }
}

// 桥接定义（本地可重启的桥接 + 外部只检测的 provider）
const BRIDGES = [
  {
    id: 'openai-codex',
    name: 'OpenAI Codex (GPT OAuth)',
    url: '',  // 不走 HTTP，单独处理
    restartable: false,
    oauthCheck: true,
  },
  {
    id: 'claude-bridge',
    name: 'Claude Code Bridge',
    url: 'http://127.0.0.1:3099/health',
    restartable: true,
    startScript: `${BRIDGE_SCRIPT_DIR}/start_bridge.sh`,
    stopScript: `${BRIDGE_SCRIPT_DIR}/stop_bridge.sh`,
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    url: 'http://127.0.0.1:11434/api/tags',
    restartable: false,
  },
  {
    id: 'aipro',
    name: 'AIPro (Claude via API)',
    url: 'https://vip.aipro.love/v1/models',
    restartable: false,
    external: true,
  },
] as const

async function checkBridge(bridge: (typeof BRIDGES)[number]): Promise<{ online: boolean; latencyMs?: number; detail?: string; expiresAt?: string; daysLeft?: number }> {
  // OAuth 检查走专门的函数
  if ('oauthCheck' in bridge && bridge.oauthCheck) return checkCodexOAuth()

  const start = Date.now()
  try {
    const u = new URL(bridge.url)
    const isHttps = u.protocol === 'https:'
    const mod = isHttps ? await import('https') : { request: http.request }

    await new Promise<void>((resolve, reject) => {
      const req = (mod as any).request({
        hostname: u.hostname,
        port: Number(u.port) || (isHttps ? 443 : 80),
        path: u.pathname,
        method: 'GET',
        timeout: 3000,
      }, (res: any) => {
        res.resume()
        res.statusCode < 500 ? resolve() : reject(new Error(`HTTP ${res.statusCode}`))
      })
      req.on('error', reject)
      req.on('timeout', () => req.destroy(new Error('timeout')))
      req.end()
    })
    return { online: true, latencyMs: Date.now() - start }
  } catch {
    return { online: false, latencyMs: Date.now() - start }
  }
}

app.get('/api/bridges', async (c) => {
  const results = await Promise.all(
    BRIDGES.map(async (b) => {
      const status = await checkBridge(b)
      return { id: b.id, name: b.name, restartable: b.restartable, ...status }
    })
  )
  return c.json(results)
})

app.post('/api/bridges/:id/restart', async (c) => {
  const id = c.req.param('id')
  const bridge = BRIDGES.find(b => b.id === id && b.restartable && b.startScript)
  if (!bridge) return c.json({ ok: false, error: 'not restartable' }, 400)
  try {
    // 先 stop，再 start
    try { await execAsync(bridge.stopScript!) } catch {}
    await new Promise(r => setTimeout(r, 1000))
    const { stdout } = await execAsync(bridge.startScript!, { timeout: 30000 })
    return c.json({ ok: true, output: stdout.trim() })
  } catch (e: any) {
    return c.json({ ok: false, error: e.message }, 500)
  }
})

// ── Codex OAuth 登录（Device Code Flow）───────────────────────────────────

const CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann'
const CODEX_SCOPE = 'openid profile email offline_access'
const CODEX_DEVICE_ENDPOINT = 'https://auth0.openai.com/oauth/device/code'
const CODEX_TOKEN_ENDPOINT = 'https://auth0.openai.com/oauth/token'

// 当前登录会话状态
let deviceSession: {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresAt: number
  interval: number
  polling?: ReturnType<typeof setInterval>
  status: 'pending' | 'success' | 'expired' | 'error'
  error?: string
} | null = null

function httpsPost(hostname: string, path: string, body: string, contentType = 'application/x-www-form-urlencoded'): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname, port: 443, path, method: 'POST',
      headers: {
        'Content-Type': contentType,
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'node-openai-codex/1.0',
        'Accept': 'application/json',
      },
    }, (res) => {
      let data = ''
      res.on('data', d => data += d)
      res.on('end', () => { try { resolve(JSON.parse(data)) } catch { reject(new Error(data)) } })
    })
    req.on('error', reject)
    req.setTimeout(10000, () => req.destroy(new Error('timeout')))
    req.end(body)
  })
}

async function saveCodexTokens(tokenRes: any) {
  // 写入 ~/.codex/auth.json
  const codexAuth = JSON.parse(await readFile(CODEX_CLI_AUTH, 'utf-8').catch(() => '{}'))
  codexAuth.tokens = { ...codexAuth.tokens, access_token: tokenRes.access_token, id_token: tokenRes.id_token, refresh_token: tokenRes.refresh_token }
  codexAuth.last_refresh = new Date().toISOString()
  await writeFile(CODEX_CLI_AUTH, JSON.stringify(codexAuth, null, 2))

  // 写入 OpenClaw auth-profiles.json
  const ocAuth = JSON.parse(await readFile(OPENCLAW_CODEX_AUTH, 'utf-8').catch(() => '{"profiles":{}}'))
  const payload = JSON.parse(Buffer.from(tokenRes.access_token.split('.')[1], 'base64').toString())
  ocAuth.profiles['openai-codex:default'] = {
    ...ocAuth.profiles['openai-codex:default'],
    type: 'oauth', provider: 'openai-codex',
    access: tokenRes.access_token,
    refresh: tokenRes.refresh_token,
    expires: payload.exp * 1000,
    accountId: payload['https://api.openai.com/auth']?.chatgpt_account_id ?? '',
  }
  await writeFile(OPENCLAW_CODEX_AUTH, JSON.stringify(ocAuth, null, 2))
  return payload
}

// 发起设备码登录（用 codex login --device-auth，绕过 Cloudflare）
app.post('/api/codex-login/start', async (c) => {
  if (deviceSession?.polling) clearInterval(deviceSession.polling)
  deviceSession = null

  return new Promise<Response>((resolve) => {
    // 启动 codex login --device-auth，解析其输出中的链接和验证码
    const child = exec(
      `export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"; codex login --device-auth`,
      { timeout: 16 * 60 * 1000 } // 16分钟超时（设备码15分钟有效）
    )

    let output = ''
    let resolved = false

    const tryParse = (text: string) => {
      // 解析 URL：https://auth.openai.com/codex/device
      const urlMatch = text.match(/https:\/\/\S+/)
      // 解析验证码：4-4字符格式（如 B2JR-8PUE0）
      const codeMatch = text.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/)
      if (urlMatch && codeMatch && !resolved) {
        resolved = true
        deviceSession = {
          deviceCode: '',
          userCode: codeMatch[1],
          verificationUri: urlMatch[0],
          expiresAt: Date.now() + 15 * 60 * 1000,
          interval: 5000,
          status: 'pending',
        }
        // 监听进程结束（登录成功后 codex 会退出，并自动写入 ~/.codex/auth.json）
        child.on('close', async (code) => {
          if (!deviceSession) return
          if (code === 0) {
            deviceSession.status = 'success'
            // 同步更新 OpenClaw auth-profiles.json
            try {
              const cdAuth = JSON.parse(await readFile(CODEX_CLI_AUTH, 'utf-8'))
              await saveCodexTokens({ ...cdAuth.tokens })
            } catch {}
          } else if (deviceSession.status === 'pending') {
            deviceSession.status = Date.now() > deviceSession.expiresAt ? 'expired' : 'error'
            deviceSession.error = `进程退出码 ${code}`
          }
        })
        resolve(c.json({ ok: true, userCode: deviceSession.userCode, verificationUri: deviceSession.verificationUri, expiresIn: 15 * 60 }))
      }
    }

    child.stdout?.on('data', (d: string) => {
      // 去掉 ANSI 颜色码
      output += d.replace(/\x1b\[[0-9;]*m/g, '')
      tryParse(output)
    })
    child.stderr?.on('data', (d: string) => {
      output += d.replace(/\x1b\[[0-9;]*m/g, '')
      tryParse(output)
    })
    child.on('error', (e) => {
      if (!resolved) resolve(c.json({ ok: false, error: e.message }, 500))
    })

    // 10秒超时解析
    setTimeout(() => {
      if (!resolved) resolve(c.json({ ok: false, error: '解析超时，未检测到验证码' }, 500))
    }, 10000)
  })
})

// 查询登录状态
app.get('/api/codex-login/status', (c) => {
  if (!deviceSession) return c.json({ status: 'idle' })
  return c.json({
    status: deviceSession.status,
    userCode: deviceSession.userCode,
    verificationUri: deviceSession.verificationUri,
    expiresAt: deviceSession.expiresAt,
    error: deviceSession.error,
  })
})

// ── 新 API：Agents ──────────────────────────────────────────────────────────

async function loadConfig() {
  return JSON.parse(await readFile(OPENCLAW_CONFIG, 'utf-8'))
}

app.get('/api/agents', async (c) => {
  try {
    const config = await loadConfig()
    const agentsList = config.agents?.list || []
    const defaultModel = config.agents?.defaults?.model

    const agents = await Promise.all(agentsList.map(async (a: any) => {
      const agentId = a.id
      const sessionsFile = path.join(AGENTS_DIR, agentId, 'sessions', 'sessions.json')
      let sessionCount = 0
      let lastActiveAt: string | null = null

      try {
        const raw = await readFile(sessionsFile, 'utf-8')
        const sessions = JSON.parse(raw)
        const entries = Object.values(sessions) as any[]
        sessionCount = entries.length
        if (entries.length > 0) {
          const maxTs = Math.max(...entries.map((s: any) => s.updatedAt || 0))
          if (maxTs > 0) lastActiveAt = new Date(maxTs).toISOString()
        }
      } catch {}

      return {
        id: agentId,
        name: a.identity?.name || a.name || agentId,
        emoji: a.identity?.emoji || '',
        theme: a.identity?.theme,
        model: a.model || (typeof defaultModel === 'string' ? defaultModel : defaultModel?.primary || ''),
        sessionCount,
        lastActiveAt,
      }
    }))

    return c.json(agents)
  } catch (e: any) {
    return c.json({ error: e.message }, 500)
  }
})

// ── 新 API：Agent Sessions ──────────────────────────────────────────────────

app.get('/api/agents/:id/sessions', async (c) => {
  const agentId = c.req.param('id')
  const sessionsFile = path.join(AGENTS_DIR, agentId, 'sessions', 'sessions.json')

  try {
    const raw = await readFile(sessionsFile, 'utf-8')
    const sessions = JSON.parse(raw)
    const list = Object.entries(sessions).map(([key, s]: [string, any]) => ({
      key,
      sessionId: s.sessionId,
      channel: s.channel,
      displayName: s.displayName,
      chatType: s.chatType,
      updatedAt: s.updatedAt ? new Date(s.updatedAt).toISOString() : null,
    }))
    list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    return c.json(list)
  } catch (e: any) {
    return c.json([], 200)
  }
})

// ── 新 API：Session Events（结构化时间线）───────────────────────────────────

app.get('/api/agents/:id/sessions/:sid/events', async (c) => {
  const agentId = c.req.param('id')
  const sid = c.req.param('sid')
  const limit = Math.min(parseInt(c.req.query('limit') || '50'), 200)

  const sessionFile = path.join(AGENTS_DIR, agentId, 'sessions', `${sid}.jsonl`)
  try {
    const raw = await readFile(sessionFile, 'utf-8')
    const lines = raw.split('\n').filter(Boolean)
    const events: any[] = []

    for (const line of lines) {
      try {
        const entry = JSON.parse(line)
        const ts = entry.timestamp

        if (entry.type === 'session') {
          events.push({ type: 'session_start', timestamp: ts, summary: `Session started`, detail: { cwd: entry.cwd } })
        } else if (entry.type === 'model_change') {
          events.push({ type: 'model_change', timestamp: ts, summary: `Model → ${entry.modelId || '?'}`, detail: { provider: entry.provider, modelId: entry.modelId } })
        } else if (entry.type === 'thinking_level_change') {
          events.push({ type: 'config_change', timestamp: ts, summary: `Thinking → ${entry.thinkingLevel}`, detail: entry })
        } else if (entry.type === 'message') {
          const msg = entry.message || {}
          const role = msg.role || '?'
          const content = msg.content

          if (role === 'user') {
            let text = ''
            if (typeof content === 'string') text = content
            else if (Array.isArray(content)) {
              const textBlock = content.find((b: any) => b.type === 'text')
              text = textBlock?.text || ''
              const toolResults = content.filter((b: any) => b.type === 'tool_result')
              for (const tr of toolResults) {
                events.push({
                  type: 'tool_result', timestamp: ts,
                  summary: `Tool result${tr.is_error ? ' (error)' : ''}`,
                  detail: { toolUseId: tr.tool_use_id, isError: tr.is_error },
                })
              }
            }
            // 过滤掉系统注入的元数据，只取用户实际输入
            if (text && !text.startsWith('Conversation info (untrusted metadata)')) {
              events.push({ type: 'user_message', timestamp: ts, summary: text.slice(0, 200) })
            }
          } else if (role === 'assistant') {
            if (Array.isArray(content)) {
              for (const block of content) {
                if (block.type === 'text' && block.text) {
                  events.push({ type: 'assistant_message', timestamp: ts, summary: block.text.slice(0, 200) })
                } else if (block.type === 'tool_use') {
                  events.push({
                    type: 'tool_call', timestamp: ts,
                    summary: `${block.name}(${JSON.stringify(block.input || {}).slice(0, 100)})`,
                    detail: { tool: block.name, input: block.input },
                  })
                }
              }
            } else if (typeof content === 'string' && content) {
              events.push({ type: 'assistant_message', timestamp: ts, summary: content.slice(0, 200) })
            }
          }
        }
      } catch {}
    }

    // 返回最后 N 条
    return c.json(events.slice(-limit))
  } catch (e: any) {
    return c.json([], 200)
  }
})

// ── 新 API：Cron Jobs ───────────────────────────────────────────────────────

app.get('/api/cron', async (c) => {
  try {
    const raw = await readFile(CRON_FILE, 'utf-8')
    const data = JSON.parse(raw)
    const jobs = (data.jobs || []).map((j: any) => ({
      id: j.id,
      name: j.name,
      enabled: j.enabled !== false,
      schedule: j.schedule,
      agentId: j.payload?.agentTurn || null,
      state: {
        nextRunAtMs: j.state?.nextRunAtMs,
        lastRunAtMs: j.state?.lastRunAtMs,
        lastRunStatus: j.state?.lastRunStatus || j.state?.lastStatus,
        lastDurationMs: j.state?.lastDurationMs,
        consecutiveErrors: j.state?.consecutiveErrors || 0,
        lastError: j.state?.lastError,
      },
    }))
    return c.json(jobs)
  } catch (e: any) {
    return c.json([], 200)
  }
})

app.get('/api/cron/:id/runs', async (c) => {
  const id = c.req.param('id')
  const limit = Math.min(parseInt(c.req.query('limit') || '20'), 100)
  const runFile = path.join(CRON_RUNS_DIR, `${id}.jsonl`)

  try {
    const raw = await readFile(runFile, 'utf-8')
    const lines = raw.split('\n').filter(Boolean)
    const runs = lines.slice(-limit).map(line => {
      try { return JSON.parse(line) } catch { return null }
    }).filter(Boolean)
    return c.json(runs)
  } catch {
    return c.json([], 200)
  }
})

// ── 新 API：Channels ────────────────────────────────────────────────────────

app.get('/api/channels', async (c) => {
  try {
    const config = await loadConfig()
    const channels = config.channels || {}
    const result = Object.entries(channels).map(([id, ch]: [string, any]) => {
      let detail = ''
      if (id === 'telegram') {
        const groupCount = ch.groups ? Object.keys(ch.groups).length : 0
        detail = `${groupCount} group(s)`
      } else if (id === 'discord') {
        const guildCount = ch.guilds ? Object.keys(ch.guilds).length : 0
        detail = `${guildCount} guild(s)`
      }
      return {
        id,
        type: 'channel' as const,
        name: id.charAt(0).toUpperCase() + id.slice(1),
        enabled: ch.enabled !== false,
        detail,
      }
    })
    return c.json(result)
  } catch {
    return c.json([], 200)
  }
})

// ── 新 API：Alerts（聚合告警）───────────────────────────────────────────────

app.get('/api/alerts', async (c) => {
  const alerts: any[] = []
  const now = Date.now()

  // 1. Cron 告警
  try {
    const raw = await readFile(CRON_FILE, 'utf-8')
    const data = JSON.parse(raw)
    for (const j of data.jobs || []) {
      if ((j.state?.consecutiveErrors || 0) > 0) {
        alerts.push({
          id: `cron-${j.id}`,
          severity: j.state.consecutiveErrors >= 3 ? 'error' : 'warning',
          source: 'cron',
          title: `${j.name}: ${j.state.consecutiveErrors} 次连续失败`,
          detail: j.state.lastError,
          timestamp: j.state.lastRunAtMs ? new Date(j.state.lastRunAtMs).toISOString() : new Date().toISOString(),
        })
      }
    }
  } catch {}

  // 2. Bridge 告警
  try {
    const bridgeResults = await Promise.all(
      BRIDGES.map(async (b) => ({ id: b.id, name: b.name, ...(await checkBridge(b)) }))
    )
    for (const b of bridgeResults) {
      if (!b.online) {
        alerts.push({
          id: `bridge-${b.id}`,
          severity: 'error',
          source: 'bridge',
          title: `${b.name} 离线`,
          detail: b.detail,
          timestamp: new Date().toISOString(),
        })
      } else if (b.daysLeft !== undefined && b.daysLeft <= 3) {
        alerts.push({
          id: `bridge-token-${b.id}`,
          severity: b.daysLeft <= 1 ? 'error' : 'warning',
          source: 'bridge',
          title: `${b.name} token ${b.daysLeft <= 0 ? '已过期' : `${b.daysLeft} 天后过期`}`,
          detail: b.detail,
          timestamp: new Date().toISOString(),
        })
      }
    }
  } catch {}

  // 3. 最近 30 分钟日志中的 ERROR
  try {
    const logPath = getTodayLogPath()
    if (fs.existsSync(logPath)) {
      const content = fs.readFileSync(logPath, 'utf-8')
      const lines = content.split('\n').filter(Boolean).slice(-500)
      const thirtyMinAgo = now - 30 * 60 * 1000
      let errorCount = 0
      for (const line of lines) {
        const parsed = parseLogLine(line)
        if (parsed.level === 'ERROR') {
          const entryTime = new Date(parsed.time).getTime()
          if (entryTime > thirtyMinAgo) errorCount++
        }
      }
      if (errorCount > 0) {
        alerts.push({
          id: `log-errors-recent`,
          severity: errorCount >= 10 ? 'error' : 'warning',
          source: 'system',
          title: `最近 30 分钟有 ${errorCount} 条错误日志`,
          timestamp: new Date().toISOString(),
        })
      }
    }
  } catch {}

  alerts.sort((a, b) => {
    const sev = { error: 0, warning: 1, info: 2 }
    return (sev[a.severity as keyof typeof sev] ?? 2) - (sev[b.severity as keyof typeof sev] ?? 2)
  })

  return c.json(alerts)
})

// ── Mod 安装/卸载 ─────────────────────────────────────────────────────────

function parseGitHubUrl(input: string): { owner: string; repo: string } | null {
  // 支持: owner/repo, https://github.com/owner/repo, https://github.com/owner/repo.git
  const m = input.match(/(?:github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/)
  return m ? { owner: m[1], repo: m[2] } : null
}

app.post('/api/mods/install', async (c) => {
  const { url } = await c.req.json()
  if (!url) return c.json({ ok: false, error: '缺少 url' }, 400)

  const parsed = parseGitHubUrl(url)
  if (!parsed) return c.json({ ok: false, error: '无法解析 GitHub URL' }, 400)

  const targetDir = path.join(WORKSPACE_SKILLS, parsed.repo)
  if (fs.existsSync(targetDir)) {
    return c.json({ ok: false, error: `${parsed.repo} 已存在` }, 409)
  }

  try {
    // 克隆
    const gitUrl = `https://github.com/${parsed.owner}/${parsed.repo}.git`
    await execAsync(`git clone --depth 1 ${gitUrl} ${targetDir}`, { timeout: 60000 })

    // 检测类型
    let modType = 'skill'
    let modName = parsed.repo
    const manifestPath = path.join(targetDir, 'mod.manifest.json')
    if (fs.existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(await readFile(manifestPath, 'utf-8'))
        modType = manifest.kind || 'mod'
        modName = manifest.name || parsed.repo
      } catch {}
    }

    // 安装依赖
    const pkgPath = path.join(targetDir, 'package.json')
    if (fs.existsSync(pkgPath)) {
      try {
        await execAsync('npm install --production', { cwd: targetDir, timeout: 120000 })
      } catch {}
    }

    return c.json({ ok: true, modId: parsed.repo, type: modType, name: modName })
  } catch (e: any) {
    // 安装失败，清理
    try { await execAsync(`rm -rf ${targetDir}`) } catch {}
    return c.json({ ok: false, error: e.message }, 500)
  }
})

app.delete('/api/mods/:id', async (c) => {
  const id = c.req.param('id')
  const targetDir = path.join(WORKSPACE_SKILLS, id)
  const disabledDir = path.join(WORKSPACE_SKILLS, `${id}.disabled`)

  // 只允许删除 workspace 目录下的
  const dir = fs.existsSync(targetDir) ? targetDir : fs.existsSync(disabledDir) ? disabledDir : null
  if (!dir) return c.json({ ok: false, error: '未找到该 mod' }, 404)

  // 安全检查：确保在 workspace/skills 下
  if (!dir.startsWith(WORKSPACE_SKILLS)) return c.json({ ok: false, error: '无权限' }, 403)

  try {
    await execAsync(`rm -rf "${dir}"`)
    return c.json({ ok: true })
  } catch (e: any) {
    return c.json({ ok: false, error: e.message }, 500)
  }
})

// ── Agent-Model 调配 ──────────────────────────────────────────────────────

app.get('/api/agent-models', async (c) => {
  try {
    const config = await loadConfig()
    const rawDefault = config.agents?.defaults?.model
    const defaultModel = typeof rawDefault === 'string'
      ? { primary: rawDefault, fallbacks: [] }
      : { primary: rawDefault?.primary || '', fallbacks: rawDefault?.fallbacks || [] }

    // 收集所有可用模型
    const availableModels: { id: string; label: string; provider: string }[] = []
    for (const [providerName, provider] of Object.entries(config.models?.providers || {}) as any) {
      for (const model of provider.models || []) {
        availableModels.push({
          id: `${providerName}/${model.id}`,
          label: model.name || model.id,
          provider: providerName,
        })
      }
    }

    // Agent 列表 + 模型映射
    const agents = (config.agents?.list || []).map((a: any) => {
      const agentModel = a.model || null
      const resolvedModel = agentModel || defaultModel.primary
      return {
        id: a.id,
        name: a.identity?.name || a.name || a.id,
        emoji: a.identity?.emoji || '',
        model: resolvedModel,
        isDefault: !agentModel,
      }
    })

    return c.json({ defaultModel, agents, availableModels })
  } catch (e: any) {
    return c.json({ error: e.message }, 500)
  }
})

app.post('/api/agent-models/:agentId', async (c) => {
  const agentId = c.req.param('agentId')
  const { model } = await c.req.json()

  try {
    const raw = await readFile(OPENCLAW_CONFIG, 'utf-8')
    const config = JSON.parse(raw)
    const agentsList = config.agents?.list || []
    const agent = agentsList.find((a: any) => a.id === agentId)
    if (!agent) return c.json({ ok: false, error: 'Agent 不存在' }, 404)

    if (model === null || model === undefined) {
      delete agent.model
    } else {
      agent.model = model
    }

    await writeFile(OPENCLAW_CONFIG, JSON.stringify(config, null, 2))
    return c.json({ ok: true })
  } catch (e: any) {
    return c.json({ ok: false, error: e.message }, 500)
  }
})

// ── Bridge Status（动态模型目录）────────────────────────────────────────────

async function findBridgeMods(): Promise<{ dir: string; manifest: any; disabled: boolean }[]> {
  const results: { dir: string; manifest: any; disabled: boolean }[] = []
  for (const baseDir of [WORKSPACE_SKILLS, BUILTIN_SKILLS]) {
    try {
      const entries = await readdir(baseDir, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        const isDisabled = entry.name.endsWith('.disabled')
        const skillDir = path.join(baseDir, entry.name)

        // 直接查找 mod.manifest.json
        let manifestPath = path.join(skillDir, 'mod.manifest.json')
        let bridgeDir = skillDir

        // 如果没有 manifest，检查 bridge-root.local.txt 指向外部仓库
        if (!fs.existsSync(manifestPath)) {
          const pointerFile = path.join(skillDir, 'bridge-root.local.txt')
          if (fs.existsSync(pointerFile)) {
            try {
              let externalRoot = (await readFile(pointerFile, 'utf-8')).trim()
              // 如果指向的是父目录（如 /Users/alex/claude-bridge），查找子目录
              const subManifest = path.join(externalRoot, 'mod.manifest.json')
              const entryName = entry.name.replace('.disabled', '')
              const subDir = path.join(externalRoot, entryName)
              const subDirManifest = path.join(subDir, 'mod.manifest.json')

              if (fs.existsSync(subManifest)) {
                manifestPath = subManifest; bridgeDir = externalRoot
              } else if (fs.existsSync(subDirManifest)) {
                manifestPath = subDirManifest; bridgeDir = subDir
              } else {
                // 也检查独立仓库路径 ~/openclaw-local-model-bridge/
                const standalone = path.join('/Users/alex', entryName, 'mod.manifest.json')
                if (fs.existsSync(standalone)) {
                  manifestPath = standalone; bridgeDir = path.join('/Users/alex', entryName)
                }
              }
            } catch {}
          }
        }

        try {
          const raw = await readFile(manifestPath, 'utf-8')
          const manifest = JSON.parse(raw)
          if (manifest.kind === 'bridge-mod') {
            results.push({ dir: bridgeDir, manifest, disabled: isDisabled })
          }
        } catch {}
      }
    } catch {}
  }
  return results
}

app.get('/api/bridge-status', async (c) => {
  const bridges = await findBridgeMods()
  const results = await Promise.all(bridges.map(async ({ dir, manifest, disabled }) => {
    if (disabled) {
      return { mod: { id: manifest.id, name: manifest.name, version: manifest.version, kind: manifest.kind }, disabled: true }
    }

    const statusScript = manifest.entry?.status || 'bridge-status.js'
    const scriptPath = path.join(dir, statusScript)
    if (!fs.existsSync(scriptPath)) return { mod: manifest, error: 'bridge-status.js not found' }

    try {
      const { stdout } = await execAsync(`node "${scriptPath}"`, { cwd: dir, timeout: 10000 })
      return JSON.parse(stdout)
    } catch (e: any) {
      return { mod: { id: manifest.id, name: manifest.name }, error: e.message }
    }
  }))
  return c.json(results)
})

// 生产环境：服务 Vite build
app.use('/*', serveStatic({ root: './dist' }))
app.get('*', serveStatic({ path: './dist/index.html' }))

serve({ fetch: app.fetch, port: 3456, hostname: '0.0.0.0' }, (info) => {
  console.log(`🤖 Jarvis Dashboard running at http://${info.address}:${info.port}`)
})
