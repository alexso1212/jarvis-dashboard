export interface LogEntry {
  time: string
  level: string
  tag: string
  message: string
}

function tryParseJsonString(value: string) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function extractLabel(value: unknown) {
  if (!value || typeof value !== 'object') return ''

  const record = value as Record<string, unknown>
  if (typeof record.subsystem === 'string' && record.subsystem.trim()) return record.subsystem.trim()
  if (typeof record.module === 'string' && record.module.trim()) return record.module.trim()
  return ''
}

function normalizeTag(raw: unknown) {
  if (typeof raw === 'string') {
    const parsed = tryParseJsonString(raw)
    const structuredLabel = extractLabel(parsed)
    if (structuredLabel) return structuredLabel
    return raw.replace(/[{}"]/g, '').trim()
  }

  const structuredLabel = extractLabel(raw)
  return structuredLabel || 'openclaw'
}

function isMetadataOnlyString(value: string) {
  const parsed = tryParseJsonString(value)
  return Boolean(extractLabel(parsed))
}

function stringifyValue(value: unknown) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function pickMessage(record: Record<string, unknown>) {
  const preferred = [
    record.message,
    record.msg,
    record['1'],
    record['2'],
    record['0'],
  ]

  for (const candidate of preferred) {
    if (typeof candidate !== 'string') continue
    if (isMetadataOnlyString(candidate)) continue
    return candidate
  }

  for (const candidate of preferred) {
    if (candidate === undefined || candidate === null) continue
    return stringifyValue(candidate)
  }

  return JSON.stringify(record)
}

export function parseLogLine(line: string): LogEntry {
  try {
    const record = JSON.parse(line)
    const meta = record._meta || {}
    const tag = normalizeTag(meta.name || record['0'])

    return {
      time: record.time || meta.date || new Date().toISOString(),
      level: meta.logLevelName || 'INFO',
      tag: tag === 'openclaw' ? '' : tag,
      message: pickMessage(record),
    }
  } catch {
    return { time: new Date().toISOString(), level: 'RAW', tag: '', message: line }
  }
}
