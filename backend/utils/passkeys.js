/**
 * passkeys.js — "digital fingerprint" for students, done properly: a WebAuthn
 * passkey bound to the device's own fingerprint / face unlock. The server only
 * ever stores the public key.
 *
 * Challenges are not kept on the server: each step hands the browser a sealed,
 * short-lived state (auth.sealState) that it sends back with the response.
 *
 * Where the site runs:
 *   WEBAUTHN_ORIGIN — the frontend's origin(s), comma-separated
 *                     (default: CLIENT_ORIGIN, then http://localhost:5173)
 *   WEBAUTHN_RP_ID  — the domain passkeys belong to (default: the first
 *                     origin's hostname). Changing it orphans existing passkeys.
 */
const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} = require('@simplewebauthn/server')
const { sealState, openState } = require('../middleware/auth')

const RP_NAME = 'Achimota School'

function rp() {
  const origins = (process.env.WEBAUTHN_ORIGIN || process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean)
  const rpID = process.env.WEBAUTHN_RP_ID || new URL(origins[0]).hostname
  return { origins, rpID }
}

class PasskeyError extends Error {
  constructor(message) { super(message); this.name = 'PasskeyError'; this.status = 400 }
}

/** Options for creating a passkey, plus the sealed state to send back. */
async function registrationOptions({ userName, displayName, exclude = [] }) {
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp().rpID,
    userName: String(userName).slice(0, 64),
    userDisplayName: String(displayName || userName).slice(0, 64),
    attestationType: 'none',
    excludeCredentials: exclude.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: {
      authenticatorAttachment: 'platform', // this phone / laptop's own fingerprint or face unlock
      residentKey: 'required',             // so it can sign in without typing an ID
      userVerification: 'required',        // the fingerprint check itself
    },
  })
  return { options, state: sealState({ purpose: 'pk-reg', challenge: options.challenge }, 10 * 60) }
}

/** Checks the browser's answer; returns the passkey to store. */
async function verifyRegistration(response, state, label) {
  const st = openState(state, 'pk-reg')
  if (!st) throw new PasskeyError('That fingerprint request expired. Please try again.')
  const { origins, rpID } = rp()
  let result
  try {
    result = await verifyRegistrationResponse({
      response, expectedChallenge: st.challenge, expectedOrigin: origins, expectedRPID: rpID, requireUserVerification: true,
    })
  } catch (e) {
    throw new PasskeyError(`The fingerprint could not be verified (${e.message})`)
  }
  if (!result.verified || !result.registrationInfo) throw new PasskeyError('The fingerprint could not be verified')
  const { credential, credentialDeviceType, credentialBackedUp } = result.registrationInfo
  return {
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter || 0,
    transports: credential.transports || response?.response?.transports || [],
    deviceType: credentialDeviceType,
    backedUp: !!credentialBackedUp,
    label,
    createdAt: new Date(),
  }
}

/**
 * An applicant registers the passkey before their account exists, so the
 * verified passkey is handed back sealed and redeemed when they submit.
 */
const sealPasskey = (pk) => sealState({ purpose: 'pk-verified', pk }, 14 * 24 * 60 * 60)
function openPasskey(sealed) {
  const st = openState(sealed, 'pk-verified')
  if (!st) throw new PasskeyError('Your fingerprint registration has expired. Please register it again on the Biometric step.')
  return { ...st.pk, createdAt: new Date(st.pk.createdAt) }
}

/** Options for signing in with any of this site's passkeys. */
async function authenticationOptions() {
  const options = await generateAuthenticationOptions({ rpID: rp().rpID, userVerification: 'required' })
  return { options, state: sealState({ purpose: 'pk-auth', challenge: options.challenge }, 5 * 60) }
}

/** Verifies a sign-in against the stored passkey; returns its new counter. */
async function verifyAuthentication(response, state, passkey) {
  const st = openState(state, 'pk-auth')
  if (!st) throw new PasskeyError('That sign-in request expired. Please try again.')
  const { origins, rpID } = rp()
  let result
  try {
    result = await verifyAuthenticationResponse({
      response, expectedChallenge: st.challenge, expectedOrigin: origins, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: passkey.credentialId, publicKey: Buffer.from(passkey.publicKey, 'base64url'), counter: passkey.counter || 0, transports: passkey.transports },
    })
  } catch (e) {
    throw new PasskeyError(`Fingerprint sign-in failed (${e.message})`)
  }
  if (!result.verified) throw new PasskeyError('Fingerprint sign-in failed')
  return result.authenticationInfo.newCounter
}

/** What a student may see about their own passkeys (no keys). */
const publicPasskeys = (list = []) => list.map((p) => ({
  id: p.credentialId, label: p.label, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt, deviceType: p.deviceType, backedUp: p.backedUp,
}))

module.exports = {
  PasskeyError, registrationOptions, verifyRegistration, sealPasskey, openPasskey,
  authenticationOptions, verifyAuthentication, publicPasskeys,
}
