import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { pagePath } from '../config/pagePath';
import BADGE from '../assets/badge.png';
import ZesMark from './ZesMark';
import '../styles/components/LoadScreen.css';

function LoadScreen({ children }) {
  const location = useLocation();
  // Start visible so the screen covers the initial page render immediately.
  const [visible, setVisible] = useState(true);
  const [phase, setPhase] = useState('enter');
  const page = pagePath(location.pathname);
  const prevPath = useRef(page);
  const timerRefs = useRef([]);

  const clearTimers = () => {
    timerRefs.current.forEach(t => {
      if (t && t._raf != null) cancelAnimationFrame(t._raf);
      else clearTimeout(t);
    });
    timerRefs.current = [];
  };

  const startSequence = () => {
    clearTimers();
    setVisible(true);
    // 'enter' = screen visible, bar at 0%. One rAF later flip to 'hold'
    // so the CSS transition from 0%→100% actually fires.
    setPhase('enter');

    const raf = requestAnimationFrame(() => {
      setPhase('hold');
      const t1 = setTimeout(() => {
        setPhase('exit');
        // Lets the page underneath start its entrance as the cover fades.
        window.dispatchEvent(new Event('loadscreen:exit'));
      }, 1300);
      const t2 = setTimeout(() => { setVisible(false); setPhase('idle'); }, 1600);
      timerRefs.current = [t1, t2];
    });

    timerRefs.current = [{ _raf: raf }];
  };

  // Initial page cover — animate in from the start.
  useEffect(() => {
    startSequence();
    return clearTimers;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (page === prevPath.current) return;
    prevPath.current = page;
    startSequence();
    return clearTimers;
  // Only on navigation: startSequence/clearTimers are recreated every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  return (
    <>
      {children}
      {visible && (
        <div className={`load-screen load-screen--${phase}`} aria-hidden="true">
          <div className="load-screen__logo">
            {/* The school badge (src/assets/badge.png, rendered from BadgeShield). */}
            <img className="load-screen__badge" src={BADGE} alt="" draggable={false} decoding="async" fetchPriority="high" />
          </div>
          <div className="load-screen__bar-track">
            <div className="load-screen__bar" />
          </div>
          <ZesMark variant="splash" />
        </div>
      )}
    </>
  );
}

export default LoadScreen;
