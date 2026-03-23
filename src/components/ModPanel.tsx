import { useEffect, useState, useCallback, useRef } from 'react'

// ── 类型 ──

interface Skill {
  id: string; name: string; type: 'workspace' | 'builtin'; enabled: boolean; version?: string
}
interface Channel {
  id: string; type: 'channel'; name: string; enabled: boolean; detail: string
}
interface BridgeStatus {
  mod: { id: string; name: string; version?: string; kind: string }
  service: { host: string; port: number; healthUrl: string }
  catalog: { families: BridgeFamily[] }
  providers: Record<string, { available: boolean; version?: string; auth: { status: string; detail?: string } }>
  error?: string
}
interface BridgeFamily {
  id: string; label: string; provider: string; installed: boolean
  variants: { id: string; label: string; model: string; selectable: boolean; presets: { id: string; label: string; selectable: boolean; note?: string }[] }[]
}

type ModType = 'all' | 'skill' | 'bridge' | 'channel'

interface DeviceLogin {
  userCode: string; verificationUri: string; expiresAt: number
  status: 'pending' | 'success' | 'expired' | 'error'; error?: string
}

// ── Toggle 开关 ──

function Toggle({ on, disabled, onClick }: { on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`shrink-0 relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${on ? 'bg-blue-600' : 'bg-gray-700'} ${disabled ? 'opacity-50' : ''}`}>
      <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${on ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
    </button>
  )
}

// ── 主组件 ──

export default function ModPanel() {
  const [skills, setSkills] = useState<Skill[]>([])
  const [bridgeStatuses, setBridgeStatuses] = useState<BridgeStatus[]>([])
  const [channels, setChannels] = useState<Channel[]>([])
  const [filter, setFilter] = useState<ModType>('all')
  const [search, setSearch] = useState('')
  const [toggling, setToggling] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [deviceLogin, setDeviceLogin] = useState<DeviceLogin | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // 安装相关
  const [showInstall, setShowInstall] = useState(false)
  const [installUrl, setInstallUrl] = useState('')
  const [installing, setInstalling] = useState(false)

  const fetchAll = useCallback(async () => {
    const [sk, bs, ch] = await Promise.all([
      fetch('/api/skills').then(r => r.json()).catch(() => []),
      fetch('/api/bridge-status').then(r => r.json()).catch(() => []),
      fetch('/api/channels').then(r => r.json()).catch(() => []),
    ])
    setSkills(sk); setBridgeStatuses(bs); setChannels(ch)
  }, [])

  useEffect(() => {
    fetchAll()
    const id = setInterval(fetchAll, 15000)
    return () => clearInterval(id)
  }, [fetchAll])

  // ── Skill toggle ──
  const toggleSkill = async (skill: Skill) => {
    const newEnabled = !skill.enabled
    setToggling(skill.id)
    try {
      const data = await fetch(`/api/skills/${skill.id}/toggle`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: skill.type, enabled: newEnabled }),
      }).then(r => r.json())
      if (data.ok) {
        setSkills(prev => prev.map(s => s.id === skill.id ? { ...s, enabled: newEnabled } : s))
        showMsg(`${skill.name} 已${newEnabled ? '启用' : '禁用'}`)
      }
    } catch {}
    setToggling(null)
  }

  // ── 安装 ──
  const installMod = async () => {
    if (!installUrl.trim()) return
    setInstalling(true)
    showMsg('正在安装…')
    try {
      const data = await fetch('/api/mods/install', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: installUrl.trim() }),
      }).then(r => r.json())
      if (data.ok) {
        showMsg(`已安装 ${data.name} (${data.type})`)
        setInstallUrl('')
        setShowInstall(false)
        fetchAll()
      } else {
        showMsg(data.error || '安装失败')
      }
    } catch (e: any) { showMsg(e.message) }
    setInstalling(false)
  }

  // ── 卸载 ──
  const uninstallMod = async (id: string, name: string) => {
    showMsg(`正在卸载 ${name}…`)
    try {
      const data = await fetch(`/api/mods/${id}`, { method: 'DELETE' }).then(r => r.json())
      if (data.ok) { showMsg(`${name} 已卸载`); fetchAll() }
      else showMsg(data.error || '卸载失败')
    } catch (e: any) { showMsg(e.message) }
  }

  // ── Codex OAuth ──
  const loginCodex = async () => {
    if (pollRef.current) clearInterval(pollRef.current)
    setDeviceLogin(null)
    try {
      const data = await fetch('/api/codex-login/start', { method: 'POST' }).then(r => r.json())
      if (!data.ok) { showMsg(data.error); return }
      setDeviceLogin({ userCode: data.userCode, verificationUri: data.verificationUri, expiresAt: Date.now() + data.expiresIn * 1000, status: 'pending' })
      pollRef.current = setInterval(async () => {
        try {
          const st = await fetch('/api/codex-login/status').then(r => r.json())
          setDeviceLogin(prev => prev ? { ...prev, status: st.status, error: st.error } : null)
          if (st.status !== 'pending') {
            clearInterval(pollRef.current!)
            if (st.status === 'success') { showMsg('Codex 登录成功'); setTimeout(fetchAll, 1000) }
          }
        } catch {}
      }, 2000)
    } catch (e: any) { showMsg(e.message) }
  }

  const showMsg = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 4000) }

  // ── 过滤 ──
  const q = search.toLowerCase()
  const filteredSkills = skills
    .filter(() => filter === 'all' || filter === 'skill')
    .filter(s => !q || s.name.toLowerCase().includes(q))
  const showBridges = filter === 'all' || filter === 'bridge'
  const filteredChannels = channels
    .filter(() => filter === 'all' || filter === 'channel')
    .filter(c => !q || c.name.toLowerCase().includes(q))

  const bridgeModelCount = bridgeStatuses.reduce((sum, bs) =>
    sum + (bs.catalog?.families || []).reduce((s, f) => s + f.variants.length, 0), 0)
  const totalAll = skills.length + bridgeModelCount + channels.length

  const tabs: { id: ModType; label: string; count: number }[] = [
    { id: 'all', label: '全部', count: totalAll },
    { id: 'skill', label: '技能', count: skills.length },
    { id: 'bridge', label: '桥接', count: bridgeModelCount },
    { id: 'channel', label: '频道', count: channels.length },
  ]

  const AUTH_COLORS: Record<string, string> = {
    authenticated: 'text-green-400', unauthenticated: 'text-red-400', unknown: 'text-yellow-500', missing: 'text-gray-600',
  }
  const AUTH_LABELS: Record<string, string> = {
    authenticated: '已认证', unauthenticated: '未认证', unknown: '未知', missing: '未安装',
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* 面板头 */}
      <div className="px-2 pt-2 pb-1 shrink-0">
        <div className="flex items-center justify-between mb-1.5">
          <div className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
            Mods ({totalAll})
          </div>
          <button onClick={() => setShowInstall(!showInstall)}
            className="text-[10px] px-1.5 py-0.5 rounded bg-blue-900/50 text-blue-400 hover:bg-blue-800/50">
            + 安装
          </button>
        </div>

        {/* 安装输入框 */}
        {showInstall && (
          <div className="flex items-center gap-1 mb-1.5">
            <input
              value={installUrl} onChange={e => setInstallUrl(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && installMod()}
              placeholder="GitHub URL 或 owner/repo"
              className="flex-1 px-2 py-1 bg-gray-900 border border-gray-700 rounded text-[11px] text-gray-300 placeholder:text-gray-600 outline-none focus:border-blue-600"
              disabled={installing}
            />
            <button onClick={installMod} disabled={installing || !installUrl.trim()}
              className="px-2 py-1 rounded text-[10px] bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50">
              {installing ? '…' : '安装'}
            </button>
          </div>
        )}

        {/* 筛选 tab */}
        <div className="flex items-center gap-0.5 mb-1.5">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setFilter(t.id)}
              className={`px-2 py-0.5 rounded text-[10px] transition-colors ${
                filter === t.id ? 'bg-gray-800 text-white font-medium' : 'text-gray-600 hover:text-gray-400'
              }`}>
              {t.label} <span className="text-gray-700">{t.count}</span>
            </button>
          ))}
        </div>

        {/* 搜索 */}
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder="搜索 mod…"
          className="w-full px-2 py-1 bg-gray-900 border border-gray-800 rounded text-[11px] text-gray-300 placeholder:text-gray-700 outline-none focus:border-gray-600" />
      </div>

      {/* 消息 */}
      {msg && <div className="mx-2 mb-1 px-2 py-1 bg-gray-800 border border-gray-700 rounded text-[11px] text-gray-300">{msg}</div>}

      {/* Codex OAuth */}
      {deviceLogin?.status === 'pending' && (
        <div className="mx-2 mb-1 px-2 py-2 bg-blue-950/30 border border-blue-800/50 rounded-lg">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-blue-400">Codex OAuth</span>
            <button onClick={() => { if (pollRef.current) clearInterval(pollRef.current); setDeviceLogin(null) }} className="text-gray-600 hover:text-gray-400 text-[10px]">取消</button>
          </div>
          <a href={deviceLogin.verificationUri} target="_blank" rel="noopener noreferrer"
            className="block mb-1.5 px-2 py-1 bg-blue-900/40 rounded text-[11px] text-blue-300 font-medium text-center">打开授权页</a>
          <button onClick={() => { navigator.clipboard.writeText(deviceLogin.userCode); showMsg('已复制') }}
            className="w-full py-1 bg-gray-900 rounded text-center">
            <span className="font-mono text-[16px] font-bold text-white tracking-[0.3em]">{deviceLogin.userCode}</span>
          </button>
          <div className="mt-1 text-[10px] text-blue-400/60 animate-pulse text-center">等待授权…</div>
        </div>
      )}

      {/* Mod 列表 */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">

        {/* Bridge Mods（动态目录） */}
        {showBridges && bridgeStatuses.map(bs => (
          <div key={`bmod-${bs.mod.id}`} className="space-y-0.5">
            {/* Bridge mod 头 */}
            <div className="flex items-center justify-between px-2 py-1.5 rounded bg-gray-900 border border-gray-800">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px]">🌉</span>
                <span className="text-gray-200 text-[11px] font-medium">{bs.mod.name}</span>
                {bs.mod.version && <span className="text-[9px] text-gray-600">v{bs.mod.version}</span>}
                <span className="text-[9px] px-1 rounded bg-purple-900/30 text-purple-400">bridge</span>
              </div>
              {bs.service && <span className="text-[9px] text-gray-600">{bs.service.host}:{bs.service.port}</span>}
              {bs.disabled && <span className="text-[9px] text-yellow-600">已禁用</span>}
            </div>

            {/* 按 family 渲染 */}
            {(bs.catalog?.families || []).map(family => {
              const provider = bs.providers?.[family.provider]
              const authStatus = provider?.auth?.status || 'missing'
              if (q && !family.label.toLowerCase().includes(q) && !family.variants.some(v => v.label.toLowerCase().includes(q))) return null

              return (
                <div key={`fam-${family.id}`} className="ml-3 space-y-0.5">
                  {/* Family 头 */}
                  <div className="flex items-center gap-2 px-2 py-1 rounded bg-gray-900/50">
                    <span className="text-[10px] font-medium text-gray-300">{family.label}</span>
                    <span className={`text-[9px] ${AUTH_COLORS[authStatus]}`}>{AUTH_LABELS[authStatus]}</span>
                    {provider?.version && <span className="text-[9px] text-gray-700">{provider.version}</span>}
                    {authStatus === 'unauthenticated' && family.provider === 'codex' && (
                      <button onClick={loginCodex} className="text-[9px] px-1 rounded bg-blue-900/40 text-blue-400 hover:bg-blue-800/40">登录</button>
                    )}
                  </div>

                  {/* Variants */}
                  {family.variants.map(variant => (
                    <div key={`var-${variant.id}`}
                      className={`flex items-center justify-between px-2 py-1 ml-2 rounded ${variant.selectable ? 'bg-gray-900/30' : 'bg-gray-950/50 opacity-50'}`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          variant.selectable && authStatus === 'authenticated' ? 'bg-green-400' :
                          variant.selectable ? 'bg-yellow-400' : 'bg-gray-600'
                        }`} />
                        <span className="text-gray-300 text-[11px]">{variant.label}</span>
                        <span className="text-[9px] text-gray-700 font-mono">{variant.model}</span>
                      </div>
                      {/* Presets */}
                      <div className="flex items-center gap-1 shrink-0">
                        {variant.presets.length > 1 && variant.presets.map(p => (
                          <span key={p.id} className={`text-[8px] px-1 rounded ${
                            p.selectable ? 'bg-gray-800 text-gray-400' : 'bg-gray-900 text-gray-700'
                          }`}>{p.label}</span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        ))}

        {/* 无 bridge mod 时的提示 */}
        {showBridges && bridgeStatuses.length === 0 && (
          <div className="px-2 py-2 rounded bg-gray-900/30 border border-dashed border-gray-800">
            <div className="text-[10px] text-gray-600 text-center">
              无桥接 Mod — 点击「+ 安装」从 GitHub 添加
            </div>
            <div className="text-[9px] text-gray-700 text-center mt-0.5">
              例如: openclaw/openclaw-local-model-bridge
            </div>
          </div>
        )}

        {/* Channels */}
        {filteredChannels.map(ch => (
          <div key={`ch-${ch.id}`} className={`flex items-center justify-between px-2 py-1.5 rounded ${ch.enabled ? 'bg-gray-900' : 'bg-gray-950 opacity-50'}`}>
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ch.enabled ? 'bg-green-400' : 'bg-gray-600'}`} />
              <span className="text-gray-200 truncate text-[11px]">{ch.name}</span>
              <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-500">频道</span>
              <span className="text-[9px] text-gray-600">{ch.detail}</span>
            </div>
          </div>
        ))}

        {/* Skills */}
        {filteredSkills.map(s => (
          <div key={`skill-${s.type}-${s.id}`} className={`flex items-center justify-between px-2 py-1.5 rounded transition-colors ${
            s.enabled ? 'bg-gray-900' : 'bg-gray-950 opacity-50'
          }`}>
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${s.enabled ? 'bg-blue-400' : 'bg-gray-600'}`} />
              <span className="text-gray-200 truncate text-[11px]">{s.name}</span>
              <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-500">{s.type === 'workspace' ? '技能' : '内置'}</span>
              {s.version && <span className="text-[9px] text-gray-700">v{s.version}</span>}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {s.type === 'workspace' && (
                <button onClick={() => uninstallMod(s.id, s.name)}
                  className="text-[9px] text-gray-700 hover:text-red-400 transition-colors">✕</button>
              )}
              <Toggle on={s.enabled} disabled={toggling === s.id} onClick={() => toggleSkill(s)} />
            </div>
          </div>
        ))}

        {filteredSkills.length + bridgeStatuses.length + filteredChannels.length === 0 && !showBridges && (
          <div className="text-gray-600 text-[11px] text-center py-4">无匹配结果</div>
        )}
      </div>
    </div>
  )
}
