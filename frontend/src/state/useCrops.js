import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'

const request = (path, token, options = {}) =>
  api(path, { ...options, headers: { Authorization: `Bearer ${token}` } })

export function useCrops(session) {
  const [crops, setCrops] = useState([])
  const [activeCropId, setActiveCropId] = useState(null)
  const [loading, setLoading] = useState(Boolean(session))
  const [error, setError] = useState(null)
  const token = session?.access_token

  const refresh = useCallback(async () => {
    if (!token) { setCrops([]); setActiveCropId(null); setLoading(false); return }
    setLoading(true)
    try {
      const next = await request('/api/crops', token)
      setCrops(next)
      setActiveCropId((current) => next.some((crop) => crop.id === current) ? current : next[0]?.id ?? null)
      setError(null)
    } catch (err) { setError(err) } finally { setLoading(false) }
  }, [token])

  useEffect(() => { refresh() }, [refresh])
  const create = useCallback(async () => {
    try {
      const crop = await request('/api/crops', token, { method: 'POST' })
      setCrops((old) => [crop, ...old]); setActiveCropId(crop.id); setError(null); return crop
    } catch (err) {
      setError(err)
      return null
    }
  }, [token])
  const update = useCallback(async (id, changes) => {
    const crop = await request(`/api/crops/${id}`, token, { method: 'PATCH', body: changes }) // throws: the form shows it
    setCrops((old) => old.map((item) => item.id === id ? crop : item)); return crop
  }, [token])
  const remove = useCallback(async (id) => {
    try {
      await request(`/api/crops/${id}`, token, { method: 'DELETE' })
      setError(null)
    } catch (err) { setError(err); return }
    setCrops((old) => old.filter((item) => item.id !== id)); setActiveCropId((current) => current === id ? null : current)
  }, [token])
  return { crops, activeCropId, setActiveCropId, activeCrop: crops.find((crop) => crop.id === activeCropId) ?? null, loading, error, refresh, create, update, remove }
}
