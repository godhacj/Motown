const express = require('express')
const crypto = require('crypto')
const mongoose = require('mongoose')
const { Order, Product } = require('../schema')
const { requireAdminPortal } = require('../middleware/adminAuth')
const { rateLimit } = require('../middleware/auth')
const { updateOrder } = require('../utils/orders')
const { paymentConfig, startPayment, verifyPayment, applyTransaction, webhookSignatureValid } = require('../utils/payments')
const accountsOnly = requireAdminPortal('accounts')
const checkoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, name: 'checkout' })
const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, name: 'payment-verify' })
const router  = express.Router()

// Delivery choices offered at checkout. Fees live here, not in the browser.
const DELIVERY_OPTIONS = { school: 0, standard: 15, express: 35 }
// Without an online gateway the buyer says how they will pay, and the PTA
// accounts office collects it. With Paystack the method is Paystack's choice.
const OFFLINE_METHODS = ['Mobile Money', 'Cash', 'Bank Transfer']
const MAX_LINES = 30
const MAX_QTY = 50
const round2 = (n) => Math.round(n * 100) / 100
const fail = (status, message) => Object.assign(new Error(message), { status })

function orderReference() {
  return `ACH-${crypto.randomBytes(5).toString('hex').toUpperCase()}`
}

/**
 * POST /api/orders — place a shop order.
 * Body: { buyerName, buyerEmail, buyerPhone, deliveryNote, deliveryMethod,
 *         deliveryAddress, paymentMethod, items: [{ productId, qty }] }
 * Prices, subtotals, the delivery fee and the total are all worked out
 * here from the product catalogue; anything the client sends for them is
 * ignored. Stock is reserved as the order is placed. Payment starts as
 * Pending. With PAYMENT_PROVIDER=paystack the answer carries
 * payment.authorizationUrl to send the buyer to; it is marked Paid only once
 * Paystack confirms it (see utils/payments.js). In demo mode only the
 * Accounts portal can mark it paid.
 */
router.post('/', checkoutLimiter, async (req, res) => {
  const reserved = []
  try {
    const b = req.body || {}
    const buyerName = String(b.buyerName || '').trim()
    const buyerEmail = String(b.buyerEmail || '').trim().toLowerCase()
    if (!buyerName) throw fail(400, 'Your name is required')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(buyerEmail)) throw fail(400, 'A valid email address is required')
    const buyerPhone = String(b.buyerPhone || '').replace(/\s/g, '')
    if (!/^0\d{9}$/.test(buyerPhone)) throw fail(400, 'A valid Ghana phone number is required')
    const online = paymentConfig().provider === 'paystack'
    const paymentMethod = online ? undefined : (OFFLINE_METHODS.includes(b.paymentMethod) ? b.paymentMethod : null)
    if (paymentMethod === null) throw fail(400, 'Choose Mobile Money, Cash or Bank Transfer')
    const deliveryMethod = b.deliveryMethod in DELIVERY_OPTIONS ? b.deliveryMethod : 'school'
    if (deliveryMethod !== 'school' && !String(b.deliveryAddress || '').trim()) throw fail(400, 'A delivery address is required')

    const lines = Array.isArray(b.items) ? b.items : []
    if (!lines.length) throw fail(400, 'Your cart is empty')
    if (lines.length > MAX_LINES) throw fail(400, 'Too many different items in one order')
    const qtyById = new Map()
    for (const l of lines) {
      const qty = Number(l.qty)
      if (!mongoose.isValidObjectId(l.productId)) throw fail(400, 'One of the items is no longer in the shop. Please refresh the shop and try again.')
      if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw fail(400, `Quantities must be between 1 and ${MAX_QTY}`)
      qtyById.set(String(l.productId), (qtyById.get(String(l.productId)) || 0) + qty)
    }

    const products = await Product.find({ _id: { $in: [...qtyById.keys()] }, isAvailable: true }).select('name price stock').lean()
    if (products.length !== qtyById.size) throw fail(400, 'One of the items is no longer available. Please refresh the shop and try again.')

    // Reserve stock item by item; undo on the first shortage.
    for (const p of products) {
      const qty = qtyById.get(String(p._id))
      const ok = await Product.updateOne({ _id: p._id, stock: { $gte: qty } }, { $inc: { stock: -qty } })
      if (!ok.modifiedCount) throw fail(409, `Sorry, only ${p.stock} ${p.name} left in stock`)
      reserved.push([p._id, qty])
    }

    const items = products.map((p) => {
      const qty = qtyById.get(String(p._id))
      return { productId: p._id, productName: p.name, qty, unitPrice: p.price, subtotal: round2(p.price * qty) }
    })
    const deliveryFee = DELIVERY_OPTIONS[deliveryMethod]
    const total = round2(items.reduce((n, i) => n + i.subtotal, 0) + deliveryFee)

    const order = await Order.create({
      buyerName, buyerEmail,
      buyerPhone,
      deliveryNote: String(b.deliveryNote || '').slice(0, 1000) || undefined,
      deliveryMethod, deliveryFee,
      deliveryAddress: deliveryMethod === 'school' ? undefined : String(b.deliveryAddress).slice(0, 500),
      items, total,
      paymentMethod,
      paymentStatus: 'Pending',
      reference: orderReference(),
    })
    reserved.length = 0 // the order owns the stock now

    let payment
    try {
      payment = await startPayment(order)
    } catch (err) {
      // Couldn't reach the payment provider: release the order rather than hold stock for nobody.
      console.error('[payments] could not start payment', err.message)
      await updateOrder(order._id, { orderStatus: 'Cancelled' }).catch(() => {})
      throw Object.assign(new Error('Online payment is not available right now. Nothing was charged; please try again shortly.'), { status: 502 })
    }
    res.status(201).json({ _id: order._id, reference: order.reference, items: order.items, deliveryMethod, deliveryFee, total, paymentMethod, paymentStatus: order.paymentStatus, payment })
  } catch (err) {
    for (const [id, qty] of reserved) await Product.updateOne({ _id: id }, { $inc: { stock: qty } }).catch(() => {})
    if (err.status) return res.status(err.status).json({ error: err.message })
    if (err.name === 'ValidationError') return res.status(400).json({ error: err.message })
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

// GET /api/orders/payment-config — which checkout the shop should show.
router.get('/payment-config', (req, res) => res.json(paymentConfig()))

// POST /api/orders/payment/webhook — Paystack's signed notification.
// Needs the raw body (kept by express.json's verify hook in index.js).
router.post('/payment/webhook', async (req, res) => {
  if (!webhookSignatureValid(req.rawBody, req.get('x-paystack-signature'))) return res.status(401).end()
  try {
    const { event, data } = req.body || {}
    if (event?.startsWith('charge.') && data?.reference) await applyTransaction(data)
    res.sendStatus(200)
  } catch (err) {
    console.error('[payments] webhook failed', err.message)
    res.sendStatus(500) // Paystack retries
  }
})

// GET /api/orders/payment/:reference — the buyer's page asks after returning
// from Paystack. Shows only what the buyer already knows about their order.
router.get('/payment/:reference', verifyLimiter, async (req, res) => {
  try {
    const ref = String(req.params.reference)
    if (!/^ACH-[0-9A-F]{10}$/.test(ref)) return res.status(404).json({ error: 'Order not found' })
    const order = await verifyPayment(ref)
    if (!order) return res.status(404).json({ error: 'Order not found' })
    res.json({
      reference: order.reference, total: order.total, deliveryMethod: order.deliveryMethod,
      paymentStatus: order.paymentStatus, orderStatus: order.orderStatus,
      payment: { provider: order.payment?.provider, status: order.payment?.status, channel: order.payment?.channel },
      items: (order.items || []).map((i) => ({ productName: i.productName, qty: i.qty })),
      buyerFirstName: String(order.buyerName || '').split(' ')[0],
    })
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message })
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

router.get('/', accountsOnly, async (req, res) => {
  try {
    const orders = await Order.find().sort({ placedAt: -1 })
    res.json(orders)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/:id', accountsOnly, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
    if (!order) return res.status(404).json({ error: 'Not found' })
    res.json(order)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.patch('/:id/status', accountsOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid order ID' })
    const { paymentStatus, orderStatus } = req.body || {}
    res.json(await updateOrder(req.params.id, { paymentStatus, orderStatus }))
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message })
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
})

module.exports = router
