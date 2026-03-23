import { useEffect, useState } from 'react'

interface Skill {
  id: string
  name: string
  type: 'workspace' | 'builtin'
  enabled: boolean
  version?: string
}

export default function SkillsPanel() {
  const [skills, setSkills] = useState<Skill[]>([])
  const [loading, setLoading] = useState(true)
  const [toggling, setToggling] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  const load = async () => {
    setLoading(true)
    try { setSkills(await (await fetch('/api/skills')).json()) } catch {}
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  const toggle = async (skill: Skill) => {
    const newEnabled = !skill.enabled
    setToggling(skill.id)
    try {
      const res = await fetch(`/api/skills/${skill.id}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: skill.type, enabled: newEnabled }),
      })
      const data = await res.json()
      if (data.ok) {
        setSkills(prev => prev.map(s => s.id === skill.id ? { ...s, enabled: newEnabled } : s))
        setNotice(`${skill.name} 已${newEnabled ? '启用' : '禁用'}，重启 OpenClaw 生效`)
        setTimeout(() => setNotice(''), 3000)
      }
    } catch {}
    setToggling(null)
  }

  const workspace = skills.filter(s => s.type === 'workspace')
  const builtin = skills.filter(s => s.type === 'builtin')

  const Section = ({ items, title }: { items: Skill[], title: string }) => (
    <div className="mb-3">
      <div className="text-[10px] font-semibold text-gray-600 uppercase tracking-wider px-1 mb-1">{title}</div>
      {items.map(skill => (
        <div
          key={skill.id}
          className={`flex items-center justify-between px-2 py-1.5 rounded mb-0.5 transition-colors ${
            skill.enabled ? 'bg-gray-900' : 'bg-gray-950 opacity-50'
          }`}
        >
          <div className="min-w-0">
            <span className="text-gray-200 truncate">{skill.name}</span>
            {skill.version && <span className="text-gray-700 ml-1.5">v{skill.version}</span>}
          </div>
          <button
            onClick={() => toggle(skill)}
            disabled={toggling === skill.id}
            className={`ml-3 shrink-0 relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
              skill.enabled ? 'bg-blue-600' : 'bg-gray-700'
            } ${toggling === skill.id ? 'opacity-50' : ''}`}
          >
            <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
              skill.enabled ? 'translate-x-3.5' : 'translate-x-0.5'
            }`} />
          </button>
        </div>
      ))}
    </div>
  )

  return (
    <div className="h-full overflow-y-auto p-2">
      {notice && (
        <div className="mb-2 px-2 py-1.5 bg-blue-950 border border-blue-800 rounded text-blue-300 text-[11px]">
          {notice}
        </div>
      )}
      {loading ? (
        <div className="text-gray-600 p-2">加载中…</div>
      ) : (
        <>
          <Section items={workspace} title={`Workspace (${workspace.length})`} />
          <Section items={builtin} title={`Built-in (${builtin.length})`} />
        </>
      )}
    </div>
  )
}
