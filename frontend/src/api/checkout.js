/**
 * Checkout API (bdapps CaaS, docs/product/PRD.md §8 Tier2.1).
 *
 * Two calls, in this order, always:
 *   POST /api/checkout/quote  — prices the basket, charges nothing, returns the
 *                               Bangla confirmation prompt and the balance
 *   POST /api/checkout        — charges, and is refused (409) unless that quote
 *                               was registered first
 *
 * The confirmation gate is enforced on the server, so this order is not a
 * convention the UI could get away with breaking — see backend/payments/
 * service.py. The UI's job is to make the confirmation *legible*, not to be
 * the thing that prevents an unwanted charge.
 */
import { api } from './client.js'

/** GET /api/checkout/mode — live or simulator. Never assumed by the client. */
export const fetchCheckoutMode = (signal) => api('/api/checkout/mode', { signal })

export const requestQuote = (body, signal) =>
  api('/api/checkout/quote', { method: 'POST', body, signal })

export const chargeConfirmed = (body, signal) => api('/api/checkout', { method: 'POST', body, signal })
