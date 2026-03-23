import { useEffect, useState } from 'react'

interface GatewayStatus {
  online: boolean
  defaultModel?: string
  providers?: string[]
}

export default function StatusBar() {
  const [status, setStatus] = useState<GatewayStatus | null>(null)

  const check = async () => {
    try {
      const res = await fetch('/api/gateway/status')
      setStatus(await res.json())
    } catch {
      setStatus({ online: false })
    }
  }

  useEffect(() => {
    check()
    const t = setInterval(check, 20000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="flex items-center gap-2 text-xs">
      <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${status?.online ? 'bg-green-400 animate-pulse' : status === null ? 'bg-gray-500' : 'bg-red-400'}`} />
      <span className={status?.online ? 'text-green-400' : status === null ? 'text-gray-500' : 'text-red-400'}>
        {status === null ? '检测中' : status.online ? '在线' : '离线'}
      </span>
      {status?.online && status.defaultModel && (
        <span className="text-gray-600 truncate max-w-[120px]">{status.defaultModel.split('/').pop()}</span>
      )}
    </div>
  )
}
