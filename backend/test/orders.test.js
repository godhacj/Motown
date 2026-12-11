// Shop orders are priced by the server, and stock is reserved.  Run: npm test
const { test, before, after } = require('node:test')
const assert   = require('node:assert/strict')
const mongoose = require('mongoose')
const express  = require('express')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { Product, Order } = require('../schema')
const { authenticate } = require('../middleware/auth')

let mongod, server, base, tee, cap
before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  const app = express()
  app.use(express.json())
  app.use(authenticate)
  app.use('/api/orders', require('../routes/orders'))
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://127.0.0.1:${server.address().port}`
  tee = await Product.create({ name: 'T-Shirt', category: 'Apparel', price: 55, stock: 3 })
  cap = await Product.create({ name: 'Cap', category: 'Apparel', price: 40.5, stock: 10 })
})
after(async () => { server?.close(); await mongoose.disconnect(); await mongod?.stop() })

const post = async (body) => {
  const res = await fetch(`${base}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, body: await res.json() }
}
const buyer = { buyerName: 'Ama Mensah', buyerEmail: 'ama@example.test', buyerPhone: '0241234567', paymentMethod: 'Mobile Money' }

test('without online payment, a phone number and an offline payment method are required', async () => {
  const items = [{ productId: cap._id, qty: 1 }]
  assert.equal((await post({ ...buyer, buyerPhone: '123', items })).status, 400)
  assert.equal((await post({ ...buyer, paymentMethod: 'Card', items })).status, 400)
  assert.equal((await post({ ...buyer, paymentMethod: undefined, items })).status, 400)
})

test('prices come from the catalogue, not the client', async () => {
  const r = await post({ ...buyer, deliveryMethod: 'standard', deliveryAddress: 'Accra', total: 1,
    items: [{ productId: tee._id, qty: 2, unitPrice: 0.01 }, { productId: cap._id, qty: 1 }] })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.equal(r.body.total, 55 * 2 + 40.5 + 15)
  assert.match(r.body.reference, /^ACH-[0-9A-F]{10}$/)
  const o = await Order.findById(r.body._id).lean()
  assert.equal(o.paymentStatus, 'Pending')
  assert.equal(o.items.find((i) => i.productName === 'T-Shirt').unitPrice, 55)
  assert.equal((await Product.findById(tee._id)).stock, 1)
})

test('stock cannot go below zero, and a failed order releases what it reserved', async () => {
  const r = await post({ ...buyer, items: [{ productId: cap._id, qty: 2 }, { productId: tee._id, qty: 5 }] })
  assert.equal(r.status, 409)
  assert.equal((await Product.findById(tee._id)).stock, 1)
  assert.equal((await Product.findById(cap._id)).stock, 9)
})

test('bad input is rejected', async () => {
  assert.equal((await post({ ...buyer, items: [] })).status, 400)
  assert.equal((await post({ ...buyer, items: [{ productId: 'abc', qty: 1 }] })).status, 400)
  assert.equal((await post({ ...buyer, items: [{ productId: cap._id, qty: 0 }] })).status, 400)
  assert.equal((await post({ buyerName: 'x', buyerEmail: 'nope', items: [{ productId: cap._id, qty: 1 }] })).status, 400)
  assert.equal((await post({ ...buyer, deliveryMethod: 'express', items: [{ productId: cap._id, qty: 1 }] })).status, 400)
})
