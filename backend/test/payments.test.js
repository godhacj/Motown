// Order status rules (cancel returns stock once), money rounding, and the
// Paystack flow against a local stand-in for Paystack's API.  Run: npm test
const { test, before, after, beforeEach } = require('node:test')
const assert   = require('node:assert/strict')
const crypto   = require('crypto')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { Product, Order } = require('../schema')
const { authenticate } = require('../middleware/auth')
const { updateOrder, releaseAbandonedOrders } = require('../utils/orders')

const SECRET = 'sk_test_motown'
let mongod, server, base, fake, fakeServer, hoodie
// What the fake Paystack will answer for /transaction/verify.
const paystack = { initialized: [], verify: null, down: false }

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())

  fake = express()
  fake.use(express.json())
  fake.use((req, res, next) => (req.get('authorization') === `Bearer ${SECRET}` ? next() : res.status(401).json({ status: false, message: 'bad key' })))
  fake.post('/transaction/initialize', (req, res) => {
    if (paystack.down) return res.status(503).json({ status: false, message: 'down' })
    paystack.initialized.push(req.body)
    res.json({ status: true, data: { authorization_url: `https://checkout.paystack.test/${req.body.reference}`, reference: req.body.reference } })
  })
  fake.get('/transaction/verify/:ref', (req, res) => res.json({ status: true, data: { reference: req.params.ref, ...paystack.verify } }))
  await new Promise((r) => { fakeServer = fake.listen(0, r) })

  const app = express()
  app.use(express.json({ verify: (req, res, buf) => { if (req.originalUrl.startsWith('/api/orders/payment/webhook')) req.rawBody = buf } }))
  app.use(authenticate)
  app.use('/api/orders', require('../routes/orders'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => { server?.close(); fakeServer?.close(); await mongoose.disconnect(); await mongod?.stop() })

beforeEach(async () => {
  delete process.env.PAYMENT_PROVIDER
  process.env.PAYSTACK_SECRET_KEY = SECRET
  process.env.PAYSTACK_BASE_URL = `http://127.0.0.1:${fakeServer.address().port}`
  paystack.initialized = []; paystack.verify = null; paystack.down = false
  await Product.deleteMany({}); await Order.deleteMany({})
  hoodie = await Product.create({ name: 'Hoodie', category: 'Apparel', price: 120, stock: 5 })
})

const call = async (method, path, body, headers = {}) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body == null ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}
const order = (qty = 2) => call('POST', '/api/orders', { buyerName: 'Ama Mensah', buyerEmail: 'ama@example.test', buyerPhone: '0241234567', paymentMethod: 'Mobile Money', items: [{ productId: hoodie._id, qty }] })
const stock = async () => (await Product.findById(hoodie._id)).stock

test('money is rounded to the pesewa when saved', async () => {
  const p = await Product.create({ name: 'Pen', category: 'Stationery', price: 0.1 + 0.2, stock: 1 })
  assert.equal(p.price, 0.3)
  assert.equal((await Product.create({ name: 'Mug', category: 'Drinkware', price: 19.999, stock: 1 })).price, 20)
})

test('cancelling returns stock exactly once, and cancelled orders stay closed', async () => {
  const r = await order(2)
  assert.equal(r.status, 201)
  assert.equal(await stock(), 3)
  await updateOrder(r.body._id, { orderStatus: 'Cancelled' })
  assert.equal(await stock(), 5)
  await updateOrder(r.body._id, { orderStatus: 'Cancelled' })
  assert.equal(await stock(), 5)
  await assert.rejects(updateOrder(r.body._id, { orderStatus: 'Processing' }), { status: 409 })

  const done = await order(1)
  await updateOrder(done.body._id, { orderStatus: 'Fulfilled', paymentStatus: 'Paid' })
  await assert.rejects(updateOrder(done.body._id, { orderStatus: 'Cancelled' }), { status: 409 })
  assert.equal(await stock(), 4)
})

test('demo mode: no payment link, order waits for the PTA Office', async () => {
  assert.deepEqual((await call('GET', '/api/orders/payment-config')).body, { provider: 'demo', live: false })
  const r = await order()
  assert.deepEqual(r.body.payment, { provider: 'demo' })
  assert.equal(paystack.initialized.length, 0)
})

test('paystack: pays the server total, confirmed by verify', async () => {
  process.env.PAYMENT_PROVIDER = 'paystack'
  assert.equal((await call('GET', '/api/orders/payment-config')).body.provider, 'paystack')
  const r = await order(2)
  assert.equal(r.status, 201)
  assert.equal(r.body.payment.authorizationUrl, `https://checkout.paystack.test/${r.body.reference}`)
  assert.equal(paystack.initialized[0].amount, 24000) // GH₵240 in pesewas
  assert.equal(paystack.initialized[0].currency, 'GHS')

  // Paid the wrong amount: not accepted.
  paystack.verify = { status: 'success', amount: 100, currency: 'GHS', channel: 'mobile_money' }
  let v = await call('GET', `/api/orders/payment/${r.body.reference}`)
  assert.equal(v.body.paymentStatus, 'Pending')

  paystack.verify = { status: 'success', amount: 24000, currency: 'GHS', channel: 'mobile_money', paid_at: '2026-12-10T10:00:00Z' }
  v = await call('GET', `/api/orders/payment/${r.body.reference}`)
  assert.equal(v.status, 200)
  assert.equal(v.body.paymentStatus, 'Paid')
  assert.equal(v.body.orderStatus, 'Processing')
  assert.equal(v.body.buyerEmail, undefined)
  const saved = await Order.findById(r.body._id).lean()
  assert.equal(saved.paymentMethod, 'Mobile Money')
  assert.equal(saved.payment.amount, 240)
  assert.equal((await call('GET', '/api/orders/payment/not-a-ref')).status, 404)
})

test('paystack: signed webhook marks the order paid; unsigned is refused', async () => {
  process.env.PAYMENT_PROVIDER = 'paystack'
  const r = await order(1)
  const payload = JSON.stringify({ event: 'charge.success', data: { reference: r.body.reference, status: 'success', amount: 12000, currency: 'GHS', channel: 'card' } })
  assert.equal((await call('POST', '/api/orders/payment/webhook', payload, { 'x-paystack-signature': 'nope' })).status, 401)
  assert.equal((await Order.findById(r.body._id)).paymentStatus, 'Pending')
  const sig = crypto.createHmac('sha512', SECRET).update(payload).digest('hex')
  assert.equal((await call('POST', '/api/orders/payment/webhook', payload, { 'x-paystack-signature': sig })).status, 200)
  const o = await Order.findById(r.body._id)
  assert.equal(o.paymentStatus, 'Paid')
  assert.equal(o.paymentMethod, 'Card')
})

test('paystack down: order released, stock back, nothing charged', async () => {
  process.env.PAYMENT_PROVIDER = 'paystack'
  paystack.down = true
  const r = await order(2)
  assert.equal(r.status, 502)
  assert.equal(await stock(), 5)
  assert.equal((await Order.findOne()).orderStatus, 'Cancelled')
})

test('unfinished online payments give their stock back after an hour', async () => {
  process.env.PAYMENT_PROVIDER = 'paystack'
  const r = await order(3)
  const fresh = await order(1)
  assert.equal(await stock(), 1)
  await Order.updateOne({ _id: r.body._id }, { $set: { placedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } })
  assert.equal(await releaseAbandonedOrders(60), 1)
  assert.equal(await stock(), 4)
  const o = await Order.findById(r.body._id)
  assert.equal(o.orderStatus, 'Cancelled')
  assert.equal(o.payment.status, 'abandoned')
  assert.equal((await Order.findById(fresh.body._id)).orderStatus, 'Pending')
  // A demo order is the PTA Office's to handle, never auto-cancelled.
  delete process.env.PAYMENT_PROVIDER
  const demo = await order(1)
  await Order.updateOne({ _id: demo.body._id }, { $set: { placedAt: new Date(0) } })
  assert.equal(await releaseAbandonedOrders(60), 0)
})
