import React, { useEffect, useRef, useState } from 'react';
import { motionOff } from '../motion';

// The star is drawn, not typed: the font's own asterisk sits high on the line
const Star = () => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <path d="M6 1.4v9.2M2 3.7l8 4.6M10 3.7l-8 4.6" />
  </svg>
);

// How long the stars of a wrong entry stay to be seen leaving (index.css, secretLeave)
const LEAVE_MS = 380;

/**
 * A secret typed into a row of stars.
 *
 * No visible box: an invisible input holds the focus and the keystrokes, and
 * a star is drawn for each character with a caret after them. While the
 * field is empty its `label` sits where the stars will be. A `pin` is six
 * places that light up as the digits arrive.
 *
 * `shake` is a counter: each time it goes up the field says no. When the
 * value was emptied with it, the stars that were there shake once and
 * leave; when the value was kept, they shake where they are.
 *
 * Used by every line of SecretColumn: slate locks, link passphrases, the
 * account pin, and the account password where a lock asks for it.
 */
export function SecretField({
  value,
  onChange,
  label = '',
  pin = false,
  account = false,
  autoFocus = false,
  readOnly = false,
  shake = 0,
  onSubmit,
  inputRef,
  className = '',
}) {
  const ref = useRef(null);
  // The column keeps a hold of every line's input, to move between them
  const setRef = (el) => { ref.current = el; inputRef?.(el); };
  const [focused, setFocused] = useState(false);
  const [leaving, setLeaving] = useState(0);
  const [nudged, setNudged] = useState(false);
  const lastLength = useRef(value.length);
  const seenShake = useRef(shake);

  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => ref.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [autoFocus]);

  // Declared before the effect that records the length, so it still reads
  // how many stars there were before the value changed
  useEffect(() => {
    if (shake === seenShake.current) return undefined;
    seenShake.current = shake;
    if (motionOff()) return undefined;
    const emptied = !value.length && lastLength.current > 0;
    if (emptied) setLeaving(lastLength.current); else setNudged(true);
    const t = setTimeout(() => { setLeaving(0); setNudged(false); }, LEAVE_MS);
    return () => clearTimeout(t);
  }, [shake]);
  useEffect(() => { lastLength.current = value.length; }, [value]);

  const handleChange = (e) => {
    let next = e.target.value;
    if (pin) next = next.replace(/\D/g, '').slice(0, 6);
    if (leaving) setLeaving(0);
    onChange(next);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && onSubmit && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  const count = leaving || value.length;
  const stars = pin
    ? Array.from({ length: 6 }, (_, i) => <span key={i} className={i < count ? 'is-on' : ''} style={{ '--i': i }}><Star /></span>)
    : Array.from({ length: count }, (_, i) => <span key={i} style={{ '--i': i }}><Star /></span>);

  const state = [
    count ? '' : 'is-empty',
    focused ? 'is-focus' : '',
    leaving ? 'is-wrong' : '',
    nudged ? 'is-nudge' : '',
    pin ? 'has-slots' : '',
    label ? '' : 'no-label',
  ].filter(Boolean).join(' ');

  return (
    <div
      className={`secret-field ${state} ${className}`}
      onMouseDown={(e) => { e.preventDefault(); ref.current?.focus(); }}
    >
      {/* A slate secret or a pin is a plain text field, not a password one:
          the stars already hide the value, and a password field would have
          the browser offer to save it. The data attributes keep password
          managers out of it too. The account password is a real password
          field, as it was in its box. */}
      {account ? (
        <input
          ref={setRef}
          type="password"
          autoComplete="new-password"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          readOnly={readOnly}
          className="secret-input"
          aria-label={label || 'password'}
        />
      ) : (
        <input
          ref={setRef}
          type="text"
          name="secret-field"
          inputMode={pin ? 'numeric' : 'text'}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          data-1p-ignore=""
          data-lpignore="true"
          data-bwignore=""
          data-form-type="other"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          readOnly={readOnly}
          className="secret-input"
          aria-label={label || 'secret'}
        />
      )}
      <div className="secret-face" aria-hidden="true">
        <span className="secret-stars">{stars}</span>
        <i className="secret-caret" />
        {label && <span className="secret-label">{label}</span>}
      </div>
    </div>
  );
}
