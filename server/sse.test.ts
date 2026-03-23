import test from 'node:test'
import assert from 'node:assert/strict'

import { createEventStreamResponse } from './sse.ts'

test('canceling the log stream cleans up timers and stops new writes', async () => {
  let cleanupCalls = 0
  let tickCount = 0

  const response = createEventStreamResponse(({ send, onClose }) => {
    const interval = setInterval(() => {
      tickCount += 1
      send(`data: ${tickCount}\n\n`)
    }, 5)

    onClose(() => {
      cleanupCalls += 1
      clearInterval(interval)
    })
  })

  const reader = response.body?.getReader()
  assert.ok(reader, 'response should expose a readable body')

  const firstChunk = await reader.read()
  assert.equal(firstChunk.done, false)

  await reader.cancel()
  await new Promise(resolve => setTimeout(resolve, 25))

  const tickSnapshot = tickCount
  await new Promise(resolve => setTimeout(resolve, 25))

  assert.equal(cleanupCalls, 1)
  assert.equal(tickCount, tickSnapshot)
})
