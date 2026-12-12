/**
 * ZesMark — the ZES brand, from the ZES logo design (primary lockup).
 *
 * The mark is a Z made of two bars and an orange slash; the wordmark is
 * "ZES" in Michroma, stored here as shapes so no extra font is loaded.
 * Bars and letters take the surrounding text colour (so they suit every
 * theme); the slash keeps the brand orange.
 *
 * variant:
 *   'splash'    – bottom-centre of the loading screen ("from" + lockup)
 *   'signature' – tiny one-line credit: "Crafted by" + lockup
 *   'mark'      – the lockup alone
 * label: replaces the "Crafted by" text of the signature.
 */
import '../styles/components/ZesMark.css'

export const ZES_URL = ''   // set to the brand's site to make the signature a link
export const ZES_ORANGE = '#FF5A1F'

export function ZesSymbol({ className = 'zes-symbol' }) {
  return (
    <svg className={className} viewBox="12 16 96 88" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M12 16H108L93.6 34H12Z" />
      <path fill={ZES_ORANGE} d="M63.2 40H88.8L56.8 80H31.2Z" />
      <path fill="currentColor" d="M108 104H12L26.4 86H108Z" />
    </svg>
  )
}

export function ZesWordmark({ className = 'zes-wordmark' }) {
  return (
    <svg className={className} viewBox="0 0 7040 1600" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M0 1568V1408L1486 192H64V32H1760V192L266 1408H1792V1568Z M2765 1568V32H4273V192H2957V704H4218V864H2957V1408H4301V1568Z M6848 1124Q6848 1035 6834 984Q6820 933 6771 908Q6722 884 6619 876Q6516 869 6337 866L5781 858Q5575 855 5450 833Q5325 811 5261 764Q5197 716 5175 636Q5154 556 5154 436Q5154 305 5183 220Q5213 135 5290 87Q5368 39 5510 20Q5652 0 5877 0H6305Q6509 0 6645 13Q6781 26 6861 73Q6941 120 6975 219Q7010 318 7010 491H6818Q6818 357 6792 288Q6767 220 6708 195Q6650 170 6551 168Q6452 166 6305 166H5887Q5708 166 5600 173Q5493 180 5438 205Q5383 230 5364 285Q5346 340 5346 436Q5346 517 5359 566Q5372 615 5417 640Q5463 666 5558 676Q5653 685 5817 687L6413 695Q6623 698 6748 720Q6874 741 6936 789Q6999 837 7019 918Q7040 1000 7040 1124Q7040 1259 7014 1350Q6989 1442 6916 1497Q6843 1552 6705 1576Q6567 1600 6342 1600H5874Q5669 1600 5530 1582Q5391 1564 5308 1510Q5226 1455 5190 1347Q5154 1239 5154 1059H5346Q5346 1200 5369 1277Q5392 1354 5449 1388Q5507 1421 5610 1428Q5714 1434 5874 1434H6332Q6511 1434 6615 1422Q6719 1411 6769 1378Q6819 1346 6833 1285Q6848 1224 6848 1124Z" />
    </svg>
  )
}

function Lockup() {
  return (
    <span className="zes-lockup" role="img" aria-label="ZES">
      <ZesSymbol />
      <ZesWordmark />
    </span>
  )
}

export default function ZesMark({ variant = 'signature', label = 'Crafted by', className = '' }) {
  if (variant === 'splash') {
    return (
      <div className={`zes zes--splash ${className}`}>
        <span className="zes-from">from</span>
        <Lockup />
      </div>
    )
  }
  if (variant === 'mark') return <span className={`zes zes--mark ${className}`}><Lockup /></span>

  const body = <>{label && <span className="zes-label">{label}</span>}<Lockup /></>
  return ZES_URL
    ? <a className={`zes zes--signature ${className}`} href={ZES_URL} target="_blank" rel="noreferrer">{body}</a>
    : <span className={`zes zes--signature ${className}`}>{body}</span>
}
