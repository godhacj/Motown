const express  = require('express')
const crypto   = require('crypto')
const mongoose = require('mongoose')
const { Order, Product } = require('../schema')
const { requireAdminPortal } = require('../middleware/adminAuth')
const { rateLimit } = require('../middleware/auth')
const accountsOnly = requireAdminPortal('accounts')
const checkoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20 })
const router  = express.Router()

// Delivery fees live here, not in the browser, so a buyer can't change them.
const DELIVERY_FEES = { school: 0, standard: 15, express: 35 }
// Methods that can be settled without an online gateway. Card needs a payment
// provider, which isn't integrated yet, so it's refused rather than faked.
const PAYMENT_METHODS = ['Mobile Money', 'Cash', 'Bank Transfer']
const MAX_LINES = 50
const MAX_QTY = 100

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const money = (n) => Math.round(n * 100) / 100

function makeReference() {
  const d = new Date()
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`
  return `PTA-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
}

// POST /api/orders — public checkout. Prices, subtotals, delivery fee and the
// total are all computed here from the product catalogue; anything price-like
// the client sends is ignored. Orders start as payment 'Pending' until the
// accounts office confirms the money arrived.
router.post('/', checkoutLimiter, async (req, res) => {
  try {
    const body = req.body || {}
    const buyerName  = str(body.buyerName, 120)
    const buyerEmail = str(body.buyerEmail, 160).toLowerCase()
    const buyerPhone = str(body.buyerPhone, 20).replace(/\s/g, '')
    if (!buyerName) return res.status(400).json({ error: 'Your name is required' })
    if (!/^\S+@\S+\.\S+$/.test(buyerEmail)) return res.status(400).json({ error: 'A valid email is required' })
    if (!/^0\d{9}$/.test(buyerPhone)) return res.status(400).json({ error: 'A valid Ghana phone number is required' })

    const paymentMethod = PAYMENT_METHODS.includes(body.paymentMethod) ? body.paymentMethod : null
    if (!paymentMethod) return res.status(400).json({ error: 'Choose Mobile Money, Cash or Bank Transfer' })

    const option = Object.prototype.hasOwnProperty.call(DELIVERY_FEES, body.delivery?.option) ? body.delivery.option : 'school'
    const delivery = { option, fee: DELIVERY_FEES[option] }
    if (option !== 'school') {
      delivery.address = str(body.delivery?.address)
      delivery.city    = str(body.delivery?.city, 80)
      delivery.region  = str(body.delivery?.region, 80)
      if (!delivery.address || !delivery.city || !delivery.region)
        return res.status(400).json({ error: 'Address, city and region are required for delivery' })
    }

    const raw = Array.isArray(body.items) ? body.items : []
    if (raw.length === 0) return res.status(400).json({ error: 'Your cart is empty' })
    if (raw.length > MAX_LINES) return res.status(400).json({ error: 'Too many items in one order' })

    // Merge duplicate lines, validate ids and quantities.
    const qtyById = new Map()
    for (const line of raw) {
      const id = String(line?.productId || '')
      const qty = Number(line?.qty)
      if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: 'Unknown product in cart' })
      if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return res.status(400).json({ error: 'Invalid quantity' })
      qtyById.set(id, (qtyById.get(id) || 0) + qty)
    }

    const products = await Product.find({ _id: { $in: [...qtyById.keys()] } }).select('name price isAvailable').lean()
    const byId = new Map(products.map(p => [String(p._id), p]))
    const items = []
    for (const [id, qty] of qtyById) {
      const p = byId.get(id)
      if (!p) return res.status(400).json({ error: 'A product in your cart no longer exists' })
      if (p.isAvailable === false) return res.status(409).json({ error: `${p.name} is no longer available` })
      items.push({ productId: p._id, productName: p.name, qty, unitPrice: p.price, subtotal: money(p.price * qty) })
    }
    const total = money(items.reduce((s, i) => s + i.subtotal, 0) + delivery.fee)

    const order = await Order.create({
      buyerName, buyerEmail, buyerPhone,
      deliveryNote: str(body.deliveryNote, 500) || undefined,
      delivery, items, total, paymentMethod,
      paymentStatus: 'Pending', orderStatus: 'Pending',
      reference: makeReference(),
    })
    res.status(201).json({
      reference: order.reference, total: order.total, items: order.items,
      delivery: order.delivery, paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus, placedAt: order.placedAt,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Could not place the order' })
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
    if (!order) return res.status(404).json({ error: 'Not found' })
    res.json(order)
  } catch (err) { res.status(400).json({ error: err.message }) }
})

module.exports = router
