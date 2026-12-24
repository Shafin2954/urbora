/**
 * API base resolution.
 *
 * Empty base = same origin, which in dev means the Vite proxy forwards /api to
 * FastAPI (see vite.config.js). VITE_API_BASE points the browser at a backend on
 * another host: the Netlify build uses it for the hosted API (netlify.toml).
 */
import { requestJson } from './http.js'

export const API_BASE = import.meta.env.VITE_API_BASE ?? ''

export const apiUrl = (path) => `${API_BASE}${path}`

/** JSON request to our API: times out, rejects non-JSON, throws ApiError (http.js). */
export const api = (path, options) => requestJson(apiUrl(path), options)

/** GET /api/health — used for the connection indicator. */
export const fetchHealth = (signal) => api('/api/health', { signal })
