import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { searchCommands, getSubCommands, groupByCategory } from '../commands';
import { strings } from '../strings';
import { slateTitles, knownTitles, matchSlates } from '../slateIndex';
import { indexDevice, findIn, offsetOf } from '../contentSearch';
import { evaluate, formatNumber, matchMath, looksLikeTex } from '../paletteMath';
import { inMac } from '../shell';
import { macGlass } from '../macGlass';
import { glassUnder } from '../macBackdrop';
import { snapTap } from '../cues';

// ⌘K. One field that reads what you mean: a slate by name, a command, a
// sum. The first character can narrow it: @ slates (open one, or link it
// where you are writing), = math (sums worked out, math by name with how it
// will look), > commands only, ? what it all does. Slates are found by
// their titles and words, decrypted on this device only.
const s = strings.palette;
const MODES = { '@': 'slates', '=': 'math', '?': 'help', '>': 'commands' };
const modeOf = (q) => (MODES[q[0]] ? { mode: MODES[q[0]], rest: q.slice(1).trimStart() } : { mode: 'all', rest: q });
const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
const shortcutOf = (cmd) => (cmd.shortcut ? cmd.shortcut.replace(/Cmd\+/i, '⌘') : null);

// The palette can be dragged by its edges and its bar; it opens where it
// was left
const SNAP = 14;
const OFFSET_KEY = 'justtype-palette-offset';
const readOffset = () => {
  try {
    const o = JSON.parse(localStorage.getItem(OFFSET_KEY) || 'null');
    if (o && Number.isFinite(o.x) && Number.isFinite(o.y)) return o;
  } catch { /* nothing kept */ }
  return { x: 0, y: 0 };
};

// Math drawn by KaTeX, fetched the first time math shows
function MathPreview({ tex, block = false, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    let live = true;
    import('./mathRender').then(({ renderMath }) => {
      if (!live || !ref.current) return;
      if (renderMath(ref.current, tex, { block, display: block })) ref.current.textContent = tex;
    });
    return () => { live = false; };
  }, [tex, block]);
  return <span ref={ref} className={className} />;
}

export function CommandPalette({ isOpen, onClose, context, onExecute, onOpenSlate, onLinkSlate, onInsert }) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [activeSubMenu, setActiveSubMenu] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [indexed, setIndexed] = useState(0);
  // On the Mac the palette waits for the app's picture of the window, under
  // the system's glass (Glass.swift backdrop)
  const [ready, setReady] = useState(!macGlass);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const boxRef = useRef(null);
  // Where it was dragged to, from where it opens; it clicks back home within
  // SNAP points, with a tap and the guide it met glowing once
  const [offset, setOffset] = useState(readOffset);
  const [drag, setDrag] = useState(null); // { home, snapped: { x, y }, pulse: { x, y } }
  const sendRectRef = useRef(null);
  const { view, token, userId } = context;
  const inWriter = view === 'writer';
  const rich = inWriter && Boolean(context.rich);

  useEffect(() => {
    if (!isOpen) return undefined;
    setQuery(context.initialQuery || '');
    setSelectedIndex(0);
    setActiveSubMenu(null);
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    if (!token || !userId) return () => clearTimeout(t);
    let live = true;
    const known = knownTitles(userId);
    setRows(known);
    setLoading(!known.length);
    slateTitles(userId).then((r) => { if (live) { setRows(r); setLoading(false); } }).catch(() => { if (live) setLoading(false); });
    indexDevice(userId).then(() => { if (live) setIndexed((n) => n + 1); }).catch(() => {});
    return () => { live = false; clearTimeout(t); };
  }, [isOpen]);

  // The Mac's glass: the app pictures the window as it is, lays the glass
  // over the picture where the box is, and the page shows only the box's
  // words over it (macBackdrop.js)
  useLayoutEffect(() => {
    if (!isOpen || !macGlass) return undefined;
    const box = boxRef.current;
    if (!box) return undefined;
    // The picture is of this size of window
    const handle = glassUnder(box, { tuned: true, onReady: () => setReady(true), onResize: () => onClose() });
    sendRectRef.current = handle.resend;
    return () => {
      sendRectRef.current = null;
      handle.close();
      setReady(false);
    };
  }, [isOpen]);

  const { mode, rest } = modeOf(query);
  const close = () => onClose();
  const exec = (cmd) => { onExecute(cmd); close(); };
  const enterSub = (id) => { setActiveSubMenu(id); setSelectedIndex(0); };
  const copy = (text) => { navigator.clipboard?.writeText(text).catch(() => {}); close(); };
  const insert = (text) => { onInsert?.(text); close(); };

  const sections = useMemo(() => {
    const cmdItem = (cmd) => ({
      id: `c:${cmd.id}`, icon: cmd.icon || '·', title: cmd.title, detail: cmd.description,
      kbd: cmd.hasSubCommands ? '→' : shortcutOf(cmd), hint: cmd.hasSubCommands ? null : s.act.open,
      run: () => (cmd.hasSubCommands ? enterSub(cmd.id) : exec(cmd)),
    });
    const openSlate = (row, at) => { onOpenSlate?.(row, at); close(); };
    const openTab = (row) => { window.open(`/slate/${row.slate_number}`, '_blank'); close(); };
    const slateItem = (row, linking) => ({
      id: `s:${row.slate_number}`, icon: linking ? '@' : '·', title: row.title, date: shortDate(row.updated_at),
      hint: linking ? s.act.link : s.act.open,
      run: () => (linking ? (onLinkSlate?.(row), close()) : openSlate(row)),
      alt: linking ? () => openSlate(row) : inMac ? () => openTab(row) : null,
      altHint: linking ? s.act.open : inMac ? s.act.tab : null,
    });
    const commandGroups = () => groupByCategory(searchCommands('', context))
      .map((g) => ({ key: g.category, label: g.category, items: g.commands.map(cmdItem) }));

    if (activeSubMenu) return [{ key: 'sub', items: getSubCommands(activeSubMenu).map(cmdItem) }];

    if (mode === 'help') {
      return [
        { key: 'modes', label: s.sections.modes, items: s.help.map((h) => ({
          id: `h:${h.key}`, icon: h.key, title: h.title, detail: h.text, hint: s.act.open, run: () => { setQuery(h.key); setSelectedIndex(0); },
        })) },
        { key: 'writing', label: s.sections.writing, items: s.writing.map(([code, text]) => ({ id: `w:${code}`, inert: true, code, detail: text })) },
        { key: 'keys', label: s.sections.keys, items: s.keys.filter(([k]) => inMac || !k.includes('⌃')).map(([k, text]) => ({ id: `k:${k}`, inert: true, code: k, detail: text })) },
      ];
    }

    if (mode === 'commands') {
      if (!rest) return commandGroups();
      return [{ key: 'commands', items: searchCommands(rest, context).map(cmdItem) }];
    }

    if (mode === 'math') {
      const out = [];
      const sum = evaluate(rest);
      if (sum != null) {
        const value = formatNumber(sum);
        out.push({ key: 'sum', label: s.sections.sum, items: [{
          id: 'sum', icon: '=', title: value, detail: s.sumOf(rest), hint: inWriter ? s.act.insert : s.act.copy,
          run: () => (inWriter ? insert(value) : copy(value)),
        }] });
      }
      const mathItem = (id, title, detail, tex) => ({
        id, icon: '∑', title, detail, tex, preview: <MathPreview tex={tex} className="palette-math" />,
        hint: rich ? s.act.insert : s.act.copy,
        run: () => (rich ? insert(`$${tex}$`) : copy(`$${tex}$`)),
      });
      const items = [];
      if (rest && sum == null && looksLikeTex(rest)) items.push(mathItem('tex', s.writeThis, rich ? null : s.richOnly, rest));
      for (const m of matchMath(sum == null ? rest : '', Infinity)) items.push(mathItem(`m:${m.name}`, m.name, m.help, m.tex));
      if (items.length) out.push({ key: 'math', label: s.sections.math, items });
      return out;
    }

    if (mode === 'slates') {
      return [{ key: 'slates', items: matchSlates(rows, rest, 200).map((row) => slateItem(row, rich)) }];
    }

    // Everything
    if (!rest) {
      const recent = token ? rows.slice(0, 4).map((row) => slateItem(row, false)) : [];
      return [...(recent.length ? [{ key: 'recent', label: s.sections.recent, items: recent }] : []), ...commandGroups()];
    }
    const out = [];
    const sum = evaluate(rest);
    if (sum != null) {
      const value = formatNumber(sum);
      out.push({ key: 'sum', label: s.sections.sum, items: [{
        id: 'sum', icon: '=', title: value, detail: s.sumOf(rest), hint: inWriter ? s.act.insert : s.act.copy,
        run: () => (inWriter ? insert(value) : copy(value)),
      }] });
    }
    const named = token ? matchSlates(rows, rest, 4) : [];
    if (named.length) out.push({ key: 'slates', label: s.sections.slates, items: named.map((row) => slateItem(row, false)) });
    const cmds = searchCommands(rest, context).slice(0, 5);
    if (cmds.length) out.push({ key: 'commands', label: s.sections.commands, items: cmds.map(cmdItem) });
    const q = rest.toLowerCase();
    if (token && q.length >= 3) {
      const hits = [];
      for (const row of rows) {
        const hit = findIn(userId, row.slate_number, q);
        if (!hit) continue;
        hits.push({
          id: `t:${row.slate_number}`, icon: '…', title: row.title,
          detail: <>{hit.before}<mark>{hit.hit}</mark>{hit.after}</>,
          hint: s.act.open,
          run: () => openSlate(row, { at: offsetOf(userId, row.slate_number, q), length: q.length }),
        });
        if (hits.length >= 5) break;
      }
      if (hits.length) out.push({ key: 'inside', label: s.sections.inside, items: hits });
    }
    return out;
  }, [query, rows, indexed, activeSubMenu, isOpen, view, token, rich]);

  const flat = sections.flatMap((sec) => sec.items.filter((i) => !i.inert));
  const selected = flat[Math.min(selectedIndex, Math.max(0, flat.length - 1))];

  useEffect(() => {
    if (selectedIndex >= flat.length) setSelectedIndex(Math.max(0, flat.length - 1));
  }, [flat.length, selectedIndex]);

  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, query]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          if (activeSubMenu) enterSub(null);
          else if (query) { setQuery(''); setSelectedIndex(0); }
          else close();
          break;
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((i) => Math.min(i + 1, flat.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (!selected) break;
          if ((e.metaKey || e.ctrlKey) && selected.alt) selected.alt();
          else selected.run?.();
          break;
        case 'Backspace':
        case 'ArrowLeft':
          if (activeSubMenu && !query) { e.preventDefault(); enterSub(null); }
          break;
        default:
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, flat, selected, activeSubMenu, query]);

  const startDrag = (e) => {
    if (e.button !== 0 || e.target.closest('input, button, a, kbd, .palette-list')) return;
    const box = boxRef.current;
    if (!box) return;
    e.preventDefault();
    const r = box.getBoundingClientRect();
    const home = { left: r.left - offset.x, top: r.top - offset.y, right: r.right - offset.x, bottom: r.bottom - offset.y };
    const start = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    let snapped = { x: offset.x === 0, y: offset.y === 0 };
    let pulse = { x: 0, y: 0 };
    let now = offset;
    setDrag({ home, snapped, pulse });
    const move = (ev) => {
      const raw = {
        x: Math.min(innerWidth - home.right, Math.max(-home.left, start.ox + ev.clientX - start.x)),
        y: Math.min(innerHeight - home.bottom, Math.max(-home.top, start.oy + ev.clientY - start.y)),
      };
      const next = { x: Math.abs(raw.x) < SNAP ? 0 : raw.x, y: Math.abs(raw.y) < SNAP ? 0 : raw.y };
      const hit = { x: next.x === 0 && !snapped.x, y: next.y === 0 && !snapped.y };
      if (hit.x || hit.y) {
        snapTap();
        pulse = { x: pulse.x + (hit.x ? 1 : 0), y: pulse.y + (hit.y ? 1 : 0) };
      }
      snapped = { x: next.x === 0, y: next.y === 0 };
      now = next;
      setOffset(next);
      setDrag({ home, snapped, pulse });
      requestAnimationFrame(() => sendRectRef.current?.());
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.body.style.userSelect = '';
      setDrag(null);
      try { localStorage.setItem(OFFSET_KEY, JSON.stringify(now)); } catch { /* a private window keeps it for now only */ }
    };
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  if (!isOpen) return null;

  const placeholder = activeSubMenu ? `${activeSubMenu}…` : s.placeholder[mode === 'all' ? 'all' : mode];
  const chips = [['@', s.modes.slates], ['=', s.modes.math], ['?', s.modes.help]];
  let index = -1;

  return (
    <div
      className="command-palette fixed inset-0 z-50 flex items-start justify-center p-4 pt-[14vh]"
      style={{ visibility: ready ? 'visible' : 'hidden' }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      {drag && (
        <div className="palette-guides" aria-hidden="true">
          <div key={`l${drag.pulse.x}`} className={`palette-guide is-v ${drag.snapped.x ? 'is-met' : ''} ${drag.pulse.x ? 'is-pulse' : ''}`} style={{ left: drag.home.left }} />
          <div key={`r${drag.pulse.x}`} className={`palette-guide is-v ${drag.snapped.x ? 'is-met' : ''} ${drag.pulse.x ? 'is-pulse' : ''}`} style={{ left: drag.home.right - 1 }} />
          <div key={`t${drag.pulse.y}`} className={`palette-guide is-h ${drag.snapped.y ? 'is-met' : ''} ${drag.pulse.y ? 'is-pulse' : ''}`} style={{ top: drag.home.top }} />
        </div>
      )}
      <div
        ref={boxRef}
        className={`palette w-full max-w-xl overflow-hidden flex flex-col ${drag ? 'is-dragging' : ''}`}
        style={{ translate: `${offset.x}px ${offset.y}px` }}
        onPointerDown={startDrag}
      >
        <div className="palette-input flex items-center gap-3 px-5 h-14">
          {activeSubMenu ? (
            <button onClick={() => enterSub(null)} className="palette-glyph w-4 text-center" aria-label={s.act.back}>‹</button>
          ) : (
            <span className="palette-glyph w-4 text-center" aria-hidden="true">›</span>
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
            placeholder={placeholder}
            className="flex-1 bg-transparent focus:outline-none"
            autoComplete="off"
            spellCheck="false"
          />
        </div>

        {/* One height whatever it shows, so moving through the list never
            resizes the palette */}
        {mode === 'math' && (
          <div className="palette-pad">
            {selected?.tex ? (
              <>
                <MathPreview tex={selected.tex} block />
                <code>{`$${selected.tex}$`}</code>
              </>
            ) : selected?.id === 'sum' ? (
              <span className="palette-pad-sum">{selected.title}</span>
            ) : null}
          </div>
        )}

        <div ref={listRef} className="palette-list max-h-[min(24rem,52vh)] overflow-y-auto px-2 py-1.5">
          {flat.length === 0 && !sections.some((sec) => sec.items.length) ? (
            <div className="px-4 py-8 text-center text-sm palette-dim">{loading ? s.loading : s.nothing}</div>
          ) : sections.map((sec) => (
            <div key={sec.key}>
              {sec.label && <div className="palette-label px-3 pt-2.5 pb-1 text-xs">{sec.label}</div>}
              {sec.items.map((item) => {
                if (item.inert) {
                  return (
                    <div key={item.id} className="palette-row is-inert flex items-center gap-4 px-3 h-9 text-sm">
                      <code className="palette-code">{item.code}</code>
                      <span className="palette-dim truncate">{item.detail}</span>
                    </div>
                  );
                }
                index += 1;
                const mine = index;
                const on = item === selected;
                return (
                  <button
                    key={item.id}
                    data-selected={on}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => ((e.metaKey || e.ctrlKey) && item.alt ? item.alt() : item.run?.())}
                    onMouseMove={() => { if (selectedIndex !== mine) setSelectedIndex(mine); }}
                    className={`palette-row w-full flex items-center gap-3 px-3 h-11 text-left ${on ? 'is-selected' : ''}`}
                  >
                    <span className="palette-icon w-4 text-center flex-shrink-0" aria-hidden="true">{item.icon}</span>
                    {/* A slate's title takes the row, its date at the far right */}
                    <span className={`palette-title truncate ${item.date ? 'flex-1 min-w-0' : 'flex-shrink-0 max-w-[55%]'}`}>{item.title}</span>
                    {item.detail && <span className="palette-dim text-sm truncate min-w-0">{item.detail}</span>}
                    <span className="ml-auto flex items-center gap-2 flex-shrink-0 pl-2">
                      {item.date && <span className="palette-dim text-sm">{item.date}</span>}
                      {item.preview}
                      {item.kbd && <kbd>{item.kbd}</kbd>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="palette-foot flex items-center justify-between gap-3 px-3 h-10 text-xs">
          <div className="flex items-center gap-1">
            {chips.map(([key, label]) => (
              <button
                key={key}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setQuery(mode === MODES[key] ? '' : key); setSelectedIndex(0); inputRef.current?.focus(); }}
                className={`palette-chip ${mode === MODES[key] ? 'is-on' : ''}`}
              >
                <span className="palette-chip-key">{key}</span> {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 palette-dim">
            {selected?.hint && <span><kbd>⏎</kbd> {selected.hint}</span>}
            {selected?.altHint && <span><kbd>⌘⏎</kbd> {selected.altHint}</span>}
            <span><kbd>esc</kbd> {s.act.close}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
