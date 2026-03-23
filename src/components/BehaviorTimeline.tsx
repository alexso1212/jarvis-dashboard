import { useEffect, useState, useCallback, useRef } from 'react'
import TimelineEvent, { type TimelineEventData } from './TimelineEvent'

interface Session {
  key: string
  sessionId: string
  channel?: string
  displayName?: string
  chatType?: string
  updatedAt: string | null
}

interface AgentInfo {
  id: string
  name: string
  emoji: string
}

export default function BehaviorTimeline() {
  const [agents, setAgents] = useState<AgentInfo[]>([])
  const [selectedAgent, setSelectedAgent] = useState('main')
  const [sessions, setSessions] = useState<Session[]>([])
  const [selectedSession, setSelectedSession] = useState<string | null>(null)
  const [events, setEvents] = useState<TimelineEventData[]>([])
  const [loading, setLoading] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const autoScroll = useRef(true)

  // 加载 agent 列表
  useEffect(() => {
    fetch('/api/agents').then(r => r.json()).then(setAgents).catch(() => {})
  }, [])

  // 加载 sessions（按 sessionId 去重，保留最新的）
  const loadSessions = useCallback(async () => {
    try {
      const list: Session[] = await fetch(`/api/agents/${selectedAgent}/sessions`).then(r => r.json())
      const seen = new Map<string, Session>()
      for (const s of list) {
        if (!seen.has(s.sessionId) || (s.updatedAt && s.updatedAt > (seen.get(s.sessionId)!.updatedAt || ''))) {
          seen.set(s.sessionId, s)
        }
      }
      const deduped = [...seen.values()]
      setSessions(deduped)
      if (deduped.length > 0 && !selectedSession) {
        setSelectedSession(deduped[0].sessionId)
      }
    } catch { setSessions([]) }
  }, [selectedAgent])

  useEffect(() => {
    setSelectedSession(null)
    setSessions([])
    setEvents([])
    loadSessions()
  }, [selectedAgent, loadSessions])

  // 加载 events
  const loadEvents = useCallback(async () => {
    if (!selectedSession) return
    setLoading(true)
    try {
      const data = await fetch(`/api/agents/${selectedAgent}/sessions/${selectedSession}/events?limit=100`).then(r => r.json())
      setEvents(data)
    } catch { setEvents([]) }
    setLoading(false)
  }, [selectedAgent, selectedSession])

  useEffect(() => {
    loadEvents()
    const id = setInterval(loadEvents, 10000)
    return () => clearInterval(id)
  }, [loadEvents])

  // 自动滚动到底部
  useEffect(() => {
    if (autoScroll.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [events])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    autoScroll.current = el.scrollHeight - el.scrollTop - el.clientHeight < 50
  }

  const selectedAgentInfo = agents.find(a => a.id === selectedAgent)
  const selectedSessionInfo = sessions.find(s => s.sessionId === selectedSession)

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* 顶部工具栏 */}
      <div className="px-2 pt-2 pb-1 shrink-0 space-y-1">
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
            行为时间线
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-gray-600">{events.length} 条事件</span>
            <button onClick={loadEvents} className="text-gray-600 hover:text-gray-400 text-[10px] px-1">刷新</button>
          </div>
        </div>

        {/* Agent 选择 + Session 选择 */}
        <div className="flex items-center gap-1.5">
          <select
            value={selectedAgent}
            onChange={e => setSelectedAgent(e.target.value)}
            className="bg-gray-900 border border-gray-800 rounded px-1.5 py-0.5 text-[10px] text-gray-300 outline-none"
          >
            {agents.map(a => (
              <option key={a.id} value={a.id}>{a.emoji} {a.name}</option>
            ))}
          </select>
          <select
            value={selectedSession || ''}
            onChange={e => { setSelectedSession(e.target.value); autoScroll.current = true }}
            className="bg-gray-900 border border-gray-800 rounded px-1.5 py-0.5 text-[10px] text-gray-300 outline-none flex-1 min-w-0"
          >
            {sessions.map(s => (
              <option key={s.sessionId} value={s.sessionId}>
                {s.displayName || s.channel || s.sessionId.slice(0, 8)} — {s.updatedAt ? new Date(s.updatedAt).toLocaleDateString('zh-CN') : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Session 信息 */}
        {selectedSessionInfo && (
          <div className="text-[9px] text-gray-600 flex items-center gap-2">
            {selectedSessionInfo.channel && <span>via {selectedSessionInfo.channel}</span>}
            {selectedSessionInfo.chatType && <span>{selectedSessionInfo.chatType}</span>}
            {selectedSessionInfo.updatedAt && <span>{new Date(selectedSessionInfo.updatedAt).toLocaleString('zh-CN')}</span>}
          </div>
        )}
      </div>

      {/* 事件列表 */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-1"
      >
        {loading && events.length === 0 ? (
          <div className="text-gray-600 text-[11px] text-center py-8">加载中…</div>
        ) : events.length === 0 ? (
          <div className="text-gray-600 text-[11px] text-center py-8">无事件记录</div>
        ) : (
          events.map((e, i) => <TimelineEvent key={`${e.timestamp}-${i}`} event={e} />)
        )}
      </div>

      {/* 底部滚动到底按钮 */}
      {!autoScroll.current && (
        <button
          onClick={() => {
            autoScroll.current = true
            scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
          }}
          className="absolute bottom-2 right-2 px-2 py-1 bg-gray-800 rounded text-[10px] text-gray-400 hover:text-white border border-gray-700"
        >
          ↓ 最新
        </button>
      )}
    </div>
  )
}
