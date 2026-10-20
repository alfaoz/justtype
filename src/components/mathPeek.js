// The math being written, typeset live above it (the rich editor only): while
// the caret is inside `$...$` or `$$...$$` and its source shows, a small glass
// card over the line shows what it will look like. Source that does not parse
// yet (half typed) keeps the last good picture, faded, so the card never
// flickers into an error while you type. On the Mac with the system's glass
// the card is the app's own (mac/Glass.swift peek); the page's copy stays
// invisible, for its size.
import { ViewPlugin } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { macGlass } from '../macGlass';
import { nativeHost } from '../shell';
import { safeTop } from '../hoverCard';

const GAP = 10;
let render = null;
const loadRender = () => {
  if (!render) render = import('./mathRender').then((m) => m.renderMath);
  return render;
};

// The Math node the caret sits in or against
function mathAt(state) {
  const sel = state.selection;
  if (sel.ranges.length !== 1) return null;
  const { from, to } = sel.main;
  for (const side of [-1, 1]) {
    for (let node = syntaxTree(state).resolveInner(from, side); node; node = node.parent) {
      if (node.name === 'Math') return node.from <= from && node.to >= to ? node : null;
    }
  }
  return null;
}

// The stylesheets KaTeX brought (its lazy chunk), for the app's card
const mathStyles = () => [...document.querySelectorAll('link[rel="stylesheet"]')]
  .map((l) => l.href).filter((h) => /mathRender|katex/i.test(h));

export function mathPeek(mathInfo) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.view = view;
      this.card = document.createElement('div');
      this.card.className = `math-peek${macGlass ? ' is-native' : ''}`;
      this.card.setAttribute('aria-hidden', 'true');
      this.face = document.createElement('div');
      this.face.className = 'math-peek-face';
      this.card.appendChild(this.face);
      this.shown = false;
      this.tex = null;
      this.native = false;
      this.place = () => this.position();
      window.addEventListener('scroll', this.place, { capture: true, passive: true });
      window.addEventListener('resize', this.place, { passive: true });
      this.check();
    }

    update(update) {
      if (update.docChanged || update.selectionSet || update.focusChanged || update.geometryChanged) this.check();
    }

    check() {
      const { view } = this;
      const node = view.hasFocus ? mathAt(view.state) : null;
      const m = node && mathInfo(view.state.doc, node);
      if (!m || !m.tex) { this.hide(); return; }
      this.range = { from: m.from, to: m.to };
      if (m.tex !== this.tex || m.block !== this.block || m.display !== this.displayed) {
        this.tex = m.tex;
        this.block = m.block;
        this.displayed = m.display;
        const tex = m.tex;
        loadRender().then((renderMath) => {
          if (tex !== this.tex) return;
          // Typeset aside first: a failed attempt leaves the last good picture
          const trial = document.createElement('div');
          const failed = renderMath(trial, tex, { block: m.block, display: m.display });
          if (failed) {
            this.card.classList.toggle('is-stale', this.face.childNodes.length > 0);
            if (!this.face.childNodes.length) { this.hide(); return; }
          } else {
            this.card.classList.remove('is-stale');
            this.face.replaceChildren(...trial.childNodes);
          }
          this.show();
        }).catch(() => {});
      } else if (this.face.childNodes.length) {
        this.show();
      }
    }

    show() {
      if (!this.card.isConnected) document.body.appendChild(this.card);
      if (!this.shown) {
        this.shown = true;
        this.card.classList.remove('is-shown');
      }
      this.position();
    }

    // Above the math's first line, centred on it; below its last line when
    // there is no room above
    position() {
      if (!this.shown || !this.range) return;
      const { view } = this;
      view.requestMeasure({
        read: () => {
          const start = view.coordsAtPos(this.range.from, 1);
          const end = view.coordsAtPos(this.range.to, -1);
          const editor = view.dom.getBoundingClientRect();
          return { start, end, editor, width: this.card.offsetWidth, height: this.card.offsetHeight };
        },
        write: ({ start, end, editor, width, height }) => {
          if (!start || !end) { this.hide(); return; }
          const sameLine = Math.abs(start.top - end.top) < 2;
          const middle = sameLine ? (start.left + end.right) / 2 : start.left + width / 2;
          const left = Math.round(Math.min(Math.max(middle - width / 2, Math.max(8, editor.left)), innerWidth - width - 8));
          const above = start.top - GAP - height;
          const fits = above >= safeTop();
          const top = Math.round(fits ? above : end.bottom + GAP);
          this.card.style.transform = `translate(${left}px, ${top}px)`;
          this.card.dataset.side = fits ? 'above' : 'below';
          requestAnimationFrame(() => this.card.classList.add('is-shown'));
          if (macGlass) this.sendNative({ x: left, y: top, width, height });
        },
      });
    }

    sendNative(rect) {
      const style = getComputedStyle(this.card);
      this.native = true;
      nativeHost?.nativePromise?.('ShellGlass', 'peek', {
        on: true,
        id: 'math',
        rect,
        radius: parseFloat(style.borderTopLeftRadius) || 14,
        html: this.face.innerHTML,
        styles: mathStyles(),
        faceStyle: `display:flex;align-items:center;justify-content:center;color:${getComputedStyle(this.face).color};font-size:${style.fontSize}`,
        stale: this.card.classList.contains('is-stale'),
      })?.catch?.(() => {});
    }

    hide() {
      this.range = null;
      // The next math starts fresh, never with this one's picture
      this.tex = null;
      if (!this.shown) return;
      this.shown = false;
      this.card.classList.remove('is-shown');
      if (this.native) {
        this.native = false;
        nativeHost?.nativePromise?.('ShellGlass', 'peek', { on: false, id: 'math' })?.catch?.(() => {});
      }
    }

    destroy() {
      this.hide();
      this.card.remove();
      window.removeEventListener('scroll', this.place, { capture: true });
      window.removeEventListener('resize', this.place);
    }
  });
}
