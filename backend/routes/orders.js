const express = require('express')
const crypto = require('crypto')
const mongoose = require('mongoose')
const { Order, Product } = require('../schema')
const { requireAdminPortal } = require('../middleware/adminAuth')
const { rateLimit } = require('../middleware/auth')
const accountsOnly = requireAdminPortal('accounts')
const checkoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20 })
const router  = express.Router()

// Delivery choices offered at checkout. Fees live here, not in the browser.
const DELIVERY_OPTIONS = { school: 0, standard: 15, express: 35 }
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
 * Pending: only the Accounts portal can mark an order paid.
 */
router.post('/', checkoutLimiter, async (req, res) => {
  const reserved = []
  try {
    const b = req.body || {}
    const buyerName = String(b.buyerName || '').trim()
    const buyerEmail = String(b.buyerEmail || '').trim().toLowerCase()
    if (!buyerName) throw fail(400, 'Your name is required')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(buyerEmail)) throw fail(400, 'A valid email address is required')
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
      buyerPhone: String(b.buyerPhone || '').trim() || undefined,
      deliveryNote: String(b.deliveryNote || '').slice(0, 1000) || undefined,
      deliveryMethod, deliveryFee,
      deliveryAddress: deliveryMethod === 'school' ? undefined : String(b.deliveryAddress).slice(0, 500),
      items, total,
      paymentMethod: ['Mobile Money', 'Card', 'Cash', 'Bank Transfer'].includes(b.paymentMethod) ? b.paymentMethod : undefined,
      paymentStatus: 'Pending',
      reference: orderReference(),
    })
    res.status(201).json({ _id: order._id, reference: order.reference, items: order.items, deliveryFee, total, paymentStatus: order.paymentStatus })
  } catch (err) {
    for (const [id, qty] of reserved) await Product.updateOne({ _id: id }, { $inc: { stock: qty } }).catch(() => {})
    if (err.status) return res.status(err.status).json({ error: err.message })
    if (err.name === 'ValidationError') return res.status(400).json({ error: err.message })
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
    const { paymentStatus, orderStatus } = req.body
    const order = await Order.findByIdAndUpdate(
      req.params.id,
      { ...(paymentStatus && { paymentStatus }), ...(orderStatus && { orderStatus }) },
      { new: true, runValidators: true }
    )
    res.json(order)
  } catch (err) { res.status(400).json({ error: err.message }) }
})

module.exports = router
