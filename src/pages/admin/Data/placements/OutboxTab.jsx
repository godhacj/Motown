import React, { useEffect, useState } from 'react'
import { FiSmartphone, FiMail, FiChevronLeft, FiChevronRight, FiInfo } from 'react-icons/fi'
import { useAdminAuth } from '../../../../contexts/AdminAuthContext'
import { Button, Pill, Loading, Empty, Tabs } from '../../../../components/admin/AdminKit'

const TONE = { simulated: 'warning', sent: 'success', failed: 'danger' }
const STATUS_LABEL = { simulated: 'Demo — not sent', sent: 'Sent', failed: 'Failed' }
const when = (d) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function SmsCard({ m }) {
  return (
    <article className="pl-msg pl-msg--sms">
      <header><FiSmartphone aria-hidden="true" /><span>{m.to}</span><Pill tone={TONE[m.status]}>{STATUS_LABEL[m.status]}</Pill></header>
      <div className="pl-phone">
        <div className="pl-phone__from">ACHIMOTA</div>
        <div className="pl-bubble">{m.body}</div>
        <div className="pl-phone__meta">{when(m.createdAt)} · {m.body.length} characters · {Math.ceil(m.body.length / 160)} SMS part{m.body.length > 160 ? 's' : ''}</div>
      </div>
      <footer>{m.placement ? `${m.placement.fullName} (${m.placement.jhsIndex})` : '—'} · by {m.sentBy || '—'}{m.error ? ` · ${m.error}` : ''}</footer>
    </article>
  )
}

function EmailCard({ m }) {
  return (
    <article className="pl-msg pl-msg--email">
      <header><FiMail aria-hidden="true" /><span>{m.to}</span><Pill tone={TONE[m.status]}>{STATUS_LABEL[m.status]}</Pill></header>
      <div className="pl-mail">
        <div className="pl-mail__subject">{m.subject}</div>
        <div className="pl-mail__meta">From: Achimota School Admissions · {when(m.createdAt)}</div>
        <pre className="pl-mail__body">{m.body}</pre>
      </div>
      <footer>{m.placement ? `${m.placement.fullName} (${m.placement.jhsIndex})` : '—'} · by {m.sentBy || '—'}{m.error ? ` · ${m.error}` : ''}</footer>
    </article>
  )
}

/**
 * Everything sent to placed students. While no SMS gateway or email service
 * is configured, messages are only simulated and shown here, so the office
 * can see exactly what students would receive.
 */
export default function OutboxTab({ notify, delivery }) {
  const { apiFetch } = useAdminAuth()
  const [channel, setChannel] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)

  useEffect(() => {
    const params = new URLSearchParams({ page, limit: 12 })
    if (channel) params.set('channel', channel)
    apiFetch(`/api/admin/placements/outbox?${params}`)
      .then(setData)
      .catch((e) => notify('error', e.message))
  }, [apiFetch, channel, page, notify])

  const demo = delivery?.filter((d) => d.demo).map((d) => (d.channel === 'sms' ? 'SMS' : 'email'))

  return (
    <section className="ak-panel">
      {demo?.length > 0 && (
        <div className="pl-demo-note">
          <FiInfo aria-hidden="true" />
          <p><b>Demo mode for {demo.join(' and ')}.</b> No messages leave the server yet. Each one is recorded here exactly as the student would receive it.
            Once the school chooses an SMS gateway and email service, set <code>SMS_PROVIDER</code> / <code>EMAIL_PROVIDER</code> on the server and the same buttons send for real.
            Tokens are hidden in this list; reveal them from a student&apos;s record if needed.</p>
        </div>
      )}
      <Tabs value={channel} onChange={(v) => { setChannel(v); setPage(1) }} tabs={[
        { id: '', label: 'All' }, { id: 'sms', label: 'SMS', icon: FiSmartphone }, { id: 'email', label: 'Email', icon: FiMail },
      ]} />
      {!data ? <Loading variant="cards" count={4} /> : !data.items.length ? <Empty text="Nothing sent yet. Send tokens from the Placed students list." /> : (
        <div className="pl-msgs">{data.items.map((m) => (m.channel === 'sms' ? <SmsCard key={m._id} m={m} /> : <EmailCard key={m._id} m={m} />))}</div>
      )}
      {data?.pages > 1 && (
        <div className="ak-head">
          <span className="ak-muted">{data.total} messages · page {page} of {data.pages}</span>
          <div className="ak-row-actions">
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><FiChevronLeft /></Button>
            <Button size="sm" variant="ghost" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><FiChevronRight /></Button>
          </div>
        </div>
      )}
    </section>
  )
}
