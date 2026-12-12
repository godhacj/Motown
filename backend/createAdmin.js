/**
 * createAdmin.js — make the first Management (headmaster) login on a fresh
 * database, and nothing else. Every other admin, in every portal, is then
 * added from the Management portal (Accounts → New account).
 *
 * Usage (from the backend folder, with MONGO_URI set in .env or the shell):
 *   npm run create-admin
 *   npm run create-admin -- --username headmaster --name "Headmaster"
 *   npm run create-admin -- --username headmaster --reset   (forgotten password)
 *
 * Prints a temporary password once. Signing in with it asks for a new one
 * straight away, so the temporary one can't be used for anything else.
 */
require('dotenv').config({ path: require('path').join(__dirname, '.env') })
const mongoose = require('mongoose')
const bcrypt = require('bcryptjs')
const { AdminUser } = require('./schema')
const { tempPassword } = require('./utils/password')

function args(argv) {
  const out = { username: 'headmaster', name: 'Headmaster', reset: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--reset') out.reset = true
    else if (a === '--username') out.username = String(argv[++i] || '').trim()
    else if (a === '--name') out.name = String(argv[++i] || '').trim()
    else if (a === '--help' || a === '-h') out.help = true
    else throw new Error(`Unknown option: ${a}`)
  }
  if (!out.help && !/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/.test(out.username)) {
    throw new Error('--username: 3–40 letters, numbers, dots, dashes or underscores')
  }
  return out
}

async function main() {
  const opt = args(process.argv.slice(2))
  if (opt.help) {
    console.log('Usage: node createAdmin.js [--username headmaster] [--name "Headmaster"] [--reset]')
    return
  }
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set (backend/.env or the shell)')
  await mongoose.connect(process.env.MONGO_URI)

  const password = tempPassword()
  const hashed = await bcrypt.hash(password, 10)
  const existing = await AdminUser.findOne({ username: opt.username })

  if (existing && !opt.reset) {
    throw new Error(`"${opt.username}" already exists. To give it a new temporary password, add --reset.`)
  }
  if (existing) {
    await AdminUser.updateOne({ _id: existing._id }, {
      $set: { password: hashed, mustChangePassword: true, status: 'active', portal: 'management' },
      $inc: { tokenVersion: 1 },
    })
  } else {
    await AdminUser.create({
      username: opt.username,
      password: hashed,
      portal: 'management',
      displayName: opt.name || opt.username,
      scope: {},
      status: 'active',
      mustChangePassword: true,
    })
  }
  const others = await AdminUser.countDocuments({ portal: 'management', status: 'active', username: { $ne: opt.username } })

  console.log('')
  console.log(existing ? 'Management login reset.' : 'Management login created.')
  console.log(`  Sign in at /login/admin`)
  console.log(`  Username:           ${opt.username}`)
  console.log(`  Temporary password: ${password}`)
  console.log('')
  console.log('This password is shown only now. At the first sign-in you choose your own.')
  console.log('Then add every other admin from the Management portal → New account.')
  if (others) console.log(`\nNote: ${others} other active Management login(s) already exist.`)
}

main()
  .catch((err) => { console.error(`\n${err.message}\n`); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
