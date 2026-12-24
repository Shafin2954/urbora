// How the web app behaves when the backend is old, asleep, down or half-way through a reply.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { ApiError, errorText, requestJson } from '../src/api/http.js'
import { streamSSE } from '../src/api/sse.js'

let server
let base
const event = (e) => `data: ${JSON.stringify(e)}\n\n`
const sse = (res) => res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })

const routes = {
  '/ok': (res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"crops":[1]}') },
  '/website': (res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>site</html>') },
  '/not-live': (res) => { res.writeHead(404, { 'content-type': 'text/html' }); res.end("This app isn't live yet") },
  '/crash': (res) => { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('Internal Server Error') },
  '/refused': (res) => { res.writeHead(422, { 'content-type': 'application/json' }); res.end('{"detail":"only 3 packs in stock"}') },
  '/invalid': (res) => { res.writeHead(422, { 'content-type': 'application/json' }); res.end('{"detail":[{"loc":["body","packs"],"msg":"too small"}]}') },
  '/asleep': () => {},
  '/chat': (res) => { sse(res); res.end(event({ type: 'token', text: 'হ্যালো' }) + event({ type: 'done' })) },
  '/chat-cut': (res) => { sse(res); res.end(event({ type: 'token', text: 'ইউরিয়া দেবেন' })) },
  '/chat-silent': (res) => { sse(res); res.write(event({ type: 'token', text: 'ইউরিয়া' })) },
  '/chat-heartbeat': (res) => {
    sse(res)
    let n = 0
    const id = setInterval(() => {
      if (++n < 6) return res.write(': heartbeat\n\n')
      clearInterval(id)
      return res.end(event({ type: 'done' }))
    }, 40)
  },
}

before(async () => {
  server = createServer((req, res) => routes[req.url](res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => { server.closeAllConnections(); server.close() })

const kind = (k) => (err) => err instanceof ApiError && err.kind === k

test('JSON comes back as data', async () => {
  assert.deepEqual(await requestJson(`${base}/ok`), { crops: [1] })
})

test('an old backend answering with the website is a failure, not empty data', async () => {
  await assert.rejects(requestJson(`${base}/website`), kind('unavailable'))
  await assert.rejects(requestJson(`${base}/not-live`), kind('unavailable'))
})

test('a server that never answers stops loading', async () => {
  await assert.rejects(requestJson(`${base}/asleep`, { timeoutMs: 80 }), kind('timeout'))
})

test('a server that is not there, or crashes, is told apart', async () => {
  await assert.rejects(requestJson('http://127.0.0.1:1/x'), kind('offline'))
  await assert.rejects(requestJson(`${base}/crash`), kind('server'))
})

test('a cancelled request is not reported as an outage', async () => {
  const controller = new AbortController()
  const pending = requestJson(`${base}/asleep`, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, (err) => !(err instanceof ApiError) && err.name === 'AbortError')
})

test('refusals keep their reason and read as Bangla', async () => {
  const err = await requestJson(`${base}/refused`).catch((e) => e)
  assert.equal(err.kind, 'rejected')
  assert.equal(errorText(err), 'এত প্যাকেট মজুদ নেই, আছে 3 প্যাকেট।')
  const invalid = await requestJson(`${base}/invalid`).catch((e) => e)
  assert.equal(invalid.detail, 'packs: too small')
})

test('no failure is ever shown to a Bangla reader in English', () => {
  for (const k of ['offline', 'timeout', 'unavailable', 'server', 'rejected', 'cut', 'agent', 'something-new']) {
    assert.match(errorText(new ApiError(k, { detail: 'Failed to fetch' })), /^[^A-Za-z]+$/)
    assert.match(errorText(new ApiError(k), 'en'), /^[ -~]+$/)
  }
  assert.match(errorText(new TypeError('Failed to fetch')), /^[^A-Za-z]+$/)
})

test('a complete chat reply resolves', async () => {
  const seen = []
  await streamSSE(`${base}/chat`, { body: {}, onEvent: (e) => seen.push(e.type) })
  assert.deepEqual(seen, ['token', 'done'])
})

test('a reply that stops part-way is reported as cut off', async () => {
  const onEvent = () => {}
  await assert.rejects(streamSSE(`${base}/chat-cut`, { body: {}, onEvent }), kind('cut'))
  await assert.rejects(streamSSE(`${base}/chat-silent`, { body: {}, onEvent, stallMs: 80 }), kind('cut'))
})

test('heartbeats keep a slow reply alive', async () => {
  await streamSSE(`${base}/chat-heartbeat`, { body: {}, onEvent: () => {}, stallMs: 150 })
})

test('chat against a sleeping or old backend ends with a reason', async () => {
  const onEvent = () => {}
  await assert.rejects(streamSSE(`${base}/asleep`, { body: {}, onEvent, firstByteMs: 80 }), kind('timeout'))
  await assert.rejects(streamSSE(`${base}/website`, { body: {}, onEvent }), kind('unavailable'))
})
