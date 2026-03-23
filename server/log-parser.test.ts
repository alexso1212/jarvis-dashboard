import test from 'node:test'
import assert from 'node:assert/strict'

import { parseLogLine } from './log-parser.ts'

test('prefers the human-readable error text over subsystem metadata', () => {
  const line = JSON.stringify({
    '0': '{"subsystem":"agent/embedded"}',
    '1': 'embedded run agent end: runId=abc isError=true error=Your authentication token has been invalidated. Please try signing in again.',
    _meta: {
      name: '{"subsystem":"agent/embedded"}',
      logLevelName: 'WARN',
    },
    time: '2026-03-23T03:44:01.956+08:00',
  })

  const parsed = parseLogLine(line)

  assert.equal(parsed.tag, 'agent/embedded')
  assert.match(parsed.message, /authentication token has been invalidated/i)
})

test('falls back to the secondary text field when the first field is structured metadata', () => {
  const line = JSON.stringify({
    '0': '{"module":"cron","storePath":"/Users/alex/.openclaw/cron/jobs.json"}',
    '1': { nextAt: 1774228971034, delayMs: 60000, clamped: true },
    '2': 'cron: timer armed',
    _meta: {
      name: '{"module":"cron","storePath":"/Users/alex/.openclaw/cron/jobs.json"}',
      logLevelName: 'DEBUG',
    },
    time: '2026-03-23T03:44:10.183+08:00',
  })

  const parsed = parseLogLine(line)

  assert.equal(parsed.tag, 'cron')
  assert.equal(parsed.message, 'cron: timer armed')
})
