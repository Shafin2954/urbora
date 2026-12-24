import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient.js'

export function useAuth() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!supabase) { setLoading(false); return undefined }
    // An unreachable login service must not hold the whole advisor on "loading": show the
    // sign-in screen (with its guest button) and let onAuthStateChange catch up if it recovers.
    const giveUp = setTimeout(() => setLoading(false), 8000)
    supabase.auth.getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => {})
      .finally(() => { clearTimeout(giveUp); setLoading(false) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => { clearTimeout(giveUp); subscription.unsubscribe() }
  }, [])

  return {
    user: session?.user ?? null,
    session,
    loading,
    configured: Boolean(supabase),
    signIn: (email, password) => supabase.auth.signInWithPassword({ email, password }),
    signUp: (email, password) => supabase.auth.signUp({ email, password }),
    signOut: () => supabase.auth.signOut(),
  }
}
