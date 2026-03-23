import { useEffect, useState, useCallback, useRef } from 'react'

interface Bridge {
  id: string
  name: string
  restartable: boolean
  online: boolean
  latencyMs?: number
  detail?: string
  expiresAt?: string
  daysLeft?: number
}

interface DeviceLogin {
  userCode: string
  verificationUri: string
  expiresAt: number
  status: 'pending' | 'success' | 'expired' | 'error'
  error?: string
}

export default function BridgesPanel() {
  const [bridges, setBridges] = useState<Bridge[]>([])
  const [restarting, setRestarting] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(true)
  const [deviceLogin, setDeviceLogin] = useState<DeviceLogin | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const check = useCallback(async () => {
    try {
      const res = await fetch('/api/bridges')
      setBridges(await res.json())
    } catch {}
    setLoading(false)
  }, [])

  useEffect(() => {
    check()
    const t = setInterval(check, 15000)
    return () => clearInterval(t)
  }, [check])

  const loginCodex = async () => {
    if (pollRef.current) clearInterval(pollRef.current)
    setDeviceLogin(null)
    try {
      const res = await fetch('/api/codex-login/start', { method: 'POST' })
      const data = await res.json()
      if (!data.ok) { setMsg(`❌ ${data.error}`); return }
      setDeviceLogin({ userCode: data.userCode, verificationUri: data.verificationUri, expiresAt: Date.now() + data.expiresIn * 1000, status: 'pending' })
      // 轮询登录状态
      pollRef.current = setInterval(async () => {
        try {
          const st = await fetch('/api/codex-login/status').then(r => r.json())
          setDeviceLogin(prev => prev ? { ...prev, status: st.status, error: st.error } : null)
          if (st.status !== 'pending') {
            clearInterval(pollRef.current!)
            if (st.status === 'success') { setMsg('✅ Codex 登录成功，token 已写入'); setTimeout(check, 1000) }
          }
        } catch {}
      }, 2000)
    } catch (e: any) {
      setMsg(`❌ ${e.message}`)
    }
  }

  const cancelLogin = () => {
    if (pollRef.current) clearInterval(pollRef.current)
    setDeviceLogin(null)
  }

  const restart = async (b: Bridge) => {
    setRestarting(b.id)
    setMsg('')
    try {
      const res = await fetch(`/api/bridges/${b.id}/restart`, { method: 'POST' })
      const data = await res.json()
      setMsg(data.ok ? `✅ ${b.name} 已重启` : `❌ ${data.error}`)
      if (data.ok) setTimeout(check, 2000)
    } catch (e: any) {
      setMsg(`❌ ${e.message}`)
    }
    setRestarting(null)
    setTimeout(() => setMsg(''), 5000)
  }

  const onlineCount = bridges.filter(b => b.online).length

  return (
    <div className="h-full overflow-y-auto p-2">
      {msg && (
        <div className="mb-2 px-2 py-1.5 bg-gray-800 border border-gray-700 rounded text-[11px] text-gray-300">
          {msg}
        </div>
      )}

      {/* Device Code 登录面板 */}
      {deviceLogin && deviceLogin.status === 'pending' && (
        <div className="mb-2 px-3 py-2.5 bg-blue-950/30 border border-blue-800/50 rounded-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold text-blue-400">Codex OAuth 登录</span>
            <button onClick={cancelLogin} className="text-gray-600 hover:text-gray-400 text-[10px]">取消</button>
          </div>
          <div className="text-[10px] text-gray-400 mb-1">1. 点击下方链接打开登录页：</div>
          <a
            href={deviceLogin.verificationUri}
            target="_blank"
            rel="noopener noreferrer"
            className="block mb-2 px-2 py-1.5 bg-blue-900/40 rounded text-[12px] text-blue-300 font-medium text-center active:bg-blue-800"
          >
            打开 OpenAI 授权页
          </a>
          <div className="text-[10px] text-gray-400 mb-1">2. 输入验证码（点击可复制）：</div>
          <button
            onClick={() => { navigator.clipboard.writeText(deviceLogin.userCode); setMsg('验证码已复制') }}
            className="w-full mb-1 py-1.5 bg-gray-900 rounded text-center active:bg-gray-800"
          >
            <span className="font-mono text-[18px] font-bold text-white tracking-[0.3em]">
              {deviceLogin.userCode}
            </span>
          </button>
          <div className="mt-2 text-[10px] text-blue-400/60 animate-pulse text-center">等待授权完成…</div>
        </div>
      )}
      {deviceLogin && deviceLogin.status === 'expired' && (
        <div className="mb-2 px-2 py-1.5 bg-yellow-950/20 border border-yellow-800/40 rounded text-[11px] text-yellow-400">
          验证码已过期，请重新点击登录
        </div>
      )}
      {deviceLogin && deviceLogin.status === 'error' && (
        <div className="mb-2 px-2 py-1.5 bg-red-950/20 border border-red-900/40 rounded text-[11px] text-red-400">
          ❌ {deviceLogin.error}
        </div>
      )}

      <div className="flex items-center justify-between mb-2 px-1">
        <div className="text-[10px] font-semibold text-gray-600 uppercase tracking-wider">
          Model Bridges ({onlineCount}/{bridges.length} 在线)
        </div>
        <button onClick={check} className="text-gray-600 hover:text-gray-400 text-[11px]">刷新</button>
      </div>

      {loading ? (
        <div className="text-gray-600 text-[11px] px-1">检测中…</div>
      ) : (
        <div className="space-y-1.5">
          {bridges.map(b => {
            const isOAuth = b.id === 'openai-codex'
            const tokenWarn = isOAuth && b.online && (b.daysLeft ?? 99) <= 3
            const tokenExpired = isOAuth && !b.online && b.daysLeft !== undefined

            return (
              <div
                key={b.id}
                className={`px-3 py-2 rounded-lg border ${
                  b.online && !tokenWarn
                    ? 'bg-gray-900 border-gray-800'
                    : tokenWarn
                    ? 'bg-yellow-950/20 border-yellow-800/40'
                    : 'bg-red-950/20 border-red-900/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${
                      b.online && !tokenWarn ? 'bg-green-400 animate-pulse' :
                      tokenWarn ? 'bg-yellow-400' : 'bg-red-500'
                    }`} />
                    <div className="min-w-0">
                      <div className="text-gray-200 text-[12px]">{b.name}</div>
                      <div className="text-[10px] text-gray-600 font-mono">{b.id}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    {/* 延迟 */}
                    {b.online && b.latencyMs !== undefined && (
                      <span className={`text-[10px] ${
                        b.latencyMs < 200 ? 'text-green-600' :
                        b.latencyMs < 1000 ? 'text-yellow-600' : 'text-red-500'
                      }`}>{b.latencyMs}ms</span>
                    )}
                    {/* OAuth 剩余天数 */}
                    {isOAuth && b.daysLeft !== undefined && (
                      <span className={`text-[10px] ${
                        b.daysLeft > 3 ? 'text-gray-500' :
                        b.daysLeft > 0 ? 'text-yellow-500' : 'text-red-500'
                      }`}>
                        {b.daysLeft < 0 ? `${Math.abs(b.daysLeft)}天前过期` : `${b.daysLeft}天后过期`}
                      </span>
                    )}
                    {/* Codex 登录按钮 */}
                    {isOAuth && (
                      <button
                        onClick={loginCodex}
                        className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                          b.online
                            ? 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-gray-200'
                            : 'bg-blue-900 text-blue-300 hover:bg-blue-800 animate-pulse'
                        }`}
                      >
                        {b.online ? '重新登录' : '登录'}
                      </button>
                    )}
                    {/* 重启按钮 */}
                    {b.restartable && (
                      <button
                        onClick={() => restart(b)}
                        disabled={restarting === b.id}
                        className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                          b.online ? 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-gray-200'
                                   : 'bg-red-900 text-red-300 hover:bg-red-800'
                        } ${restarting === b.id ? 'opacity-50' : ''}`}
                      >
                        {restarting === b.id ? '启动中…' : b.online ? '重启' : '启动'}
                      </button>
                    )}
                  </div>
                </div>

                {/* detail / 过期信息 */}
                {b.detail && (
                  <div className={`mt-1 text-[10px] pl-4 ${
                    b.online ? 'text-gray-600' : 'text-red-400'
                  }`}>
                    {b.detail}
                  </div>
                )}

                {/* 过期提示 */}
                {tokenExpired && (
                  <div className="mt-1.5 pl-4 text-[10px] text-red-400">
                    需要在 Mac 上重新登录：<span className="font-mono bg-gray-900 px-1 rounded">codex auth login</span>
                  </div>
                )}
                {tokenWarn && (
                  <div className="mt-1 pl-4 text-[10px] text-yellow-500">
                    Token 即将过期，尽快在 Mac 上运行 <span className="font-mono">codex auth login</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <div className="mt-3 px-1 text-[10px] text-gray-700">
        自动重连: Watchdog 每 30s 检测 claude-bridge，断线自动重启
      </div>
    </div>
  )
}
