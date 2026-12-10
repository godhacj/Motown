// The application ticket from POST /api/admissions/verify, kept for this
// browser tab only so a page reload doesn't send the student back to the gate.
export const TICKET_KEY = 'achApplicationTicket'

export function readTicket() {
  try { return sessionStorage.getItem(TICKET_KEY) } catch { return null }
}

export function saveTicket(t) {
  try { if (t) sessionStorage.setItem(TICKET_KEY, t); else sessionStorage.removeItem(TICKET_KEY) } catch { /* private mode */ }
}
