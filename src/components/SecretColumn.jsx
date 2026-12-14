import React, { useEffect, useRef, useState } from 'react';
import { SecretField } from './SecretField';
import { TextMorph } from './TextMorph';
import { useEscape } from '../useEscape';
import { motionOff } from '../motion';

// How long the stars take to drift apart once a secret fits (index.css, .secret-col.is-open)
const OPEN_MS = 420;

/**
 * The one way the app asks for a secret: a bare column down the middle of
 * the page. A title, then a line for each thing the task needs, all of them
 * there from the start: a line that is waiting shows its name, the line
 * being typed shows stars. One quiet sentence under the lines, which is
 * also where a mistake is said, then the words.
 *
 * Enter in a line goes to the first line still empty; when none is, the
 * whole column is sent. Escape is the way out, where there is one.
 *
 * `lines`     [{ id, kind: 'secret' | 'pin' | 'password' | 'phrase', label }]
 * `validate`  (values) => null, or { message, at, clear: [ids] } before anything is sent
 * `onSubmit`  async (values, { settle }); a throw is shown as its message,
 *             with `at` the line it is about and `clear` the lines to empty.
 *             `settle()` lets the stars drift apart before what they opened
 *             replaces the column; await it once the secret is known to fit.
 * `message`   the quiet sentence; `notice` replaces it in red until the next key
 * `go`        the word that sends the column; `busyWord` while it is away
 * `cancel`    { label, onClick }; `links` [{ label, onClick }]
 * `resetKey`  a new value empties the column (another way in was chosen)
 * `place`     'page' a column in the middle of what holds it, or
 *             'row' the same thing at the size of a panel's rows
 */
export function SecretColumn({
  title = '',
  lines,
  message = '',
  notice = '',
  go = '',
  busyWord = '',
  cancel = null,
  links = [],
  validate,
  onSubmit,
  onEdit,
  busy: outerBusy = false,
  resetKey = '',
  place = 'page',
  autoFocus = true,
  clearOnDone = false,
  className = '',
}) {
  const [values, setValues] = useState({});
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);
  const [shakes, setShakes] = useState({});
  const inputs = useRef({});
  const wrapRef = useRef(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const busy = sending || outerBusy;
  const val = (id) => values[id] || '';
  const firstEmpty = () => lines.find(l => !val(l.id).trim()) || null;
  const focusLine = (id) => inputs.current[id]?.focus();
  const focusFirst = () => focusLine((firstEmpty() || lines[lines.length - 1])?.id);

  // Another way in: the column starts clean, its first line in hand
  const firstKey = useRef(resetKey);
  useEffect(() => {
    if (firstKey.current !== resetKey) {
      firstKey.current = resetKey;
      setValues({});
      setError('');
      setShakes({});
    }
    if (!autoFocus) return undefined;
    const t = setTimeout(() => focusLine(lines[0]?.id), 50);
    return () => clearTimeout(t);
  }, [resetKey]);

  useEscape(!!cancel && !busy, () => cancel?.onClick());

  const fail = ({ message: text, at = null, clear = [] }) => {
    setError(text);
    const hit = clear.length ? clear : (at ? [at] : []);
    setShakes(prev => { const next = { ...prev }; hit.forEach(id => { next[id] = (next[id] || 0) + 1; }); return next; });
    if (clear.length) setValues(prev => { const next = { ...prev }; clear.forEach(id => { next[id] = ''; }); return next; });
    const to = at || lines[0]?.id;
    setTimeout(() => focusLine(to), 0);
  };

  const settle = () => new Promise((resolve) => {
    if (!live.current || motionOff()) { resolve(); return; }
    setOpen(true);
    setTimeout(resolve, OPEN_MS);
  });

  const submit = async () => {
    if (busy) return;
    const sent = {};
    lines.forEach(l => { sent[l.id] = val(l.id); });
    const problem = validate?.(sent);
    if (problem) { fail(problem); return; }
    setSending(true);
    setError('');
    try {
      await onSubmit(sent, { settle });
      if (!live.current) return;
      setSending(false);
      setOpen(false);
      if (clearOnDone) setValues({});
    } catch (err) {
      if (!live.current) return;
      setSending(false);
      setOpen(false);
      fail({ message: err.message, at: err.at || null, clear: err.clear || [] });
    }
  };

  const enter = (line) => {
    if (busy) return;
    const empty = firstEmpty();
    if (empty) { if (empty.id !== line.id) focusLine(empty.id); return; }
    submit();
  };

  const change = (id, next) => {
    setValues(prev => ({ ...prev, [id]: next }));
    if (error) setError('');
    onEdit?.();
  };

  // On a page the whole column listens: a click beside the lines, or a key
  // with nothing in hand, goes to the line that is waiting
  const onMouseDown = (e) => {
    if (place !== 'page' || e.target.closest('button, input, textarea')) return;
    e.preventDefault();
    focusFirst();
  };
  useEffect(() => {
    if (place !== 'page') return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
      const a = document.activeElement;
      if (a && a !== document.body && a !== document.documentElement) return;
      if (!wrapRef.current?.isConnected) return;
      focusFirst();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const said = error || notice || message;

  return (
    <form
      ref={wrapRef}
      noValidate
      className={`secret-col is-${place} ${open ? 'is-open' : ''} ${className}`}
      data-state={busy ? 'checking' : undefined}
      onSubmit={(e) => { e.preventDefault(); if (firstEmpty()) focusFirst(); else submit(); }}
      onMouseDown={onMouseDown}
    >
      {title && <div className="secret-title"><TextMorph>{title}</TextMorph></div>}

      <div className="secret-lines">
        {lines.map((line) => (
          <div key={line.id} className={`secret-line ${line.kind === 'phrase' ? 'is-text' : ''}`}>
            {line.kind === 'phrase' ? (
              <PhraseLine
                value={val(line.id)}
                onChange={(next) => change(line.id, next)}
                label={line.label}
                readOnly={busy}
                onSubmit={() => enter(line)}
                inputRef={(el) => { inputs.current[line.id] = el; }}
              />
            ) : (
              <SecretField
                value={val(line.id)}
                onChange={(next) => change(line.id, next)}
                label={line.label}
                pin={line.kind === 'pin'}
                account={line.kind === 'password'}
                readOnly={busy}
                shake={shakes[line.id] || 0}
                onSubmit={() => enter(line)}
                inputRef={(el) => { inputs.current[line.id] = el; }}
              />
            )}
          </div>
        ))}
      </div>

      <div className="secret-bottom">
        {(place === 'page' || said) && (
          <div className={`secret-msg ${error || notice ? 'is-error' : ''}`} role="status" aria-live="polite">
            <TextMorph>{said || ' '}</TextMorph>
          </div>
        )}
        <div className="secret-words">
          {cancel && (
            <button type="button" onClick={cancel.onClick} disabled={busy} className="secret-cancel">{cancel.label}</button>
          )}
          {links.map((link) => (
            <button key={link.label} type="button" onClick={link.onClick} disabled={busy} className="secret-link">{link.label}</button>
          ))}
          {go && (
            <button type="submit" disabled={busy || !!firstEmpty()} className="secret-go">
              <TextMorph>{sending && busyWord ? busyWord : go}</TextMorph>
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

// The twelve words: the one secret that is read back while it is typed
function PhraseLine({ value, onChange, label, readOnly, onSubmit, inputRef }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={(el) => { ref.current = el; inputRef(el); }}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); onSubmit(); } }}
      placeholder={label}
      aria-label={label}
      readOnly={readOnly}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      className="secret-text"
    />
  );
}
