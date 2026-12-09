import { useState } from 'react'
import { FiUsers, FiCheck, FiX, FiClock, FiArrowRight } from 'react-icons/fi'
import API from '../../config/api'
import { resolveMediaUrl } from './format'

/**
 * A group invitation inside a direct chat.
 *
 * The person invited sees Join / Decline while it's pending; the person who
 * sent it sees where it stands. Once joined, "Open group" jumps to it.
 *
 * invite:    { groupId, groupName, groupAvatar, description, status }
 * isMine:    this user sent the invite
 * onRespond(accept) → Promise; onOpenGroup(groupId)
 */
const STATUS_TEXT = {
  pending:  { mine: 'Waiting for them to accept', icon: FiClock },
  accepted: { mine: 'Accepted', theirs: 'You joined this group', icon: FiCheck },
  declined: { mine: 'Declined', theirs: 'You declined', icon: FiX },
  expired:  { mine: 'No longer available', theirs: 'This group no longer exists', icon: FiX },
}

export default function GroupInviteCard({ invite, isMine, onRespond, onOpenGroup }) {
  const [busy, setBusy] = useState(null) // 'join' | 'decline'
  const [error, setError] = useState('')
  const status = invite.status || 'pending'
  const avatar = invite.groupAvatar ? resolveMediaUrl(API, invite.groupAvatar) : null
  const initials = (invite.groupName || '').split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
  const info = STATUS_TEXT[status] || STATUS_TEXT.pending

  const respond = async (accept) => {
    setBusy(accept ? 'join' : 'decline')
    setError('')
    try { await onRespond?.(accept) }
    catch (err) { setError(err.message || 'Something went wrong') }
    finally { setBusy(null) }
  }

  return (
    <div className={`ch-invite ch-invite--${status}`}>
      <div className="ch-invite__top">
        {avatar
          ? <img className="ch-invite__avatar" src={avatar} alt="" />
          : <span className="ch-invite__avatar ch-invite__avatar--init">{initials || <FiUsers size={18} />}</span>}
        <div className="ch-invite__text">
          <span className="ch-invite__kicker"><FiUsers size={11} /> Group invite</span>
          <strong className="ch-invite__name">{invite.groupName}</strong>
          {invite.description && <span className="ch-invite__desc">{invite.description}</span>}
        </div>
      </div>

      {!isMine && status === 'pending' ? (
        <div className="ch-invite__actions">
          <button type="button" className="ch-invite__btn" onClick={() => respond(false)} disabled={!!busy}>
            {busy === 'decline' ? 'Declining…' : 'Decline'}
          </button>
          <button type="button" className="ch-invite__btn ch-invite__btn--primary" onClick={() => respond(true)} disabled={!!busy}>
            {busy === 'join' ? 'Joining…' : 'Join group'}
          </button>
        </div>
      ) : (
        <div className="ch-invite__status">
          <info.icon size={12} /> {isMine ? info.mine : (info.theirs || info.mine)}
          {!isMine && status === 'accepted' && onOpenGroup && (
            <button type="button" className="ch-invite__open" onClick={() => onOpenGroup(invite.groupId)}>
              Open group <FiArrowRight size={12} />
            </button>
          )}
        </div>
      )}
      {error && <span className="ch-invite__error">{error}</span>}
    </div>
  )
}
