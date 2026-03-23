import { useMemo } from 'react'

export interface Agent {
  id: string
  name: string
  emoji: string
  theme?: string
  model: string
  sessionCount: number
  lastActiveAt: string | null
}

function timeAgo(iso: string | null): string {
  if (!iso) return '未活跃'
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min}分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}小时前`
  return `${Math.floor(hr / 24)}天前`
}

export default function AgentChip({ agent, selected, onClick }: { agent: Agent; selected?: boolean; onClick?: () => void }) {
  const isRecent = useMemo(() => {
    if (!agent.lastActiveAt) return false
    return Date.now() - new Date(agent.lastActiveAt).getTime() < 3600000 // 1小时内
  }, [agent.lastActiveAt])

  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border transition-all shrink-0 ${
        selected
          ? 'border-blue-500 bg-blue-500/10 text-white'
          : isRecent
            ? 'border-gray-700 bg-gray-800/50 text-gray-200 hover:border-gray-600'
            : 'border-gray-800 bg-gray-900/30 text-gray-500 hover:border-gray-700'
      }`}
    >
      <span className="text-sm">{agent.emoji || '🤖'}</span>
      <div className="text-left min-w-0">
        <div className="text-[11px] font-medium truncate max-w-[80px]">{agent.name}</div>
        <div className="text-[9px] text-gray-500">{timeAgo(agent.lastActiveAt)}</div>
      </div>
      {isRecent && (
        <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse shrink-0" />
      )}
    </button>
  )
}
