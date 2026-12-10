// Random passwords for seeded accounts. Seed scripts used to hard-code
// passwords in the repository, so anyone with the code could sign in to a
// database seeded from it. Now each new account gets a random password,
// written only to the git-ignored seed-credentials.json.
const crypto = require('crypto')

const SETS = ['ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghjkmnpqrstuvwxyz', '23456789', '@#%+=!']
const ALL = SETS.join('')

function pick(chars) {
  return chars[crypto.randomInt(chars.length)]
}

function seedPassword(length = 14) {
  const out = SETS.map(pick) // one of each kind
  while (out.length < length) out.push(pick(ALL))
  for (let i = out.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]] }
  return out.join('')
}

// --reset-passwords: give existing seeded accounts new passwords too.
const RESET_PASSWORDS = process.argv.includes('--reset-passwords')

const UNCHANGED = '(unchanged: existing account; run with --reset-passwords to replace)'

module.exports = { seedPassword, RESET_PASSWORDS, UNCHANGED }
