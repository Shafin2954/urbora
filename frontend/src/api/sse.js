/**
 * SSE client over fetch.
 *
 * Why not EventSource: EventSource can only issue GET requests, and the real
 * contract (docs/archive/hackathon/PLAN.md §2) is `POST /api/chat {session_id, farm_id, message}`
 * -> SSE. Building on EventSource would mean throwing the client away the day
 * /api/chat lands. So the transport is fetch + a streaming body reader from
 * hour zero, and the hello-world endpoint exercises exactly the path the agent
 * will use.
 *
 * The parser follows the SSE framing rules that actually matter to us:
 *   - frames are separated by a blank line
 *   - lines starting with ':' are comments (our keep-alive heartbeat)
 *   - multiple `data:` lines in one frame concatenate with '\n'
 *   - a single leading space after 'data:' is stripped
 * Every payload we send is one JSON object with a `type` field (see
 * backend/api/sse.py for the matching decision on the server side).
 */

import { ApiError } from './http.js'

// The server sends a heartbeat comment every 15 s (SSE_HEARTBEAT_SECONDS), so a longer
// silence means the connection is dead, not that the advisor is thinking.
export const FIRST_BYTE_TIMEOUT_MS = 60000
export const STALL_TIMEOUT_MS = 50000

/** Split one raw frame into its payload string, or null if it carries no data. */
function parseFrame(frame) {
  const dataLines = []
  for (const line of frame.split('\n')) {
    if (line === '' || line.startsWith(':')) continue // heartbeat / comment
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    if (field !== 'data') continue // we don't use event:/id:/retry:
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    dataLines.push(value)
  }
  return dataLines.length ? dataLines.join('\n') : null
}

/**
 * Open an SSE stream and invoke onEvent for each decoded event object.
 *
 * @param {string} url
 * @param {object}   opts
 * @param {string}   [opts.method='POST']
 * @param {object}   [opts.body]     JSON-serialised request body
 * @param {AbortSignal} [opts.signal] abort to cancel the stream
 * @param {(event: object) => void} opts.onEvent
 * @returns {Promise<void>} resolves when the server finishes the turn. Throws ApiError if
 *   it cannot be reached, goes silent, or closes before its `done` event (a cut-off reply
 *   must never pass for a whole one: half a dose instruction is worse than none).
 */
export async function streamSSE(url, {
  method = 'POST', body, signal, onEvent,
  firstByteMs = FIRST_BYTE_TIMEOUT_MS, stallMs = STALL_TIMEOUT_MS,
}) {
  const controller = new AbortController()
  let timedOut = false
  let timer
  const watch = (ms) => {
    clearTimeout(timer)
    timer = setTimeout(() => { timedOut = true; controller.abort() }, ms)
  }
  const cancel = () => controller.abort()
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel)

  let started = false
  try {
    watch(firstByteMs)
    const response = await fetch(url, {
      method,
      headers: {
        Accept: 'text/event-stream',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new ApiError(response.status >= 500 ? 'server' : response.status === 404 ? 'unavailable' : 'rejected',
        { status: response.status, detail: `${method} ${url} -> HTTP ${response.status}` })
    }
    if (!response.body || !(response.headers.get('content-type') ?? '').includes('event-stream')) {
      throw new ApiError('unavailable', { status: response.status, detail: `${url} did not answer with an event stream` })
    }
    const finished = await readEvents(response.body.getReader(), (event) => {
      started = true
      onEvent(event)
    }, () => watch(stallMs))
    if (!finished) throw new ApiError('cut', { detail: 'stream closed before its done event' })
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (signal?.aborted && !timedOut) throw err // the caller cancelled
    // Once text is on screen, any loss of connection is "the reply was cut off".
    if (started) throw new ApiError('cut', { detail: timedOut ? 'stream went silent' : String(err?.message ?? err) })
    throw new ApiError(timedOut ? 'timeout' : 'offline', { detail: String(err?.message ?? err) })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

/** Decode frames until the stream closes. True if the turn's `done` event arrived. */
async function readEvents(reader, onEvent, onBytes) {
  let finished = false
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      onBytes()

      // stream:true keeps multi-byte characters intact across chunk
      // boundaries — Bangla is 3 bytes per character in UTF-8 and *will*
      // straddle a chunk eventually.
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')

      let split
      while ((split = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, split)
        buffer = buffer.slice(split + 2)
        const payload = parseFrame(frame)
        if (payload === null) continue
        let event
        try {
          event = JSON.parse(payload)
        } catch {
          // A malformed frame must not kill a live plan mid-stream.
          event = { type: 'error', message: `Unparseable SSE payload: ${payload}` }
        }
        if (event.type === 'done') finished = true
        onEvent(event)
      }
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  return finished
}
