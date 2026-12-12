/**
 * ZesMark — the ZES brand signature.
 *
 * A small wordmark (a diamond and Z E S with wide letter spacing) that
 * marks the site without competing with the school's own identity.
 *
 * variant:
 *   'splash'    – bottom-centre of the loading screen ("from" + wordmark)
 *   'signature' – tiny one-line credit: "Crafted by ZES"
 *   'mark'      – the wordmark alone
 * label: replaces the "Crafted by" text of the signature.
 */
import '../styles/components/ZesMark.css'

export const ZES_URL = ''   // set to the brand's site to make the signature a link

function Wordmark() {
  return (
    <span className="zes-word" aria-label="ZES">
      <svg className="zes-diamond" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M5 0 10 5 5 10 0 5Z" />
      </svg>
      <span aria-hidden="true">ZES</span>
    </span>
  )
}

export default function ZesMark({ variant = 'signature', label = 'Crafted by', className = '' }) {
  if (variant === 'splash') {
    return (
      <div className={`zes zes--splash ${className}`}>
        <span className="zes-from">from</span>
        <Wordmark />
      </div>
    )
  }
  if (variant === 'mark') return <span className={`zes zes--mark ${className}`}><Wordmark /></span>

  const body = <>{label && <span className="zes-label">{label}</span>}<Wordmark /></>
  return ZES_URL
    ? <a className={`zes zes--signature ${className}`} href={ZES_URL} target="_blank" rel="noreferrer">{body}</a>
    : <span className={`zes zes--signature ${className}`}>{body}</span>
}
