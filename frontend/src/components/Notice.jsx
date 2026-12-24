import './notice.css'

/**
 * A plain message in Bangla with the same message in English under it. Used where a visitor
 * must understand regardless of the language setting: the server is down, or this is a demo.
 * `tone="demo"` is the standing demo label; the default is an outage or a problem.
 */
export default function Notice({ bn, en, tone = 'problem', onRetry, className = '' }) {
  return (
    <div className={`bi-notice bi-notice-${tone} ${className}`} role={tone === 'demo' ? 'note' : 'status'}>
      <p>{bn}</p>
      {en && <p lang="en" className="bi-notice-en">{en}</p>}
      {onRetry && <button type="button" className="secondary" onClick={onRetry}>আবার চেষ্টা করুন · Try again</button>}
    </div>
  )
}
