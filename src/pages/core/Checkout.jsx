import React, { useState, useEffect } from 'react'
import { useOutletContext, useLocation, useNavigate } from 'react-router-dom'
import { Icons } from '../../assets/icons'
import {
  FiChevronLeft, FiShoppingBag, FiTrash2, FiUser,
  FiMapPin, FiPhone, FiMail, FiChevronDown, FiCreditCard, FiAlertCircle, FiLoader, FiCheck
} from 'react-icons/fi'
import API from '../../config/api'
import '../../styles/core/Checkout.css'
import ShopImage from '../../components/ShopImage'

const REGIONS = [
  'Greater Accra', 'Ashanti', 'Western', 'Eastern', 'Central',
  'Northern', 'Upper East', 'Upper West', 'Volta', 'Brong-Ahafo',
  'Savannah', 'North East', 'Bono East', 'Ahafo', 'Western North', 'Oti',
]

const DELIVERY_OPTIONS = [
  { id: 'school', label: 'School Pickup', description: 'Collect from the PTA Office on campus', price: 0 },
  { id: 'standard', label: 'Standard Delivery', description: '3–5 business days', price: 15 },
  { id: 'express', label: 'Express Delivery', description: 'Next business day', price: 35 },
]

// Used when online payment (Paystack) isn't switched on: orders are placed as
// "payment pending" and the PTA accounts office marks them paid once the
// money arrives.
const PAYMENT_OPTIONS = [
  { id: 'Mobile Money',  label: 'Mobile Money',      description: 'The PTA accounts office will contact you on your phone to collect payment' },
  { id: 'Cash',          label: 'Cash on pickup',    description: 'Pay at the PTA Office when you collect' },
  { id: 'Bank Transfer', label: 'Bank Transfer',     description: 'The PTA accounts office will contact you with the bank details' },
]

function OrderLine({ item, onRemove }) {
  return (
    <div className="co-order-line">
      <ShopImage src={item.image} alt={item.name} variant="thumb" className="co-order-line__img" />
      <div className="co-order-line__info">
        <span className="co-order-line__name">{item.name}</span>
        <span className="co-order-line__qty">Qty: {item.qty}</span>
      </div>
      <div className="co-order-line__right">
        <span className="co-order-line__price">GH₵{(item.price * item.qty).toFixed(2)}</span>
        {onRemove && (
          <button className="co-order-line__remove" onClick={() => onRemove(item.id)} aria-label="Remove">
            <FiTrash2 />
          </button>
        )}
      </div>
    </div>
  )
}

// Shown when Paystack sends the buyer back to /pta-shop/checkout?reference=…
// The server checks with Paystack; a webhook may land a moment later, so
// a still-pending payment is asked about again a few times.
function PaymentReturn({ reference, onBack }) {
  const [state, setState] = useState({ loading: true })

  useEffect(() => {
    let cancelled = false
    let tries = 0
    const check = async () => {
      tries += 1
      try {
        const res = await fetch(`${API}/api/orders/payment/${encodeURIComponent(reference)}`)
        const data = await res.json().catch(() => ({}))
        if (cancelled) return
        if (!res.ok) { setState({ error: data.error || 'We could not find this order.' }); return }
        const waiting = data.paymentStatus === 'Pending' && data.payment?.status === 'awaiting'
        if (waiting && tries < 6) { setTimeout(check, 2500); setState({ loading: true, order: data }); return }
        setState({ order: data })
      } catch {
        if (!cancelled) setState({ error: 'Could not connect to the server. Your payment is safe; check again in a moment.' })
      }
    }
    check()
    return () => { cancelled = true }
  }, [reference])

  const o = state.order
  const paid = o?.paymentStatus === 'Paid'
  const failed = o && !paid && (o.payment?.status === 'failed' || o.payment?.status === 'abandoned' || o.orderStatus === 'Cancelled')

  return (
    <div className="co-main">
      <div className="co-scroll">
        <div className="co-success-page" aria-live="polite">
          <div className={`co-success-ring${failed || state.error ? ' co-success-ring--warn' : ''}`}>
            {state.loading ? <FiLoader className="co-spin" /> : paid ? <FiCheck /> : <FiAlertCircle />}
          </div>
          {state.loading && <h2 className="co-success-title">Confirming your payment…</h2>}
          {!state.loading && state.error && <><h2 className="co-success-title">Something went wrong</h2><p className="co-success-detail">{state.error}</p></>}
          {!state.loading && paid && (
            <>
              <h2 className="co-success-title">Payment received</h2>
              <p className="co-success-detail">
                Thank you, {o.buyerFirstName}. We received GH₵{o.total.toFixed(2)}{o.payment?.channel === 'mobile_money' ? ' by Mobile Money' : o.payment?.channel === 'card' ? ' by card' : ''}.
                {o.deliveryMethod === 'school' ? ' Collect your order from the PTA Office during school hours.' : ' Your order will be delivered within the selected timeframe.'}
              </p>
            </>
          )}
          {!state.loading && failed && (
            <>
              <h2 className="co-success-title">Payment not completed</h2>
              <p className="co-success-detail">No money was taken for this order{o.orderStatus === 'Cancelled' ? ', and it has been cancelled' : ''}. You can go back to the shop and try again.</p>
            </>
          )}
          {!state.loading && o && !paid && !failed && (
            <>
              <h2 className="co-success-title">Payment still processing</h2>
              <p className="co-success-detail">Paystack hasn&apos;t confirmed your payment yet. If money left your account, it will show here shortly; keep your order reference.</p>
            </>
          )}
          {o && <div className="co-success-ref">Order ref: {o.reference}</div>}
          <button className="co-primary-btn" onClick={onBack}>Back to Shop</button>
        </div>
      </div>
    </div>
  )
}

function Field({ label, id, error, children }) {
  return (
    <div className={`co-field${error ? ' co-field--error' : ''}`}>
      <label className="co-label" htmlFor={id}>{label}</label>
      {children}
      {error && <span className="co-field__error">{error}</span>}
    </div>
  )
}

export default function Checkout() {
  const { setSideMenu, setNotchText, setSearchConfig } = useOutletContext()
  const location = useLocation()
  const navigate = useNavigate()

  const [cart, setCart] = useState(location.state?.cart || [])
  const [delivery, setDelivery] = useState('school')
  const [payment, setPayment] = useState('Mobile Money')
  const [placing, setPlacing] = useState(false)
  const [placeError, setPlaceError] = useState('')
  const [placedOrder, setPlacedOrder] = useState(null)
  // 'paystack' takes the money online; otherwise the buyer picks how they'll
  // pay and the PTA accounts office collects it.
  const [payCfg, setPayCfg] = useState({ provider: 'demo' })
  const online = payCfg.provider === 'paystack'
  const returnRef = new URLSearchParams(location.search).get('reference')

  useEffect(() => {
    fetch(`${API}/api/orders/payment-config`).then((r) => r.json()).then(setPayCfg).catch(() => {})
  }, [])

  const [form, setForm] = useState({
    firstName: '', lastName: '', email: '', phone: '',
    address: '', city: '', region: '', notes: '',
  })
  const [errors, setErrors] = useState({})

  useEffect(() => {
    setNotchText('Checkout')
    setSearchConfig({ visible: false })
    setSideMenu([
      { title: 'Home',     to: '/',         icon: Icons.home },
      { title: 'Gallery',  to: '/gallery',   icon: Icons.gallery },
      { title: 'Library',  to: '/library',   icon: Icons.library },
      { title: 'Shop',     to: '/pta-shop',  icon: Icons.shopping },
      { title: 'Map',      to: '/map',       icon: Icons.map },
      { title: 'Page',     to: '/page',      icon: Icons.page },
      { title: 'About',    to: '/about',     icon: Icons.about },
      { title: 'Settings', to: '/settings',  icon: Icons.settings },
    ])
  }, [setSideMenu, setNotchText, setSearchConfig])

  const removeItem = (id) => setCart(prev => prev.filter(i => i.id !== id))

  const set = (field) => (e) => {
    setForm(f => ({ ...f, [field]: e.target.value }))
    if (errors[field]) setErrors(er => ({ ...er, [field]: '' }))
  }

  const selectedDelivery = DELIVERY_OPTIONS.find(d => d.id === delivery)
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0)
  const deliveryFee = selectedDelivery?.price ?? 0
  const total = subtotal + deliveryFee
  const itemCount = cart.reduce((s, i) => s + i.qty, 0)

  const validate = () => {
    const e = {}
    if (!form.firstName.trim()) e.firstName = 'Required'
    if (!form.lastName.trim()) e.lastName = 'Required'
    if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email'
    if (!/^0[0-9]{9}$/.test(form.phone.replace(/\s/g, ''))) e.phone = 'Enter a valid Ghana phone number'
    if (delivery !== 'school') {
      if (!form.address.trim()) e.address = 'Required'
      if (!form.city.trim()) e.city = 'Required'
      if (!form.region) e.region = 'Required'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handlePlaceOrder = async () => {
    if (cart.length === 0 || placing) return
    if (!validate()) return
    setPlacing(true)
    setPlaceError('')
    try {
      // Only ids and quantities go up; the server prices everything itself
      // and reserves the stock.
      const res = await fetch(`${API}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerName:  `${form.firstName.trim()} ${form.lastName.trim()}`,
          buyerEmail: form.email.trim(),
          buyerPhone: form.phone.replace(/\s/g, ''),
          deliveryNote: form.notes.trim() || undefined,
          deliveryMethod: delivery,
          deliveryAddress: delivery === 'school' ? undefined : [form.address, form.city, form.region].map(s => s.trim()).filter(Boolean).join(', '),
          items: cart.map(i => ({ productId: i.id, qty: i.qty })),
          paymentMethod: online ? undefined : payment,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not place your order. Please try again.')
      // Paystack: pay on their page; they send the buyer back here with ?reference=…
      if (data.payment?.authorizationUrl) { window.location.assign(data.payment.authorizationUrl); return }
      if (online) throw new Error('Online payment is not available right now. Please try again shortly.')
      setPlacedOrder(data)
      setPlacing(false)
    } catch (err) {
      setPlaceError(err.message === 'Failed to fetch'
        ? 'Could not connect to the server. Your order was not placed. Please try again.'
        : (err.message || 'Could not place your order. Please try again.'))
      setPlacing(false)
    }
  }

  if (returnRef) {
    return <PaymentReturn reference={returnRef} onBack={() => navigate('/pta-shop')} />
  }

  if (placedOrder) {
    return (
      <div className="co-main">
        <div className="co-scroll">
          <div className="co-success-page">
            <div className="co-success-ring">
              <FiShoppingBag />
            </div>
            <h2 className="co-success-title">Order placed</h2>
            <p className="co-success-detail">
              Thank you, {form.firstName}. Your order of <strong>{itemCount} item{itemCount !== 1 ? 's' : ''}</strong> totalling <strong>GH₵{Number(placedOrder.total).toFixed(2)}</strong> has been received.
              {' '}Payment is <strong>pending</strong>: {
                placedOrder.paymentMethod === 'Cash'
                  ? 'pay at the PTA Office when you collect.'
                  : placedOrder.paymentMethod === 'Bank Transfer'
                    ? 'the PTA accounts office will contact you with the bank details.'
                    : 'the PTA accounts office will contact you on your phone to collect Mobile Money.'
              }
              {placedOrder.deliveryMethod === 'school'
                ? ' You can collect it from the PTA Office during school hours once it is paid.'
                : ' It will be dispatched once payment is confirmed.'}
            </p>
            <div className="co-success-ref">
              Order ref: {placedOrder.reference}
            </div>
            <p className="co-success-detail">Quote this reference when you pay or ask about your order.</p>
            <button className="co-primary-btn" onClick={() => navigate('/pta-shop')}>
              Back to Shop
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="co-main">
      <div className="co-scroll">
        <div className="co-page">

          {/* ── Back nav ── */}
          <button className="co-back-btn" onClick={() => navigate(-1)}>
            <FiChevronLeft /> Back to Shop
          </button>

          <h1 className="ak-sr-only">Checkout</h1>

          <div className="co-layout">

            {/* ── Left: form ── */}
            <div className="co-form-col">

              {/* Contact details */}
              <section className="co-card">
                <h2 className="co-card__title">
                  <FiUser className="co-card__title-icon" />
                  Contact Details
                </h2>
                <div className="co-grid-2">
                  <Field label="First Name" id="firstName" error={errors.firstName}>
                    <input id="firstName" className="co-input" type="text" placeholder="Kwame"
                      value={form.firstName} onChange={set('firstName')} />
                  </Field>
                  <Field label="Last Name" id="lastName" error={errors.lastName}>
                    <input id="lastName" className="co-input" type="text" placeholder="Mensah"
                      value={form.lastName} onChange={set('lastName')} />
                  </Field>
                </div>
                <Field label="Email Address" id="email" error={errors.email}>
                  <div className="co-input-icon-wrap">
                    <FiMail className="co-input-icon" />
                    <input id="email" className="co-input co-input--icon" type="email"
                      placeholder="you@example.com" value={form.email} onChange={set('email')} />
                  </div>
                </Field>
                <Field label="Phone Number" id="phone" error={errors.phone}>
                  <div className="co-input-icon-wrap">
                    <FiPhone className="co-input-icon" />
                    <input id="phone" className="co-input co-input--icon" type="tel"
                      placeholder="0XX XXX XXXX" value={form.phone} onChange={set('phone')} />
                  </div>
                </Field>
              </section>

              {/* Delivery method */}
              <section className="co-card">
                <h2 className="co-card__title">
                  <FiMapPin className="co-card__title-icon" />
                  Delivery Method
                </h2>
                <div className="co-delivery-options">
                  {DELIVERY_OPTIONS.map(opt => (
                    <button
                      key={opt.id}
                      className={`co-delivery-opt${delivery === opt.id ? ' co-delivery-opt--active' : ''}`}
                      onClick={() => setDelivery(opt.id)}
                    >
                      <span className={`co-delivery-opt__radio${delivery === opt.id ? ' co-delivery-opt__radio--on' : ''}`} />
                      <span className="co-delivery-opt__body">
                        <span className="co-delivery-opt__label">{opt.label}</span>
                        <span className="co-delivery-opt__desc">{opt.description}</span>
                      </span>
                      <span className="co-delivery-opt__price">
                        {opt.price === 0 ? 'Free' : `GH₵${opt.price.toFixed(2)}`}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Payment method (Paystack offers its own choice of methods) */}
              {!online && <section className="co-card">
                <h2 className="co-card__title">
                  <FiCreditCard className="co-card__title-icon" />
                  Payment Method
                </h2>
                <div className="co-delivery-options">
                  {PAYMENT_OPTIONS.map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`co-delivery-opt${payment === opt.id ? ' co-delivery-opt--active' : ''}`}
                      onClick={() => setPayment(opt.id)}
                    >
                      <span className={`co-delivery-opt__radio${payment === opt.id ? ' co-delivery-opt__radio--on' : ''}`} />
                      <span className="co-delivery-opt__body">
                        <span className="co-delivery-opt__label">{opt.label}</span>
                        <span className="co-delivery-opt__desc">{opt.description}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>}

              {/* Delivery address — only when not school pickup */}
              {delivery !== 'school' && (
                <section className="co-card">
                  <h2 className="co-card__title">
                    <FiMapPin className="co-card__title-icon" />
                    Delivery Address
                  </h2>
                  <Field label="Street / House Address" id="address" error={errors.address}>
                    <input id="address" className="co-input" type="text"
                      placeholder="House No., Street, Area" value={form.address} onChange={set('address')} />
                  </Field>
                  <div className="co-grid-2">
                    <Field label="City / Town" id="city" error={errors.city}>
                      <input id="city" className="co-input" type="text"
                        placeholder="Accra" value={form.city} onChange={set('city')} />
                    </Field>
                    <Field label="Region" id="region" error={errors.region}>
                      <div className="co-select-wrap">
                        <select id="region" className="co-select" value={form.region} onChange={set('region')}>
                          <option value="">Select region</option>
                          {REGIONS.map(r => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <FiChevronDown className="co-select-icon" />
                      </div>
                    </Field>
                  </div>
                  <Field label="Delivery Notes (optional)" id="notes">
                    <textarea id="notes" className="co-input co-textarea"
                      placeholder="Landmarks, gate colour, instructions for rider…"
                      value={form.notes} onChange={set('notes')} rows={3} />
                  </Field>
                </section>
              )}
            </div>

            {/* ── Right: order summary ── */}
            <aside className="co-summary-col">
              <div className="co-card co-summary-card">
                <h2 className="co-card__title">
                  <FiShoppingBag className="co-card__title-icon" />
                  Order Summary
                  <span className="co-summary-count">{itemCount} item{itemCount !== 1 ? 's' : ''}</span>
                </h2>

                <div className="co-order-lines">
                  {cart.length === 0 ? (
                    <p className="co-empty-cart">Your cart is empty.</p>
                  ) : (
                    cart.map(item => (
                      <OrderLine key={item.id} item={item} onRemove={cart.length > 1 ? removeItem : null} />
                    ))
                  )}
                </div>

                <div className="co-totals">
                  <div className="co-total-row">
                    <span>Subtotal</span>
                    <span>GH₵{subtotal.toFixed(2)}</span>
                  </div>
                  <div className="co-total-row">
                    <span>Delivery</span>
                    <span>{deliveryFee === 0 ? 'Free' : `GH₵${deliveryFee.toFixed(2)}`}</span>
                  </div>
                  <div className="co-total-row co-total-row--grand">
                    <span>Total</span>
                    <span>GH₵{total.toFixed(2)}</span>
                  </div>
                </div>

                {placeError && (
                  <p className="co-place-error" role="alert"><FiAlertCircle /> {placeError}</p>
                )}

                <button
                  className="co-primary-btn"
                  onClick={handlePlaceOrder}
                  disabled={cart.length === 0 || placing}
                >
                  {placing ? 'Placing order…' : online ? `Pay GH₵${total.toFixed(2)} with Paystack` : `Place order · GH₵${total.toFixed(2)}`}
                </button>

                <p className="co-secure-note">
                  <FiShoppingBag />
                  {online
                    ? ' Pay securely with Mobile Money or card on Paystack.'
                    : ' You pay after ordering. Prices are confirmed by the PTA office.'}
                </p>
              </div>
            </aside>

          </div>
        </div>
      </div>
    </div>
  )
}
