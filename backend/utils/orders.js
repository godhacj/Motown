/**
 * orders.js — order status changes shared by the shop route, the Accounts
 * portal and the payment provider.
 *
 * Stock is reserved when an order is placed. Cancelling an order puts it
 * back, exactly once (guarded by `stockReturned`). A cancelled order can't be
 * reopened (its stock may already be sold): place a new one instead.
 * Fulfilled orders can't be cancelled (the goods have left the shop): record
 * a refund instead.
 */
const { Order, Product } = require('../schema')

const fail = (status, message) => Object.assign(new Error(message), { status })

const ORDER_STATUSES = ['Pending', 'Processing', 'Fulfilled', 'Cancelled']
const PAYMENT_STATUSES = ['Pending', 'Paid', 'Failed', 'Refunded']

// Put a cancelled order's items back on the shelf, once.
async function returnStock(orderId) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, orderStatus: 'Cancelled', stockReturned: { $ne: true } },
    { $set: { stockReturned: true } },
    { new: true },
  ).lean()
  if (!order) return false
  for (const item of order.items || []) {
    await Product.updateOne({ _id: item.productId }, { $inc: { stock: item.qty } })
  }
  return true
}

/**
 * changes: { orderStatus?, paymentStatus?, reference? }
 * Returns the updated order (lean). Throws { status, message } on bad input.
 */
async function updateOrder(orderId, changes = {}) {
  const set = {}
  if (changes.orderStatus) {
    if (!ORDER_STATUSES.includes(changes.orderStatus)) throw fail(400, 'Unknown order status')
    set.orderStatus = changes.orderStatus
  }
  if (changes.paymentStatus) {
    if (!PAYMENT_STATUSES.includes(changes.paymentStatus)) throw fail(400, 'Unknown payment status')
    set.paymentStatus = changes.paymentStatus
  }
  if (changes.reference) set.reference = String(changes.reference).trim().slice(0, 60)
  if (!Object.keys(set).length) throw fail(400, 'Nothing to change')

  const current = await Order.findById(orderId).select('orderStatus').lean()
  if (!current) throw fail(404, 'Order not found')
  if (current.orderStatus === 'Cancelled' && set.orderStatus && set.orderStatus !== 'Cancelled') {
    throw fail(409, 'A cancelled order can’t be reopened: its items went back on sale. Place a new order instead.')
  }
  if (current.orderStatus === 'Fulfilled' && set.orderStatus === 'Cancelled') {
    throw fail(409, 'This order was already handed over. Mark the payment Refunded instead of cancelling it.')
  }

  // Conditional on the status we checked, so two people can't race past the rules.
  const order = await Order.findOneAndUpdate(
    { _id: orderId, orderStatus: current.orderStatus },
    { $set: set },
    { new: true, runValidators: true },
  ).lean()
  if (!order) throw fail(409, 'This order was changed by someone else just now. Reload and try again.')
  if (order.orderStatus === 'Cancelled') await returnStock(order._id)
  return Order.findById(order._id).lean()
}

/**
 * Online payments that were started but never finished still hold stock.
 * Cancel them after `maxAgeMinutes` so the items go back on sale.
 * Orders the PTA Office is handling by hand (demo/cash) are left alone.
 */
async function releaseAbandonedOrders(maxAgeMinutes = 60) {
  const cutoff = new Date(Date.now() - maxAgeMinutes * 60 * 1000)
  const stale = await Order.find({
    'payment.provider': 'paystack',
    'payment.status': 'awaiting',
    paymentStatus: 'Pending',
    orderStatus: 'Pending',
    placedAt: { $lt: cutoff },
  }).select('_id').lean()
  let released = 0
  for (const { _id } of stale) {
    const r = await Order.updateOne(
      { _id, orderStatus: 'Pending', paymentStatus: 'Pending', 'payment.status': 'awaiting' },
      { $set: { orderStatus: 'Cancelled', 'payment.status': 'abandoned' } },
    )
    if (r.modifiedCount && await returnStock(_id)) released += 1
  }
  return released
}

module.exports = { updateOrder, returnStock, releaseAbandonedOrders, ORDER_STATUSES, PAYMENT_STATUSES }
