/**
 * payments.js — online payment for PTA Shop orders.
 *
 * PAYMENT_PROVIDER
 *   demo (default)  No money is taken. Checkout shows a practice payment
 *                   screen and saves the order as Pending; the PTA Office
 *                   confirms payment by hand in the Accounts portal.
 *   paystack        Real payments (Mobile Money and cards, in GH₵) through
 *                   Paystack. Needs PAYSTACK_SECRET_KEY from the school's
 *                   Paystack account (test keys start sk_test_).
 *
 * Paystack flow
 *   1. POST /api/orders saves the order (stock reserved, Pending) and starts
 *      a Paystack transaction for the server-worked total, using the order
 *      reference. The buyer is sent to Paystack's page.
 *   2. Paystack sends the buyer back to /pta-shop/checkout?reference=…; the page asks
 *      GET /api/orders/payment/:reference, which checks with Paystack.
 *   3. Paystack also calls POST /api/orders/payment/webhook (signed). Either
 *      one marks the order Paid; doing it twice changes nothing.
 *   An order is only marked Paid when Paystack reports success for exactly
 *   the order's total in GHS.
 */
const crypto = require('crypto')
const { Order } = require('../schema')

const provider = () => (process.env.PAYMENT_PROVIDER || 'demo').toLowerCase()
const secret = () => process.env.PAYSTACK_SECRET_KEY || ''
const baseUrl = () => (process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co').replace(/\/$/, '')
const clientOrigin = () => (process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')
const callbackUrl = () => process.env.PAYSTACK_CALLBACK_URL || `${clientOrigin()}/pta-shop/checkout`

const toPesewas = (cedis) => Math.round(Number(cedis) * 100)

function paymentConfig() {
  const p = provider()
  if (p === 'paystack' && secret()) return { provider: 'paystack', live: secret().startsWith('sk_live_') }
  if (p === 'paystack') console.warn('[payments] PAYMENT_PROVIDER=paystack but PAYSTACK_SECRET_KEY is not set; using demo')
  return { provider: 'demo', live: false }
}

async function paystack(method, path, body) {
  const res = await fetch(`${baseUrl()}${path}`, {
    method,
    headers: { Authorization: `Bearer ${secret()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.status === false) {
    throw Object.assign(new Error(data.message || `Paystack error ${res.status}`), { status: 502 })
  }
  return data.data
}

/** Start paying for a saved order. Returns { provider, authorizationUrl? }. */
async function startPayment(order) {
  const cfg = paymentConfig()
  if (cfg.provider !== 'paystack') {
    await Order.updateOne({ _id: order._id }, { $set: { 'payment.provider': 'demo' } })
    return { provider: 'demo' }
  }
  const data = await paystack('POST', '/transaction/initialize', {
    email: order.buyerEmail,
    amount: toPesewas(order.total),
    currency: 'GHS',
    reference: order.reference,
    callback_url: callbackUrl(),
    channels: ['mobile_money', 'card', 'bank_transfer'],
    metadata: { orderId: String(order._id), buyer: order.buyerName },
  })
  await Order.updateOne({ _id: order._id }, { $set: { 'payment.provider': 'paystack', 'payment.status': 'awaiting' } })
  return { provider: 'paystack', authorizationUrl: data.authorization_url }
}

/**
 * Apply what Paystack says about a transaction to its order.
 * tx: Paystack's transaction object ({ reference, status, amount, currency, channel, paid_at }).
 */
async function applyTransaction(tx) {
  const order = await Order.findOne({ reference: tx.reference })
  if (!order) return null
  if (order.paymentStatus === 'Paid') return order // already done

  if (tx.status === 'success') {
    if (tx.currency !== 'GHS' || Number(tx.amount) !== toPesewas(order.total)) {
      // Never accept a payment for a different amount than the order.
      await Order.updateOne({ _id: order._id }, { $set: { 'payment.lastError': `Paid ${tx.currency} ${tx.amount / 100}, expected GHS ${order.total}` } })
      console.error('[payments] amount mismatch on', order.reference)
      return Order.findById(order._id)
    }
    if (order.orderStatus === 'Cancelled') {
      // Paid after it was released: flag it for the PTA Office to refund or re-issue.
      await Order.updateOne({ _id: order._id }, { $set: { paymentStatus: 'Paid', 'payment.status': 'paid', 'payment.lastError': 'Paid after the order was cancelled: refund or re-issue it' } })
      return Order.findById(order._id)
    }
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: { $ne: 'Paid' } },
      { $set: {
        paymentStatus: 'Paid',
        orderStatus: order.orderStatus === 'Pending' ? 'Processing' : order.orderStatus,
        paymentMethod: tx.channel === 'card' ? 'Card' : tx.channel === 'bank_transfer' ? 'Bank Transfer' : 'Mobile Money',
        'payment.status': 'paid',
        'payment.channel': tx.channel,
        'payment.paidAt': tx.paid_at ? new Date(tx.paid_at) : new Date(),
        'payment.amount': Number(tx.amount) / 100,
      }, $unset: { 'payment.lastError': 1 } },
      { new: true },
    )
    return updated || Order.findById(order._id)
  }
  if (tx.status === 'failed' || tx.status === 'abandoned' || tx.status === 'reversed') {
    await Order.updateOne({ _id: order._id, paymentStatus: 'Pending' }, { $set: { 'payment.status': tx.status === 'failed' ? 'failed' : 'abandoned', 'payment.lastError': tx.gateway_response || tx.status } })
  }
  return Order.findById(order._id)
}

/** Ask Paystack about a reference and update the order. */
async function verifyPayment(reference) {
  if (paymentConfig().provider !== 'paystack') return Order.findOne({ reference })
  const tx = await paystack('GET', `/transaction/verify/${encodeURIComponent(reference)}`)
  return applyTransaction(tx)
}

/** Paystack signs webhooks with HMAC-SHA512 of the raw body using the secret key. */
function webhookSignatureValid(rawBody, signature) {
  if (!secret() || !rawBody || typeof signature !== 'string') return false
  const expected = crypto.createHmac('sha512', secret()).update(rawBody).digest('hex')
  return expected.length === signature.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
}

module.exports = { paymentConfig, startPayment, verifyPayment, applyTransaction, webhookSignatureValid, toPesewas }
