/**
 * The one JSON request helper, and the one place a failure gets its words.
 *
 * Kept free of import.meta.env so `node --test` can load it (frontend/tests/).
 *
 * Three things a bare fetch gets wrong for a farmer on this app:
 *   - it never gives up: a sleeping or stuck server means "loading" forever;
 *   - it says "Failed to fetch", in English, for every kind of outage;
 *   - it accepts any 200. An older backend answers an API path it does not know
 *     with the website's own HTML page, which used to parse to {} and crash the
 *     page that read a list out of it.
 */

// Long enough for the hosted server to wake from sleep, short enough that nobody
// watches a dead spinner for minutes.
export const REQUEST_TIMEOUT_MS = 30000

/** kind: offline | timeout | unavailable | server | rejected | cut | agent */
export class ApiError extends Error {
  constructor(kind, { status = 0, detail = '' } = {}) {
    super(detail || kind)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.detail = detail
  }
}

const isJson = (response) => (response.headers.get('content-type') ?? '').includes('json')

/** FastAPI's `detail` is a string for our own errors and a list for validation errors. */
function detailOf(body) {
  const detail = body?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((d) => `${(d.loc ?? []).slice(1).join('.')}: ${d.msg}`).join('; ')
  return ''
}

export async function requestJson(url, { method = 'GET', body, headers = {}, signal, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
  const cancel = () => controller.abort()
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel)
  try {
    const response = await fetch(url, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    if (response.status === 204) return null
    const data = isJson(response) ? await response.json() : undefined
    if (response.ok && data !== undefined) return data
    if (response.status >= 500) throw new ApiError('server', { status: response.status, detail: detailOf(data) || `HTTP ${response.status}` })
    if (data === undefined) throw new ApiError('unavailable', { status: response.status, detail: `HTTP ${response.status}, not JSON: ${url}` })
    throw new ApiError('rejected', { status: response.status, detail: detailOf(data) || `HTTP ${response.status}` })
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (timedOut) throw new ApiError('timeout', { detail: `no answer in ${timeoutMs / 1000}s: ${url}` })
    if (signal?.aborted) throw err // the caller cancelled; not a failure
    throw new ApiError('offline', { detail: String(err?.message ?? err) })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

const WORDS = {
  bn: {
    offline: 'সার্ভারের সাথে যোগাযোগ হচ্ছে না। ইন্টারনেট দেখে একটু পরে আবার চেষ্টা করুন।',
    timeout: 'সার্ভার সাড়া দিতে দেরি করছে। একটু পরে আবার চেষ্টা করুন।',
    unavailable: 'এই সেবাটি এখন সার্ভারে চালু নেই। পরে আবার চেষ্টা করুন।',
    server: 'সার্ভারে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।',
    rejected: 'তথ্যটি নেওয়া গেল না। যা লিখেছেন মিলিয়ে আবার চেষ্টা করুন।',
    cut: 'উত্তর মাঝপথে থেমে গেছে, এটা পুরো উত্তর নয়। আবার জিজ্ঞেস করুন।',
    agent: 'দুঃখিত, এখন উত্তর দিতে পারছি না। একটু পরে আবার চেষ্টা করুন।',
  },
  en: {
    offline: 'Cannot reach the server. Check your connection and try again in a little while.',
    timeout: 'The server is taking too long to answer. Please try again in a little while.',
    unavailable: 'This service is not running on the server right now. Please try again later.',
    server: 'Something went wrong on the server. Please try again in a little while.',
    rejected: 'That could not be accepted. Check what you entered and try again.',
    cut: 'The reply stopped part-way, so it is not the full answer. Please ask again.',
    agent: 'Sorry, I cannot answer right now. Please try again in a little while.',
  },
}

// The marketplace refuses things in English (backend/market/*.py); these are the refusals
// a farmer or shopkeeper can act on.
const REFUSALS_BN = [
  [/mobile number/i, () => 'ফোন নম্বরটি ঠিক নয়। ১১ সংখ্যার নম্বর দিন, যেমন 01812345678।'],
  [/only (\d+) packs in stock/i, (m) => `এত প্যাকেট মজুদ নেই, আছে ${m[1]} প্যাকেট।`],
  [/not open|no longer open/i, () => 'এটি আর খোলা নেই।'],
  [/cannot go from/i, () => 'অর্ডারের অবস্থা এর মধ্যে বদলে গেছে। পাতাটি আবার খুলে দেখুন।'],
  [/exceeds the listing/i, () => 'তালিকায় যত কেজি আছে, তার চেয়ে বেশি চাওয়া হয়েছে।'],
  [/district/i, () => 'জেলার নাম চেনা গেল না। তালিকা থেকে জেলা বেছে নিন।'],
]

export function errorText(err, language = 'bn') {
  const words = WORDS[language === 'en' ? 'en' : 'bn']
  if (err?.kind === 'rejected' && language !== 'en') {
    for (const [pattern, say] of REFUSALS_BN) {
      const match = String(err.detail).match(pattern)
      if (match) return say(match)
    }
  }
  return words[err?.kind] ?? words.agent
}
