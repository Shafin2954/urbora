import { useState } from 'react'
import { api } from '../api/client.js'
import { errorText } from '../api/http.js'

export default function AlertPanel({ farmId, alerts, onAlerts }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState(null)
  const check = async () => {
    setBusy(true); setSaid(null)
    try {
      const { alerts: found = [], error } = await api(`/api/plan/${farmId}/check`, { method: 'POST' })
      if (error) { setSaid({ bad: true, text: 'প্ল্যান পরীক্ষা করা গেল না, তাই ঝুঁকি আছে কি না বলা যাচ্ছে না।' }); return }
      onAlerts(found)
      if (!found.length) setSaid({ text: 'পূর্বাভাসের দিনগুলোতে (সর্বোচ্চ 16 দিন) প্ল্যানের কোনো কাজে ভারী বৃষ্টির বাধা পাওয়া যায়নি।' })
    } catch (err) {
      setSaid({ bad: true, text: errorText(err) })
    } finally { setBusy(false) }
  }
  return <section className="alerts">
    <button className="secondary" onClick={check} disabled={busy}>{busy ? 'পরীক্ষা হচ্ছে…' : 'আমার প্ল্যান চেক করুন'}</button>
    {said && <p className={said.bad ? 'error' : 'muted'} role="status">{said.text}</p>}
    {alerts.map((alert) => <article className="alert-card" key={alert.alert_id}>
      <strong>{alert.task_date} · {alert.task}</strong>{/* The rain check's own text is English (backend/tools/plan_conflicts.py); say it in Bangla from its number. */}
      {alert.alert_id?.startsWith('rain-') && alert.provenance?.value != null
        ? <><p>পূর্বাভাস অনুযায়ী ওই দিন {alert.provenance.value} মিমি বৃষ্টি হতে পারে।</p><p>জমির পানি নামার পথ দেখে রাখুন, আর কাজটি পরের শুকনো দিনে করুন।</p></>
        : <><p>{alert.conflict}</p><p>{alert.suggestion}</p></>}
    </article>)}
  </section>
}
