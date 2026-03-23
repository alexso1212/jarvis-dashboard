interface EventStreamSession {
  send(chunk: string): boolean
  onClose(cleanup: () => void): void
}

const DEFAULT_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
}

export function createEventStreamResponse(
  setup: (session: EventStreamSession) => void,
  headers: Record<string, string> = {},
) {
  const cleanups = new Set<() => void>()
  let closed = false

  const close = () => {
    if (closed) return
    closed = true

    for (const cleanup of cleanups) {
      try {
        cleanup()
      } catch {}
    }

    cleanups.clear()
  }

  const stream = new ReadableStream<string>({
    start(controller) {
      setup({
        send(chunk) {
          if (closed) return false

          try {
            controller.enqueue(chunk)
            return true
          } catch {
            close()
            return false
          }
        },
        onClose(cleanup) {
          if (closed) {
            try {
              cleanup()
            } catch {}
            return
          }

          cleanups.add(cleanup)
        },
      })
    },
    cancel() {
      close()
    },
  })

  return new Response(stream, {
    headers: {
      ...DEFAULT_HEADERS,
      ...headers,
    },
  })
}
