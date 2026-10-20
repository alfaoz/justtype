import React, { useRef, useEffect, useState, forwardRef, useImperativeHandle } from 'react';
import { createPortal } from 'react-dom';
import { EditorView, ViewPlugin, keymap, placeholder, drawSelection, highlightActiveLine } from '@codemirror/view';
import { EditorState, Compartment, Prec } from '@codemirror/state';
import { history, defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands';
import { indentUnit, syntaxTree } from '@codemirror/language';
import { markdownKeymap } from '@codemirror/lang-markdown';
import { livePreview, richMarkdown } from './livePreview';
import { strings } from '../strings';
import { shellScrollMargins } from '../shell';
import { slateLink } from '../slateLinks';

// Shared extensions: GFM markdown (headings, emphasis, strikethrough, code,
// quotes, links, lists, task lists, tables, hr, dollar math — no images/mermaid by design)
const baseExtensions = ({ reveal }) => [
  richMarkdown(),
  livePreview({ reveal }),
  EditorView.lineWrapping,
  indentUnit.of('    '),
];

// Focus with the caret at the end of the document, where typing continues.
// A fresh view's selection sits at 0, so a bare focus() lands on the first
// letter of a restored draft.
const focusEnd = (view) => {
  const end = view.state.doc.length;
  view.dispatch({ selection: { anchor: end }, scrollIntoView: true });
  view.focus();
};

// Live-preview markdown editor (Typora/Obsidian-style). Same contract as the
// plain textarea: markdown string in via `content`, markdown string out via
// `onChange` — storage, encryption and export pipelines are unaffected.
// With `centerCaret` the line being typed is kept in the middle of the
// scroller; `initialSelection` / setNextSelection place the caret when the
// document is next replaced (a slate opening where it was left)
const centering = new Compartment();
const editing = new Compartment();
const editable = (readOnly) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
// The editor grows with its text and the page around it scrolls (the
// scroller is overflow visible), so the caret is measured on screen and
// the nearest scrolling ancestor moved to put it in the middle
const scrollParent = (el) => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
};
const keepCentered = (viewRef) => EditorView.updateListener.of((u) => {
  if (!(u.selectionSet || u.docChanged)) return;
  const head = u.state.selection.main.head;
  requestAnimationFrame(() => {
    const v = viewRef.current;
    if (!v || v.state.selection.main.head !== head) return;
    const c = v.coordsAtPos(head);
    const scroller = scrollParent(v.dom);
    if (!c || !scroller) return;
    const mid = (c.top + c.bottom) / 2 - scroller.getBoundingClientRect().top;
    // In the iOS shell the keyboard covers the bottom of the scroller (--kb)
    const kb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kb')) || 0;
    const delta = mid - (scroller.clientHeight - kb) / 2;
    if (Math.abs(delta) < 2) return;
    scroller.scrollTo({ top: scroller.scrollTop + delta, behavior: 'smooth' });
  });
});
const clampSel = (sel, len) => (sel && Number.isFinite(sel.anchor)
  ? { anchor: Math.min(Math.max(0, sel.anchor), len), head: Math.min(Math.max(0, sel.head ?? sel.anchor), len) }
  : { anchor: len });

// `@` and a few letters of a slate's name, right before the caret, outside
// code and links: { from, to, query }, or null
const mentionAt = (state) => {
  const sel = state.selection.main;
  if (!sel.empty) return null;
  const line = state.doc.lineAt(sel.head);
  const m = /(?:^|[\s(\[])@([^@\n]{0,40})$/.exec(line.text.slice(0, sel.head - line.from));
  if (!m || /^\s|\s{2}/.test(m[1])) return null;
  const from = sel.head - m[1].length - 1;
  for (let n = syntaxTree(state).resolveInner(from, 1); n; n = n.parent) {
    if (/Code|Link|URL|Math/.test(n.name)) return null;
  }
  return { from, to: sel.head, query: m[1] };
};

// The slates `@` offers, under the caret. The editor keeps the keyboard;
// arrows, enter, tab and escape reach this list only while it is open.
function MentionList({ mention, onPick, onHover }) {
  const list = useRef(null);
  const byPointer = useRef(false);
  const index = mention?.index;
  // The chosen row kept in sight when the keys move it (the pointer's own
  // row is already under it)
  useEffect(() => {
    if (byPointer.current) { byPointer.current = false; return; }
    list.current?.querySelector('.slate-mention-row.is-selected')?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  if (!mention) return null;
  const { items, left, top } = mention;
  return createPortal(
    <div ref={list} className="slate-mention" style={{ left, top }} onMouseDown={(e) => e.preventDefault()}>
      {items.length ? items.map((row, i) => (
        <button
          key={row.slate_number}
          className={`slate-mention-row ${i === index ? 'is-selected' : ''}`}
          onMouseMove={() => { if (i !== index) { byPointer.current = true; onHover(i); } }}
          onClick={() => onPick(row)}
        >
          <span className="truncate">{row.title}</span>
          {i === index && <kbd>⏎ {strings.mention.hint}</kbd>}
        </button>
      )) : <div className="slate-mention-none">{strings.mention.none}</div>}
    </div>,
    document.body,
  );
}

const LivePreviewEditor = forwardRef(function LivePreviewEditor({ content, onChange, puntoClass = '', autofocus = false, centerCaret = false, initialSelection = null, readOnly = false, className = '', findSlates = null }, ref) {
  // `@` for linking another slate (findSlates(query) -> rows with titles)
  const [mention, setMention] = useState(null);
  const mentionRef = useRef(null);
  mentionRef.current = mention;
  const findRef = useRef(findSlates);
  findRef.current = findSlates;
  const dismissedRef = useRef(-1);
  const pick = (row) => {
    const v = viewRef.current;
    const m = mentionRef.current;
    if (!v || !m) return;
    const text = `${slateLink(row.title, row.slate_number)} `;
    v.dispatch({ changes: { from: m.from, to: m.to, insert: text }, selection: { anchor: m.from + text.length } });
    setMention(null);
    v.focus();
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const mentionKeys = Prec.highest(keymap.of([
    { key: 'ArrowDown', run: () => { const m = mentionRef.current; if (!m?.items.length) return false; setMention({ ...m, index: (m.index + 1) % m.items.length }); return true; } },
    { key: 'ArrowUp', run: () => { const m = mentionRef.current; if (!m?.items.length) return false; setMention({ ...m, index: (m.index - 1 + m.items.length) % m.items.length }); return true; } },
    { key: 'Enter', run: () => { const m = mentionRef.current; if (!m?.items.length) return false; pickRef.current(m.items[m.index]); return true; } },
    { key: 'Tab', run: () => { const m = mentionRef.current; if (!m?.items.length) return false; pickRef.current(m.items[m.index]); return true; } },
    { key: 'Escape', run: () => { const m = mentionRef.current; if (!m) return false; dismissedRef.current = m.from; setMention(null); return true; } },
  ]));
  const watchMention = EditorView.updateListener.of((u) => {
    if (!findRef.current || !(u.docChanged || u.selectionSet || u.focusChanged)) return;
    const found = u.view.hasFocus ? mentionAt(u.state) : null;
    if (!found || found.from === dismissedRef.current) {
      if (!found) dismissedRef.current = -1;
      if (mentionRef.current) setMention(null);
      return;
    }
    const items = findRef.current(found.query) || [];
    // A space with nothing matching: it was only an @ in a sentence
    if (!items.length && /\s/.test(found.query)) { if (mentionRef.current) setMention(null); return; }
    const at = u.view.coordsAtPos(found.from);
    if (!at) return;
    const same = mentionRef.current && mentionRef.current.from === found.from && mentionRef.current.query === found.query;
    setMention({ ...found, items, index: same ? Math.min(mentionRef.current.index, Math.max(0, items.length - 1)) : 0, left: at.left, top: at.bottom + 6 });
  });
  const containerRef = useRef(null);
  const viewRef = useRef(null);
  const nextSelRef = useRef(initialSelection);
  useImperativeHandle(ref, () => ({
    focus: () => viewRef.current && focusEnd(viewRef.current),
    getSelection: () => {
      const v = viewRef.current;
      if (!v) return null;
      const m = v.state.selection.main;
      return { anchor: m.anchor, head: m.head };
    },
    setNextSelection: (sel) => { nextSelRef.current = sel; },
    // Text where the caret is (the palette's math and sums)
    insert: (text) => {
      const v = viewRef.current;
      if (!v) return;
      v.dispatch(v.state.replaceSelection(text));
      v.focus();
    },
    setSelection: (sel) => {
      const v = viewRef.current;
      if (!v) return;
      v.dispatch({ selection: clampSel(sel, v.state.doc.length), scrollIntoView: true });
    },
  }), []);
  const lastContentRef = useRef(content || '');
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const view = new EditorView({
      parent: containerRef.current,
      state: EditorState.create({
        doc: lastContentRef.current,
        extensions: [
          ...baseExtensions({ reveal: true }),
          shellScrollMargins(EditorView, ViewPlugin),
          highlightActiveLine(), // marks the caret's line for line focus (index.css)
          history(),
          drawSelection(),
          placeholder(strings.writer.contentPlaceholder),
          mentionKeys,
          watchMention,
          keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          centering.of(centerCaret ? keepCentered(viewRef) : []),
          editing.of(editable(readOnly)),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const md = update.state.doc.toString();
              lastContentRef.current = md;
              onChangeRef.current(md);
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    if (nextSelRef.current) {
      view.dispatch({ selection: clampSel(nextSelRef.current, view.state.doc.length) });
      nextSelRef.current = null;
    }
    if (autofocus) focusEnd(view);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Caret centring follows the device setting without a remount
  useEffect(() => {
    const view = viewRef.current;
    if (view) view.dispatch({ effects: centering.reconfigure(centerCaret ? keepCentered(viewRef) : []) });
  }, [centerCaret]);
  // A slate in the trash is read, not written, until it is restored
  useEffect(() => {
    const view = viewRef.current;
    if (view) view.dispatch({ effects: editing.reconfigure(editable(readOnly)) });
  }, [readOnly]);

  // External content changes (slate load, mode toggle) -> replace the doc,
  // the caret where it was asked to go, else at the end
  useEffect(() => {
    const view = viewRef.current;
    const next = content || '';
    if (view && next !== lastContentRef.current) {
      lastContentRef.current = next;
      const sel = nextSelRef.current;
      nextSelRef.current = null;
      // Only what differs after the text both share is replaced, so the
      // lines before it (and their rendered math) stay as they are
      const prev = view.state.doc.toString();
      let from = 0;
      while (from < prev.length && from < next.length && prev.charCodeAt(from) === next.charCodeAt(from)) from += 1;
      view.dispatch({
        changes: { from, to: prev.length, insert: next.slice(from) },
        selection: clampSel(sel, next.length),
        // Opened at a place asked for (a word found from the palette)
        scrollIntoView: Boolean(sel?.reveal),
      });
    }
  }, [content]);

  return (
    <>
      <div
        ref={containerRef}
        className={`wysiwyg-editor writer-column w-full max-w-3xl p-8 ${puntoClass} ${className}`}
      />
      <MentionList mention={mention} onPick={pick} onHover={(i) => setMention((m) => (m ? { ...m, index: i } : m))} />
    </>
  );
});

export default LivePreviewEditor;

// Read-only rendered view (public pages for rich slates). Syntax is always
// hidden since there is no caret to reveal it for.
export function MarkdownView({ content, puntoClass = '' }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const view = new EditorView({
      parent: containerRef.current,
      state: EditorState.create({
        doc: content || '',
        extensions: [
          ...baseExtensions({ reveal: false }),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ],
      }),
    });
    return () => view.destroy();
  }, [content]);

  return (
    <div ref={containerRef} className={`wysiwyg-editor wysiwyg-readonly w-full ${puntoClass}`} />
  );
}
