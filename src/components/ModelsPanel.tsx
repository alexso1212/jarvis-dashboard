import { useEffect, useState } from 'react'

interface Model {
  provider: string
  baseUrl: string
  id: string
  name: string
  reasoning?: boolean
  contextWindow?: number
}

interface Agent {
  id: string
  name: string
  emoji: string
  theme?: string
  model: string
}

export default function ModelsPanel() {
  const [config, setConfig] = useState<{ models: Model[], agents: Agent[], defaultModel: string } | null>(null)

  useEffect(() => {
    fetch('/api/config').then(r => r.json()).then(setConfig).catch(() => {})
  }, [])

  if (!config) return <div className="p-2 text-gray-600">加载中…</div>

  const byProvider = config.models.reduce<Record<string, Model[]>>((acc, m) => {
    if (!acc[m.provider]) acc[m.provider] = []
    acc[m.provider].push(m)
    return acc
  }, {})

  return (
    <div className="h-full overflow-y-auto p-2 space-y-3">
      {/* 默认模型 */}
      <div className="flex items-center gap-2 px-2 py-1.5 bg-blue-950/40 border border-blue-900 rounded">
        <span className="text-blue-500">⭐</span>
        <span className="font-mono text-blue-300 text-[11px] truncate">{config.defaultModel}</span>
      </div>

      {/* Providers */}
      <div>
        <div className="text-[10px] font-semibold text-gray-600 uppercase tracking-wider px-1 mb-1">LLM Providers</div>
        {Object.entries(byProvider).map(([provider, models]) => (
          <div key={provider} className="mb-2 bg-gray-900 rounded overflow-hidden">
            <div className="flex items-center gap-1.5 px-2 py-1 border-b border-gray-800">
              <span className="font-medium text-gray-300">{provider}</span>
              <span className="text-gray-700 text-[10px] truncate ml-auto">{models[0]?.baseUrl?.replace('https://','').replace('http://','').split('/')[0]}</span>
            </div>
            {models.map(m => (
              <div key={m.id} className="flex items-center justify-between px-2 py-1 border-b border-gray-800/50 last:border-0">
                <div className="min-w-0">
                  <div className="text-gray-200 truncate">{m.name}</div>
                  <div className="text-gray-700 font-mono text-[10px] truncate">{m.id}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 ml-2">
                  {m.reasoning && <span className="text-[10px] px-1 bg-purple-900 text-purple-400 rounded">思考</span>}
                  {m.contextWindow && <span className="text-gray-600 text-[10px]">{(m.contextWindow/1000).toFixed(0)}k</span>}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Agents */}
      <div>
        <div className="text-[10px] font-semibold text-gray-600 uppercase tracking-wider px-1 mb-1">Agents ({config.agents.length})</div>
        <div className="space-y-0.5">
          {config.agents.map(agent => (
            <div key={agent.id} className="flex items-center gap-2 px-2 py-1.5 bg-gray-900 rounded">
              <span className="shrink-0">{agent.emoji}</span>
              <div className="min-w-0 flex-1">
                <div className="text-gray-200 truncate">{agent.name}</div>
                <div className="text-gray-600 font-mono text-[10px] truncate">{agent.model}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
