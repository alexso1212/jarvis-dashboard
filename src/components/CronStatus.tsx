export interface CronJob {
  id: string
  name: string
  enabled: boolean
  schedule: { kind: string; expr: string; tz: string }
  agentId?: string
  state: {
    nextRunAtMs?: number
    lastRunAtMs?: number
    lastRunStatus?: string
    lastDurationMs?: number
    consecutiveErrors: number
    lastError?: string
  }
}

function countdown(ms: number): string {
  const diff = ms - Date.now()
  if (diff <= 0) return '已到期'
  const min = Math.floor(diff / 60000)
  if (min < 60) return `${min}分钟后`
  const hr = Math.floor(min / 60)
  const remMin = min % 60
  if (hr < 24) return `${hr}h${remMin > 0 ? `${remMin}m` : ''}`
  return `${Math.floor(hr / 24)}天后`
}

export default function CronStatus({ jobs }: { jobs: CronJob[] }) {
  if (!jobs.length) return null

  const nextJob = jobs
    .filter(j => j.enabled && j.state.nextRunAtMs)
    .sort((a, b) => (a.state.nextRunAtMs || 0) - (b.state.nextRunAtMs || 0))[0]

  const errorCount = jobs.reduce((sum, j) => sum + (j.state.consecutiveErrors > 0 ? 1 : 0), 0)

  return (
    <div className="flex items-center gap-3 text-[11px]">
      {nextJob && (
        <div className="flex items-center gap-1 text-gray-400">
          <span className="text-gray-600">⏱</span>
          <span className="truncate max-w-[100px]">{nextJob.name}</span>
          <span className="text-blue-400 font-mono">{countdown(nextJob.state.nextRunAtMs!)}</span>
        </div>
      )}
      {errorCount > 0 && (
        <div className="flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
          <span className="text-red-400">{errorCount} 任务异常</span>
        </div>
      )}
    </div>
  )
}
