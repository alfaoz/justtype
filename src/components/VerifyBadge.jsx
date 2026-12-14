import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { placeCard, hideGlass, cardClass } from '../hoverCard';
import { strings } from '../strings';

// The verified bootstrap (dist/index.html) checks the manifest signature and
// pins every file with SRI before the app runs, then records the outcome on
// window.__jtIntegrity. This badge just reports that verdict: if the running
// code had not verified, it would not be running. Deep, independent
// verification lives off-origin (linked from /verify).
const integrity = typeof window !== 'undefined' ? window.__jtIntegrity : null;

export function VerifyBadge({ children, className }) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const timeoutRef = useRef(null);

  const handleMouseEnter = (e) => {
    setPos({ x: e.clientX, y: e.clientY });
    timeoutRef.current = setTimeout(() => setShow(true), 200);
  };

  const handleMouseLeave = () => {
    clearTimeout(timeoutRef.current);
    setShow(false);
    hideGlass();
  };

  const cardRef = useRef(null);
  const boxRef = useRef(null);
  useEffect(() => () => { clearTimeout(timeoutRef.current); hideGlass(); }, []);
  // Placed once it exists and it can be measured (hoverCard.js)
  useLayoutEffect(() => {
    if (show) placeCard(cardRef.current, boxRef.current, pos.x, pos.y);
  }, [show, pos.x, pos.y]);

  const s = strings.verify.badge;

  return (
    <span
      className={className}
      onMouseEnter={handleMouseEnter}
      onMouseMove={(e) => setPos({ x: e.clientX, y: e.clientY })}
      onMouseLeave={handleMouseLeave}
      style={{ position: 'relative' }}
    >
      <a href="/verify" target="_blank" rel="noopener noreferrer" className="hover:text-[#999] transition-colors">
        {children}
      </a>

      {/* In <body>: a box with a transform or a backdrop filter around it
          (a modal's) would otherwise be what "fixed" is measured from */}
      {show && createPortal(
        <div ref={cardRef} className={cardClass} style={{ position: 'fixed', left: 0, top: 0, zIndex: 9999, pointerEvents: 'none' }}>
          <div ref={boxRef} className="hover-card-box bg-[#1a1a1a] border border-[#333] rounded px-3 py-2 text-xs font-mono shadow-lg" style={{ minWidth: '220px' }}>
            {integrity ? (
              <div className="space-y-1.5">
                <div className={`text-xs font-medium ${integrity.signed ? 'text-green-400' : 'text-blue-400'}`}>
                  {integrity.signed ? `✓ ${s.signed}` : `✓ ${s.beta}`}
                </div>
                <div className="text-[#666] space-y-0.5">
                  <div className="flex justify-between gap-4">
                    <span>{s.version}</span>
                    <span>{integrity.version}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span>{s.files}</span>
                    <span>{s.filesPinned(integrity.files)}</span>
                  </div>
                </div>
              </div>
            ) : (
              <span className="text-[#666]">{s.dev}</span>
            )}
          </div>
        </div>,
        document.body
      )}
    </span>
  );
}
