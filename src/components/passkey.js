// "Digital fingerprint" for students: a passkey bound to this device's own
// fingerprint / face unlock (WebAuthn). Talks to /api/students/passkey/*.
import {
  startRegistration, startAuthentication,
  browserSupportsWebAuthn, platformAuthenticatorIsAvailable,
} from '@simplewebauthn/browser'
import API from '../config/api'

/** 'ready' | 'no-biometric' (no fingerprint/face unlock here) | 'unsupported' */
export async function passkeySupport() {
  if (!browserSupportsWebAuthn()) return 'unsupported'
  try { return (await platformAuthenticatorIsAvailable()) ? 'ready' : 'no-biometric' } catch { return 'no-biometric' }
}

async function post(path, body, headers = {}) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body || {}) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

/** The browser's own error, in words a student understands. */
export function passkeyMessage(err) {
  const n = err?.name
  if (n === 'NotAllowedError' || n === 'AbortError') return 'Fingerprint check was cancelled or timed out. Try again when you are ready.'
  if (n === 'InvalidStateError') return 'This device already has a fingerprint registered for this account.'
  if (n === 'SecurityError') return 'Fingerprint sign-in is not available on this web address.'
  return err?.message || 'Something went wrong with the fingerprint check.'
}

/** Applicant (no account yet) → sealed passkey to send with the application. */
export async function registerApplicantPasskey({ firstName, lastName }) {
  const { options, state } = await post('/api/students/passkey/register-options', { firstName, lastName })
  const response = await startRegistration({ optionsJSON: options })
  const { passkey } = await post('/api/students/passkey/register-verify', { response, state })
  return passkey
}

/** Signed-in student → adds a passkey to their account; returns the list. */
export async function registerAccountPasskey(studentId, label) {
  const { options, state } = await post(`/api/students/${encodeURIComponent(studentId)}/passkey/register-options`)
  const response = await startRegistration({ optionsJSON: options })
  const { passkeys } = await post(`/api/students/${encodeURIComponent(studentId)}/passkeys`, { response, state, label })
  return passkeys
}

/** Sign in with a passkey; returns the same payload as password sign-in. */
export async function signInWithPasskey() {
  const { options, state } = await post('/api/students/passkey/login-options')
  const response = await startAuthentication({ optionsJSON: options })
  return post('/api/students/passkey/login', { response, state })
}

/** A short name for this device, for the student's list of fingerprints. */
export function deviceLabel() {
  const ua = navigator.userAgent
  const os = /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Android/.test(ua) ? 'Android phone' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : /CrOS/.test(ua) ? 'Chromebook' : 'This device'
  return os
}
