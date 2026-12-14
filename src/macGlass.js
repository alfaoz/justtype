// The Mac app on macOS 26 gives the page the system's own glass
// (mac/Glass.swift). The buttons, the two layouts and the writer's pill are
// drawn by the app over the page, in the page's font; pressing one presses
// the page's element under it, which keeps its place, see-through, so layout,
// keyboard focus and what a press does stay the page's. The slate cards get
// glass behind them instead, under their words, with the page's own
// background see-through for it. The page tells the app what is where after
// every change and, for half a second after anything moves, every frame.
// Anywhere else this module does nothing.
import { inMac, nativeHost } from './shell';

const CONTROLS = [
  ['.new-slate-button', 'button'],
  ['.sheet-primary', 'primary'],
  ['.sheet-secondary', 'button'],
  ['.sheet-danger', 'danger'],
  ['.view-toggle', 'toggle'],
  ['.writer-pill', 'pill'],
];
const CARDS = '.slate-item.is-card';

export const macGlass = Boolean(inMac && nativeHost?.isPluginAvailable?.('ShellGlass'));

if (macGlass) {
  document.documentElement.dataset.macGlass = '';
  const ids = new WeakMap();
  const byId = new Map();
  let next = 1;
  const idOf = (el) => {
    let id = ids.get(el);
    if (!id) { id = `g${next++}`; ids.set(el, id); }
    byId.set(id, el);
    return id;
  };

  // The theme's colours as rgb(), for the app: two hidden probes styled once,
  // read live (styling them on every report would itself be a change to
  // report, round and round)
  const probes = {};
  const resolve = (name) => {
    if (!probes[name]) {
      const probe = document.createElement('span');
      probe.style.cssText = `display:none;color:var(${name})`;
      document.body.appendChild(probe);
      probes[name] = probe;
    }
    return getComputedStyle(probes[name]).color;
  };

  // How see-through an element is, from its own opacity and every parent's
  // (the footer fading in focus mode), worked out once per parent per report
  const alphaOf = (el, seen) => {
    if (!el || el === document.documentElement) return 1;
    if (seen.has(el)) return seen.get(el);
    const own = parseFloat(getComputedStyle(el).opacity);
    const alpha = (Number.isNaN(own) ? 1 : own) * alphaOf(el.parentElement, seen);
    seen.set(el, alpha);
    return alpha;
  };
  const onScreen = (r) => r.width >= 1 && r.height >= 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  // Nothing over it: the page's own element is what the pointer would hit
  const onTop = (el, r) => {
    const hit = document.elementFromPoint(
      Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)),
      Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)),
    );
    return Boolean(hit) && (hit === el || el.contains(hit));
  };
  const round = (n) => Math.round(n * 100) / 100;
  // What a button says, without what it hides from readers (a shortcut hint)
  const labelOf = (el) => {
    let text = '';
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) text += child.textContent;
        else if (child.nodeType === 1 && child.getAttribute('aria-hidden') !== 'true') walk(child);
      }
    };
    walk(el);
    return text.replace(/\s+/g, ' ').trim();
  };

  const last = new Map();
  const report = () => {
    const seen = new Map();
    const now = new Map();
    const colors = { text: resolve('--theme-text'), bg: resolve('--theme-bg') };
    for (const [selector, kind] of CONTROLS) {
      for (const el of document.querySelectorAll(selector)) {
        if (now.has(ids.get(el))) continue;
        const id = idOf(el);
        const r = el.getBoundingClientRect();
        const alpha = onScreen(r) && onTop(el, r) ? round(alphaOf(el, seen)) : 0;
        if (alpha < 0.02) { now.set(id, null); continue; }
        const cs = getComputedStyle(el);
        const state = {
          layer: 'over', kind, x: round(r.left), y: round(r.top), width: round(r.width), height: round(r.height), alpha,
          disabled: Boolean(el.disabled), font: cs.fontFamily, size: parseFloat(cs.fontSize), weight: cs.fontWeight, ...colors,
        };
        if (kind === 'toggle') {
          state.selected = [...el.querySelectorAll('button')].findIndex((b) => b.getAttribute('aria-pressed') === 'true');
        } else if (kind === 'pill') {
          // Its own words, as the phone's pill gets them (the counter's morph
          // holds a second, hidden copy of them in the page)
          state.label = el.dataset.label || '';
          state.tone = el.dataset.tone || '';
          // In its words' own size, not the button's
          const words = el.querySelector('.text-sm');
          state.size = words ? parseFloat(getComputedStyle(words).fontSize) : 14;
          // The rest of the theme, for the panel it opens (PillPanel.swift)
          state.muted = resolve('--theme-text-muted');
          state.dim = resolve('--theme-text-dim');
          state.border = resolve('--theme-border');
        } else {
          state.label = labelOf(el);
        }
        now.set(id, state);
      }
    }
    // The cards' glass stops at the bottom of the bar they slide under
    const bar = document.querySelector('.slates-bar')?.getBoundingClientRect();
    for (const el of document.querySelectorAll(CARDS)) {
      const id = idOf(el);
      const r = el.getBoundingClientRect();
      const alpha = onScreen(r) ? round(alphaOf(el, seen)) : 0;
      now.set(id, alpha < 0.02 ? null : {
        layer: 'under', kind: 'card', x: round(r.left), y: round(r.top), width: round(r.width), height: round(r.height), alpha,
        radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, clipTop: bar ? round(bar.bottom) : 0,
      });
    }
    const changes = {};
    let any = false;
    for (const [id, state] of now) {
      const json = JSON.stringify(state);
      if (last.get(id) !== json) { changes[id] = state; last.set(id, json); any = true; }
    }
    for (const id of [...last.keys()]) {
      if (!now.has(id)) { changes[id] = null; last.delete(id); byId.delete(id); any = true; }
    }
    if (any) nativeHost.nativePromise('ShellGlass', 'update', { changes }).catch(() => {});
  };

  let until = 0;
  let frame = 0;
  const tick = (t) => {
    frame = 0;
    report();
    if (t < until) frame = requestAnimationFrame(tick);
  };
  const kick = () => {
    until = performance.now() + 500;
    if (!frame) frame = requestAnimationFrame(tick);
  };
  addEventListener('scroll', kick, { capture: true, passive: true });
  addEventListener('resize', kick);
  addEventListener('pointermove', kick, { passive: true });
  addEventListener('transitionrun', kick, true);
  addEventListener('animationstart', kick, true);
  // Typing in the editor changes nothing the glass follows
  const inEditor = (node) => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    return Boolean(el?.closest?.('.cm-editor, textarea'));
  };
  new MutationObserver((records) => { if (records.some((r) => !inEditor(r.target))) kick(); })
    .observe(document.documentElement, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['class', 'style', 'aria-pressed', 'disabled', 'hidden', 'data-label', 'data-tone'],
    });

  // The app's glass was pressed: press the page's element under it
  window.__jtGlass = {
    press(id, index) {
      const el = byId.get(id);
      if (!el) return;
      if (typeof index === 'number') el.querySelectorAll('button')[index]?.click();
      else el.click();
    },
  };
  kick();
}
