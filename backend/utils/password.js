/**
 * password.js — shared rules for passwords, office resets and the
 * "choose a new password" step after a reset.
 *
 * When an office resets someone's password it gets a temporary one and
 * `mustChangePassword` is set. Signing in with it then returns no session,
 * only a short-lived change ticket; the session comes once a new password is
 * set through POST /api/password/set. So a temporary password can't be used
 * for anything but choosing a real one.
 */
const crypto = require('crypto')
const { signTicket } = require('../middleware/auth')

const MIN_PASSWORD = 8
const TICKET_PURPOSE = 'pwchange'
const TICKET_TTL = 15 * 60 // seconds

// No look-alike characters (0/o, 1/l/i), so it can be read out or written down.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

function tempPassword() {
  const bytes = crypto.randomBytes(10)
  let s = ''
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length]
  return `${s.slice(0, 5)}-${s.slice(5)}`
}

// Returns an error message, or null when the new password is acceptable.
function checkNewPassword(newPassword, currentPassword) {
  const pw = String(newPassword || '')
  if (pw.length < MIN_PASSWORD) return `New password must be at least ${MIN_PASSWORD} characters`
  if (pw.length > 200) return 'New password is too long'
  if (currentPassword != null && pw === String(currentPassword)) return 'Choose a password different from the current one'
  return null
}

// kind: 'student' | 'teacher' | 'admin'
function changeTicket(kind, doc) {
  return signTicket(TICKET_PURPOSE, { k: kind, id: String(doc._id), v: doc.tokenVersion || 0 }, TICKET_TTL)
}

// What a login route sends instead of a session when a change is required.
function mustChangeResponse(kind, doc) {
  return {
    mustChangePassword: true,
    changeTicket: changeTicket(kind, doc),
    username: doc.username,
    message: 'Your password was reset. Choose a new password to continue.',
  }
}

// Office reset: give the account a temporary password, sign it out
// everywhere, and require a new password at the next sign-in.
// Returns { doc, password } (password shown once to the office), or null.
async function resetToTemporary(Model, id) {
  const bcrypt = require('bcryptjs')
  const password = tempPassword()
  const doc = await Model.findByIdAndUpdate(
    id,
    {
      $set: { password: await bcrypt.hash(password, 10), mustChangePassword: true },
      $unset: { passwordResetRequestedAt: 1 },
      $inc: { tokenVersion: 1 },
    },
    { new: true },
  ).select('-password').lean()
  return doc ? { doc, password } : null
}

module.exports = { resetToTemporary, MIN_PASSWORD, TICKET_PURPOSE, tempPassword, checkNewPassword, changeTicket, mustChangeResponse }
