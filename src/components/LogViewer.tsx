import { useEffect, useRef, useState, useCallback } from 'react'

interface LogEntry {
  time: string
  level: string
  tag: string
  message: string
}

const LEVEL_COLORS: Record<string, string> = {
  ERROR: 'text-red-400',
  WARN: 'text-yellow-400',
  INFO: 'text-blue-300',
  DEBUG: 'text-gray-600',
  TRACE: 'text-gray-700',
  RAW: 'text-gray-400',
}

const LEVEL_BG: Record<string, string> = {
  ERROR: 'bg-red-950/30',
  WARN: 'bg-yellow-950/20',
}

function getSource(entry: LogEntry) {
  const txt = `${entry.tag} ${entry.message}`.toLowerCase()
  if (txt.includes('telegram')) return 'TG'
  if (txt.includes('discord')) return 'DC'
  if (txt.includes('[agent]') || txt.includes('agent:')) return 'Agent'
  return ''
}

const SOURCE_COLORS: Record<string, string> = {
  TG: 'text-blue-400',
  DC: 'text-indigo-400',
  Agent: 'text-purple-400',
}

export default function LogViewer() {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [filter, setFilter] = useState('')
  const [levelFilter, setLevelFilter] = useState<string>('ALL')
  const [autoScroll, setAutoScroll] = useState(true)
  const [connected, setConnected] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const es = new EventSource('/events/logs')
    es.onopen = () => setConnected(true)
    es.onmessage = (e) => {
      try {
        const entry: LogEntry = JSON.parse(e.data)
        setLogs(prev => {
          const next = [...prev, entry]
          return next.length > 2000 ? next.slice(-2000) : next
        })
      } catch {}
    }
    es.onerror = () => setConnected(false)
    return () => es.close()
  }, [])

  useEffect(() => {
    if (autoScroll) bottomRef.current?.scrollIntoView()
  }, [logs, autoScroll])

  const handleScroll = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 40)
  }, [])

  const filteredLogs = logs.filter(l => {
    const matchLevel = levelFilter === 'ALL' || l.level === levelFilter
    const matchText = !filter || l.message.toLowerCase().includes(filter.toLowerCase()) || l.tag.toLowerCase().includes(filter.toLowerCase())
    return matchLevel && matchText
  })

  return (
    <div className="flex flex-col h-full">
      {/* 工具栏 */}
      <div className="flex items-center gap-1.5 px-2 py-1.5 bg-gray-900 border-b border-gray-800 shrink-0">
        <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${connected ? 'bg-green-400 animate-pulse' : 'bg-gray-600'}`} />
        {['ALL','ERROR','WARN','INFO','DEBUG'].map(lv => (
          <button
            key={lv}
            onClick={() => setLevelFilter(lv)}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
              levelFilter === lv ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-500 hover:text-gray-300'
            }`}
          >
            {lv}
          </button>
        ))}
        <input
          type="text"
          placeholder="过滤…"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          className="flex-1 bg-gray-800 text-gray-300 text-[11px] px-2 py-0.5 rounded border border-gray-700 focus:outline-none focus:border-blue-500 min-w-0"
        />
        <span className="text-gray-700 shrink-0">{filteredLogs.length}</span>
        <button onClick={() => setLogs([])} className="text-gray-600 hover:text-gray-400 shrink-0">✕</button>
        {!autoScroll && (
          <button
            onClick={() => { setAutoScroll(true); bottomRef.current?.scrollIntoView() }}
            className="text-[10px] bg-blue-700 text-white px-1.5 py-0.5 rounded shrink-0"
          >↓</button>
        )}
      </div>

      {/* 日志 */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto font-mono text-[11px] leading-5 px-1"
      >
        {filteredLogs.map((log, i) => {
          const source = getSource(log)
          return (
            <div
              key={i}
              className={`flex gap-1.5 px-1.5 py-0.5 hover:bg-gray-900/60 ${LEVEL_BG[log.level] || ''}`}
            >
              <span className="text-gray-700 shrink-0 w-16">
                {new Date(log.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
              <span className={`shrink-0 w-8 ${LEVEL_COLORS[log.level] || 'text-gray-400'}`}>
                {log.level.substring(0, 4)}
              </span>
              {source && <span className={`shrink-0 ${SOURCE_COLORS[source]}`}>[{source}]</span>}
              {log.tag && !source && <span className="shrink-0 text-gray-700 max-w-[80px] truncate">[{log.tag.substring(0,12)}]</span>}
              <span className="text-gray-300 break-all">{log.message}</span>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
