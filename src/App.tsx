import BehaviorTimeline from './components/BehaviorTimeline'
import LogDrawer from './components/LogDrawer'
import ModPanel from './components/ModPanel'
import AlertsPanel from './components/AlertsPanel'
import StatusBar from './components/StatusBar'
import HeroArea from './components/HeroArea'

export default function App() {
  return (
    <div className="h-screen flex flex-col bg-gray-950 text-gray-100 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-gray-900 border-b border-gray-800 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-sm">🌸</span>
          <span className="font-bold text-white text-sm">Jarvis</span>
          <span className="text-gray-600">· OpenClaw</span>
        </div>
        <StatusBar />
      </div>

      {/* Hero Area */}
      <HeroArea />

      {/* Main Content: 2 columns */}
      <div className="flex-1 grid grid-cols-[3fr_2fr] overflow-hidden">
        {/* 左列: 行为时间线 + 可折叠原始日志 */}
        <div className="border-r border-gray-800 flex flex-col overflow-hidden relative">
          <div className="flex-1 overflow-hidden">
            <BehaviorTimeline />
          </div>
          <LogDrawer />
        </div>

        {/* 右列: Mod 面板 + 告警 */}
        <div className="flex flex-col overflow-hidden">
          <div className="flex-1 overflow-hidden min-h-0">
            <ModPanel />
          </div>
          <div className="border-t border-gray-800 shrink-0 max-h-[30%] overflow-y-auto">
            <AlertsPanel />
          </div>
        </div>
      </div>
    </div>
  )
}
