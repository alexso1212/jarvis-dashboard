import { useEffect, useState, useCallback } from 'react'

interface Alert {
  id: string
  severity: 'error' | 'warning' | 'info'
  source: string
  title: string
  detail?: string
  timestamp: string
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min}分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}小时前`
  return `${Math.floor(hr / 24)}天前`
}

const SOURCE_LABEL: Record<string, string> = {
  cron: '定时', bridge: '桥接', agent: '代理', system: '系统',
}

export default function AlertsPanel() {
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try { setAlerts(await fetch('/api/alerts').then(r => r.json())) } catch {}
  }, [])

  useEffect(() => {
    load()
    const id = setInterval(load, 30000)
    return () => clearInterval(id)
  }, [load])

  const visible = alerts.filter(a => !dismissed.has(a.id))

  if (visible.length === 0) return (
    <div className="px-2 py-2">
      <div className="text-[10px] text-gray-700 text-center">无告警</div>
    </div>
  )

  return (
    <div className="px-2 py-1.5 space-y-1">
      <div className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
        告警 ({visible.length})
      </div>
      {visible.map(a => (
        <div
          key={a.id}
          className={`flex items-start gap-2 px-2 py-1.5 rounded text-[11px] ${
            a.severity === 'error'
              ? 'bg-red-950/20 border border-red-900/30'
              : a.severity === 'warning'
              ? 'bg-yellow-950/15 border border-yellow-900/20'
              : 'bg-gray-900 border border-gray-800'
          }`}
        >
          <span className={`shrink-0 mt-0.5 ${
            a.severity === 'error' ? 'text-red-400' : a.severity === 'warning' ? 'text-yellow-400' : 'text-blue-400'
          }`}>
            {a.severity === 'error' ? '●' : a.severity === 'warning' ? '▲' : 'ℹ'}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-500">{SOURCE_LABEL[a.source] || a.source}</span>
              <span className="text-[9px] text-gray-600">{timeAgo(a.timestamp)}</span>
            </div>
            <div className={`mt-0.5 ${a.severity === 'error' ? 'text-red-300' : a.severity === 'warning' ? 'text-yellow-300' : 'text-gray-300'}`}>
              {a.title}
            </div>
            {a.detail && <div className="text-[10px] text-gray-600 mt-0.5 truncate">{a.detail}</div>}
          </div>
          <button
            onClick={() => setDismissed(prev => new Set(prev).add(a.id))}
            className="text-gray-700 hover:text-gray-400 text-[10px] shrink-0"
          >✕</button>
        </div>
      ))}
    </div>
  )
}
