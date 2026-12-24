import { useState } from 'react'
import BrandMark from './BrandMark.jsx'
import { BRAND_NAME_BN, BRAND_TAGLINE_BN } from '../branding.js'

// Supabase answers in English; these are the replies a farmer can act on.
const AUTH_ERRORS = [
  [/invalid login credentials/i, 'ইমেইল বা পাসওয়ার্ড মেলেনি।'],
  [/email not confirmed/i, 'ইমেইলটি এখনো নিশ্চিত করা হয়নি। ইমেইলে পাঠানো লিংকে চাপুন।'],
  [/already registered/i, 'এই ইমেইলে আগেই অ্যাকাউন্ট আছে। লগইন করুন।'],
  [/password/i, 'পাসওয়ার্ডটি নেওয়া গেল না। অন্তত ৬ অক্ষরের আরেকটু শক্ত পাসওয়ার্ড দিন।'],
  [/rate limit|too many/i, 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।'],
]
const authErrorText = (error) =>
  AUTH_ERRORS.find(([pattern]) => pattern.test(error?.message ?? ''))?.[1]
  ?? 'লগইন সেবার সাথে যোগাযোগ হচ্ছে না। একটু পরে আবার চেষ্টা করুন, বা অতিথি হিসেবে শুরু করুন।'

// Sign in / sign up for the web advisor. An account keeps the farmer's chats and land
// details across devices; "continue as guest" keeps them in this browser only.
export default function AuthScreen({ auth, onGuest }) {
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const { error: failure } = mode === 'signin' ? await auth.signIn(email, password) : await auth.signUp(email, password)
      if (failure) setError(authErrorText(failure))
      else if (mode === 'signup') setNotice('অ্যাকাউন্ট খোলা হয়েছে। ইমেইলে নিশ্চিতকরণ চাইলে সেটা দেখুন।')
    } catch (failure) {
      setError(authErrorText(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={submit}>
        <BrandMark size={64} />
        <h1>{BRAND_NAME_BN}</h1>
        <p className="auth-tag">{BRAND_TAGLINE_BN}</p>
        <p className="auth-lead">{mode === 'signin'
          ? 'লগইন করলে আপনার আলাপ আর জমির তথ্য মনে থাকে, যেকোনো ফোন বা কম্পিউটারে।'
          : 'একটা ইমেইল আর পাসওয়ার্ড দিলেই অ্যাকাউন্ট খুলে যাবে।'}</p>
        <label>ইমেইল<input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>পাসওয়ার্ড<input className="field" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength="6" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <button disabled={busy}>{mode === 'signin' ? 'লগইন' : 'অ্যাকাউন্ট খুলুন'}</button>
        <button type="button" className="text-button" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
          {mode === 'signin' ? 'নতুন? অ্যাকাউন্ট খুলুন' : 'আগেই অ্যাকাউন্ট আছে? লগইন'}
        </button>
        {onGuest && <>
          <div className="auth-or"><span>অথবা</span></div>
          <button type="button" className="secondary" onClick={onGuest}>অতিথি হিসেবে শুরু করুন</button>
        </>}
      </form>
    </main>
  )
}
