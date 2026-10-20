import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { placeCard, hideGlass, cardClass } from '../hoverCard';

/**
 * A word that reveals a small note when you hover it.
 *
 * Same behaviour as the verify badge's tooltip: a 200ms hold before it appears,
 * the card tracks the cursor, above it when it fits and below when it does
 * not, never past an edge (hoverCard.js). Themed rather than hardcoded, so it works in light as well.
 */
export function HoverNote({ children, note, className = '', plain = false }) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const timeoutRef = useRef(null);
  const cardRef = useRef(null);
  const boxRef = useRef(null);

  useEffect(() => () => { clearTimeout(timeoutRef.current); hideGlass(); }, []);

  // Placed once it exists and it can be measured (hoverCard.js)
  useLayoutEffect(() => {
    if (show) placeCard(cardRef.current, boxRef.current, pos.x, pos.y);
  }, [show, pos.x, pos.y, note]);

  const updatePos = (e) => setPos({ x: e.clientX, y: e.clientY });

  // A finger has no hover: a tap never opens the note
  const handleEnter = (e) => {
    if (e.pointerType !== 'mouse') return;
    updatePos(e);
    timeoutRef.current = setTimeout(() => setShow(true), 200);
  };

  const handleLeave = () => {
    clearTimeout(timeoutRef.current);
    setShow(false);
    hideGlass();
  };

  return (
    <span
      onPointerEnter={handleEnter}
      onPointerMove={updatePos}
      onPointerLeave={handleLeave}
      className={`${plain ? 'inline-flex items-center' : 'cursor-help underline decoration-dotted underline-offset-4 decoration-[var(--theme-text-dim)]'} hover:text-[var(--theme-accent)] transition-colors ${className}`}
    >
      {children}
      {/* In <body>: a box with a transform or a backdrop filter around it
          (a modal's) would otherwise be what "fixed" is measured from */}
      {show && createPortal(
        <span className={cardClass} style={{ position: 'fixed', left: 0, top: 0, zIndex: 9999, pointerEvents: 'none' }} ref={cardRef}>
          <span ref={boxRef} className="hover-card-box block bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded px-3 py-2 text-xs font-mono text-[var(--theme-text-muted)] shadow-lg whitespace-nowrap">
            {note}
          </span>
        </span>,
        document.body
      )}
    </span>
  );
}
