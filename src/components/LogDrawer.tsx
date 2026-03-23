import { useState } from 'react'
import LogViewer from './LogViewer'

export default function LogDrawer() {
  const [open, setOpen] = useState(false)

  return (
    <div className={`border-t border-gray-800 bg-gray-950 transition-all ${open ? 'h-[40%]' : 'h-7'} shrink-0 flex flex-col`}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between px-3 py-1 text-[10px] text-gray-500 hover:text-gray-300 bg-gray-900/50 shrink-0"
      >
        <span>{open ? '▼' : '▲'} 原始日志</span>
        <span className="text-gray-700">实时流</span>
      </button>
      {open && (
        <div className="flex-1 overflow-hidden">
          <LogViewer />
        </div>
      )}
    </div>
  )
}
