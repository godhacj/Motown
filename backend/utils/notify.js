/**
 * notify.js — send placement tokens by SMS or email.
 *
 * Which provider is used is set by environment variables:
 *   SMS_PROVIDER   = demo (default) | arkesel | hubtel
 *   EMAIL_PROVIDER = demo (default) | smtp
 *
 * DEMO MODE (the default) sends nothing. Each message is written to the
 * OutboxMessage collection with status 'simulated' so the admissions office
 * can see exactly what the student would get. The school has not yet decided
 * on an SMS gateway or email service, so the real providers below are
 * deliberately left as stubs that refuse to run until they are configured.
 *
 * Adding a provider: implement send({ to, body, subject }) → { id } (throw on
 * failure) and register it in SMS_PROVIDERS / EMAIL_PROVIDERS.
 */
const OutboxMessage = require('../models/OutboxMessage')

const SCHOOL = process.env.SCHOOL_NAME || 'Achimota School'
const APPLY_URL = process.env.APPLY_URL || `${(process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')}/student/prospect`

function notConfigured(name, vars) {
  return {
    configured: false,
    async send() { throw new Error(`${name} is not configured yet (needs ${vars.join(', ')})`) },
  }
}

const SMS_PROVIDERS = {
  demo:    { configured: true, demo: true },
  arkesel: notConfigured('Arkesel SMS', ['ARKESEL_API_KEY', 'SMS_SENDER_ID']),
  hubtel:  notConfigured('Hubtel SMS', ['HUBTEL_CLIENT_ID', 'HUBTEL_CLIENT_SECRET', 'SMS_SENDER_ID']),
}
const EMAIL_PROVIDERS = {
  demo: { configured: true, demo: true },
  smtp: notConfigured('SMTP email', ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM']),
}

const providerName = (channel) => String((channel === 'sms' ? process.env.SMS_PROVIDER : process.env.EMAIL_PROVIDER) || 'demo').toLowerCase()

function providerFor(channel) {
  const name = providerName(channel)
  const table = channel === 'sms' ? SMS_PROVIDERS : EMAIL_PROVIDERS
  return { name, ...(table[name] || notConfigured(`Unknown ${channel} provider "${name}"`, [])) }
}

function deliveryStatus() {
  return ['sms', 'email'].map((channel) => {
    const p = providerFor(channel)
    return { channel, provider: p.name, demo: !!p.demo, configured: !!p.configured }
  })
}

const firstName = (fullName) => {
  // Lists usually put the surname first in capitals; greet by the first
  // word that isn't all capitals, else the last word.
  const parts = String(fullName || '').trim().split(/\s+/)
  return parts.find((w) => w !== w.toUpperCase()) || parts[parts.length - 1] || 'Student'
}

function composeTokenMessage(channel, p) {
  const name = firstName(p.fullName)
  if (channel === 'sms') {
    return {
      // Kept to one SMS part (160 characters) with a typical URL.
      body: `${SCHOOL}: Congrats ${name}! Admission token: ${p.token.code} (index ${p.jhsIndex}). Apply at ${APPLY_URL}. Keep it private.`,
    }
  }
  return {
    subject: `${SCHOOL} admission token for ${p.fullName}`,
    body: [
      `Dear ${p.fullName},`,
      '',
      `Congratulations on your placement at ${SCHOOL}${p.programme ? ` to study ${p.programme}` : ''}${p.residence ? ` as a ${p.residence.toLowerCase()} student` : ''}.`,
      '',
      'To begin your online admission application you will need:',
      `  • Your JHS index number: ${p.jhsIndex}`,
      `  • Your admission token:  ${p.token.code}`,
      '',
      `Start your application here: ${APPLY_URL}`,
      '',
      'The token can only be used once and is tied to your name and index number. Please do not share it.',
      'If you did not expect this message, contact the admissions office.',
      '',
      `Admissions Office, ${SCHOOL}`,
    ].join('\n'),
  }
}

/**
 * Send the placement token over one channel. Always records the attempt in
 * the outbox. Returns { status: 'simulated'|'sent'|'failed', to, error? }.
 */
async function sendPlacementToken(channel, placement, sentBy) {
  const to = channel === 'sms' ? placement.phone : placement.email
  if (!to) return { status: 'failed', to: null, error: `No ${channel === 'sms' ? 'phone number' : 'email address'} on record` }
  if (!placement.token?.code) return { status: 'failed', to, error: 'No token generated yet' }

  const msg = composeTokenMessage(channel, placement)
  const provider = providerFor(channel)
  let status = 'simulated'
  let error
  if (!provider.demo) {
    try { await provider.send({ to, ...msg }); status = 'sent' } catch (err) { status = 'failed'; error = err.message }
  }
  await OutboxMessage.create({ channel, to, ...msg, provider: provider.name, status, error, placement: placement._id, sentBy })
  return { status, to, error }
}

module.exports = { sendPlacementToken, composeTokenMessage, deliveryStatus, APPLY_URL }
