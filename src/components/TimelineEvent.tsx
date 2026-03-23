import { useState } from 'react'

export interface TimelineEventData {
  type: string
  timestamp: string
  summary: string
  detail?: any
}

const TYPE_CONFIG: Record<string, { icon: string; color: string }> = {
  session_start:     { icon: '▶', color: 'text-blue-500' },
  model_change:      { icon: '⚙', color: 'text-purple-400' },
  config_change:     { icon: '⚙', color: 'text-purple-400' },
  user_message:      { icon: '💬', color: 'text-green-400' },
  assistant_message:  { icon: '🤖', color: 'text-blue-400' },
  tool_call:         { icon: '🔧', color: 'text-yellow-400' },
  tool_result:       { icon: '📋', color: 'text-gray-400' },
  error:             { icon: '❌', color: 'text-red-400' },
}

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  } catch { return '' }
}

export default function TimelineEvent({ event }: { event: TimelineEventData }) {
  const [expanded, setExpanded] = useState(false)
  const config = TYPE_CONFIG[event.type] || { icon: '•', color: 'text-gray-500' }
  const isError = event.type === 'error' || (event.type === 'tool_result' && event.detail?.isError)

  return (
    <div
      className={`group flex gap-2 px-2 py-1 rounded cursor-pointer transition-colors hover:bg-gray-800/50 ${
        isError ? 'bg-red-950/10' : ''
      }`}
      onClick={() => setExpanded(!expanded)}
    >
      {/* 时间线竖线 + 图标 */}
      <div className="flex flex-col items-center shrink-0 w-5">
        <span className={`text-[10px] ${config.color}`}>{config.icon}</span>
        <div className="flex-1 w-px bg-gray-800 mt-0.5" />
      </div>

      {/* 内容 */}
      <div className="min-w-0 flex-1 pb-1">
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-gray-600 font-mono shrink-0">{formatTime(event.timestamp)}</span>
          <span className={`text-[9px] px-1 rounded ${
            event.type === 'user_message' ? 'bg-green-900/30 text-green-500' :
            event.type === 'assistant_message' ? 'bg-blue-900/30 text-blue-500' :
            event.type === 'tool_call' ? 'bg-yellow-900/30 text-yellow-500' :
            'bg-gray-800 text-gray-500'
          }`}>
            {event.type === 'user_message' ? '用户' :
             event.type === 'assistant_message' ? 'AI' :
             event.type === 'tool_call' ? '工具' :
             event.type === 'session_start' ? '开始' :
             event.type === 'model_change' ? '模型' :
             event.type.replace('_', ' ')}
          </span>
        </div>
        <div className={`text-[11px] mt-0.5 leading-relaxed ${
          isError ? 'text-red-300' : 'text-gray-300'
        } ${expanded ? '' : 'line-clamp-2'}`}>
          {event.summary}
        </div>
        {expanded && event.detail && (
          <pre className="mt-1 text-[10px] text-gray-500 bg-gray-900 rounded p-1.5 overflow-x-auto max-h-40">
            {typeof event.detail === 'string' ? event.detail : JSON.stringify(event.detail, null, 2)}
          </pre>
        )}
      </div>
    </div>
  )
}
