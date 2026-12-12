import { useState, useEffect, useRef } from 'react';

// `preferred` is Settings → Gallery → Columns: 'auto' picks by screen width;
// '1' / '2' / '3' fix it (capped at what the screen can sensibly fit).
function useColumnCount(preferred = 'auto') {
  const [columnCount, setColumnCount] = useState(1);
  const debounceRef = useRef();

  useEffect(() => {
    const getColumnCount = (width) => {
      if (width < 340) return 1;
      if (width < 580) return 2;   // phones: two narrow columns, like a camera roll
      if (width < 900) return 2;
      if (width < 1280) return 3;
      return 4;
    };

    const handleResize = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        setColumnCount(getColumnCount(window.innerWidth));
      }, 150);
    };

    setColumnCount(getColumnCount(window.innerWidth));
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  if (preferred === 'auto') return columnCount;
  const maxFit = typeof window !== 'undefined' && window.innerWidth < 340 ? 2 : 3;
  return Math.min(Number(preferred) || columnCount, maxFit);
}

export default useColumnCount;
