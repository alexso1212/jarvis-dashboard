import { useEffect, useState, useCallback } from 'react'
import AgentChip, { type Agent } from './AgentChip'
import CronStatus, { type CronJob } from './CronStatus'

export interface Alert {
  id: string
  severity: 'error' | 'warning' | 'info'
  source: string
  title: string
  detail?: string
  timestamp: string
}

interface AgentModel {
  id: string; name: string; emoji: string; model: string; isDefault: boolean
}
interface AvailableModel {
  id: string; label: string; provider: string
}

export default function HeroArea() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [cronJobs, setCronJobs] = useState<CronJob[]>([])
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null)

  // Agent-Model 调配数据
  const [agentModels, setAgentModels] = useState<AgentModel[]>([])
  const [availableModels, setAvailableModels] = useState<AvailableModel[]>([])
  const [saving, setSaving] = useState(false)

  const fetchAll = useCallback(async () => {
    const [agentsRes, cronRes, alertsRes, amRes] = await Promise.all([
      fetch('/api/agents').then(r => r.json()).catch(() => []),
      fetch('/api/cron').then(r => r.json()).catch(() => []),
      fetch('/api/alerts').then(r => r.json()).catch(() => []),
      fetch('/api/agent-models').then(r => r.json()).catch(() => ({})),
    ])
    setAgents(agentsRes)
    setCronJobs(cronRes)
    setAlerts(alertsRes)
    if (amRes.agents) setAgentModels(amRes.agents)
    if (amRes.availableModels) setAvailableModels(amRes.availableModels)
  }, [])

  useEffect(() => {
    fetchAll()
    const id = setInterval(fetchAll, 20000)
    return () => clearInterval(id)
  }, [fetchAll])

  const changeModel = async (agentId: string, model: string | null) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/agent-models/${agentId}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      }).then(r => r.json())
      if (res.ok) {
        // 乐观更新
        setAgentModels(prev => prev.map(a =>
          a.id === agentId ? { ...a, model: model || a.model, isDefault: !model } : a
        ))
      }
    } catch {}
    setSaving(false)
  }

  // 排序
  const sortedAgents = [...agents].sort((a, b) => {
    const aTime = a.lastActiveAt ? new Date(a.lastActiveAt).getTime() : 0
    const bTime = b.lastActiveAt ? new Date(b.lastActiveAt).getTime() : 0
    return bTime - aTime
  })

  const recentCount = agents.filter(
    a => a.lastActiveAt && Date.now() - new Date(a.lastActiveAt).getTime() < 3600000
  ).length
  const mainAgent = agents.find(a => a.id === 'main')
  const statusText = recentCount > 0 ? `${recentCount} 个 Agent 近期活跃` : 'Jarvis 空闲中'
  const errorAlerts = alerts.filter(a => a.severity === 'error')
  const warnAlerts = alerts.filter(a => a.severity === 'warning')

  // 当前选中 Agent 的模型信息
  const selectedAM = agentModels.find(a => a.id === selectedAgent)

  // 按 provider 分组
  const modelsByProvider = availableModels.reduce((acc, m) => {
    (acc[m.provider] = acc[m.provider] || []).push(m)
    return acc
  }, {} as Record<string, AvailableModel[]>)

  return (
    <div className="px-3 py-2 bg-gray-900/50 border-b border-gray-800 space-y-1.5">
      {/* 第一行: 状态 + 告警 + Cron */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {mainAgent && <span className="text-base">{mainAgent.emoji}</span>}
          <span className="text-[11px] text-gray-300 font-medium">{statusText}</span>
          {errorAlerts.length > 0 && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-500/20 text-red-400 animate-pulse">
              {errorAlerts.length} 错误
            </span>
          )}
          {warnAlerts.length > 0 && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-yellow-500/15 text-yellow-400">
              {warnAlerts.length} 警告
            </span>
          )}
        </div>
        <CronStatus jobs={cronJobs} />
      </div>

      {/* 第二行: Agent 卡片（点击展开模型选择） */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {sortedAgents.map(a => (
          <AgentChip
            key={a.id} agent={a}
            selected={selectedAgent === a.id}
            onClick={() => setSelectedAgent(selectedAgent === a.id ? null : a.id)}
          />
        ))}
      </div>

      {/* 模型选择面板（展开时显示） */}
      {selectedAM && (
        <div className="flex items-center gap-3 px-2 py-1.5 bg-gray-800/50 rounded-lg border border-gray-700/50">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-sm">{selectedAM.emoji}</span>
            <span className="text-[11px] text-white font-medium">{selectedAM.name}</span>
          </div>

          <div className="text-[10px] text-gray-500">→</div>

          <select
            value={selectedAM.model}
            onChange={e => {
              const val = e.target.value
              changeModel(selectedAM.id, val === '__default__' ? null : val)
            }}
            disabled={saving}
            className="flex-1 min-w-0 bg-gray-900 border border-gray-700 rounded px-2 py-1 text-[11px] text-gray-200 outline-none focus:border-blue-600"
          >
            <option value="__default__">🔄 使用默认模型</option>
            {Object.entries(modelsByProvider).map(([provider, models]) => (
              <optgroup key={provider} label={provider}>
                {models.map(m => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </optgroup>
            ))}
          </select>

          <span className={`text-[9px] px-1.5 py-0.5 rounded shrink-0 ${
            selectedAM.isDefault ? 'bg-gray-700 text-gray-400' : 'bg-blue-900/40 text-blue-400'
          }`}>
            {selectedAM.isDefault ? '默认' : '自定义'}
          </span>
        </div>
      )}
    </div>
  )
}
