// Web crop-problem check: backend/api/triage.py (the keypad menu's deterministic table).
import { api } from './client.js'

export const triageOptions = () => api('/api/triage/options')
export const triageCheck = (answers) => api('/api/triage/check', { method: 'POST', body: answers })
