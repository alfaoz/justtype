// The Mac's glass under a box over the page (mac/Glass.swift backdrop): the
// app pictures the window as it is, lays the system's glass over the picture
// where the box is, and the page shows only the box above it, its own
// ground see-through (index.css html[data-mac-backdrop], [data-glass]). No dim
// of the page around it; a modal's page goes a little out of focus (`blur`),
// the palette's and the notifications' stays sharp. The palette, the
// notifications and every modal stand on it; a modal needs nothing of its
// own, the watcher below finds it as it opens (an overlay that blurs the
// page) and puts it on the glass. Anywhere else nothing happens.
import { useLayoutEffect } from 'react';
import { macGlass } from './macGlass';
import { nativeHost } from './shell';

const glass = (args) => nativeHost.nativePromise('ShellGlass', 'backdrop', args);

// How far a modal's page goes out of focus (points), and how long it takes
// to come back when the modal closes
const MODAL_BLUR = 3;
const REFOCUS_MS = 150;
// Boxes on the glass right now: the page shows itself again only when none is
let onGlass = 0;

// `box` goes on the glass, its corner the box's own (`tuned`: the corner the
// palette's glass settings give, the palette's); `onReady` once the picture
// is taken and the box may show; `onResize` when the window changes size
// (the picture is of this size); `blur`, the page around it out of focus
// by that many points. Returns { resend, close }.
export function glassUnder(box, { onReady, onResize, tuned = false, blur = 0 } = {}) {
  if (!macGlass || !box) {
    onReady?.();
    return { resend() {}, close() {} };
  }
  let live = true;
  const rectOf = () => {
    const r = box.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height, radius: tuned ? 0 : parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0 };
  };
  const send = () => glass({ on: true, rect: rectOf(), blur });
  onGlass += 1;
  send()
    .then(() => {
      if (!live) return;
      document.documentElement.dataset.macBackdrop = '';
      onReady?.();
      // Measured again once it shows at its full size
      requestAnimationFrame(() => requestAnimationFrame(() => { if (live) send().catch(() => {}); }));
    })
    .catch(() => { if (live) onReady?.(); });
  const watch = new ResizeObserver(() => { if (live) send().catch(() => {}); });
  watch.observe(box);
  const resized = () => onResize?.();
  window.addEventListener('resize', resized);
  return {
    resend: () => { if (live) send().catch(() => {}); },
    close: () => {
      if (!live) return;
      live = false;
      onGlass -= 1;
      watch.disconnect();
      window.removeEventListener('resize', resized);
      // The glass goes with the box (and a softened page comes back into
      // focus); the page shows itself again after that, unless another box
      // went on the glass meanwhile; the picture only once the page has
      // drawn itself again, or the window shows nothing for a frame
      glass({ on: false, keepPicture: true, unblur: blur > 0 }).catch(() => {});
      setTimeout(() => {
        if (onGlass > 0) return;
        delete document.documentElement.dataset.macBackdrop;
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
          if (!document.documentElement.hasAttribute('data-mac-backdrop')) glass({ on: false }).catch(() => {});
        }, 80)));
      }, blur > 0 ? REFOCUS_MS : 0);
    },
  };
}

// What goes on the glass is marked with attributes, never classes: React
// rewrites an element's classes when it renders again, and leaves alone the
// attributes it did not set. data-glass: "wait" while the window is
// pictured, then "keep"; data-glass-box on the box the glass is under.
const mark = (el, state) => { if (state) el.setAttribute('data-glass', state); else el.removeAttribute('data-glass'); };

// The same for a box a component opens and closes itself (the
// notifications): held back before its first frame, on the glass while `open`
export function useGlassUnder(open, ref, onResize) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!open || !macGlass || !box) return undefined;
    mark(box, 'wait');
    box.setAttribute('data-glass-box', '');
    const handle = glassUnder(box, { onReady: () => mark(box, 'keep'), onResize });
    return () => {
      handle.close();
      mark(box, null);
      box.removeAttribute('data-glass-box');
    };
  }, [open]);
}

// The modals: an overlay that blurs the page ("fixed inset-0 ...
// backdrop-blur") is held back a frame while the window is pictured, then
// shows on the picture with its box on the glass. The newest one open is on
// the glass; closing it gives the glass back to the one under it.
const OVERLAY = '.fixed.inset-0[class*="backdrop-blur"]';
// The box: the overlay's first child with a ground of its own
const boxOf = (overlay) => {
  let el = overlay.firstElementChild;
  for (let depth = 0; el && depth < 3; depth += 1) {
    const bg = getComputedStyle(el).backgroundColor;
    if (bg && !/rgba\(.*,\s*0\)$/.test(bg) && bg !== 'transparent') return el;
    el = el.firstElementChild;
  }
  return overlay.firstElementChild;
};

if (macGlass) {
  let current = null; // { overlay, box, handle, scrolled }
  const glassFor = (overlay) => {
    const box = boxOf(overlay);
    if (!box) return null;
    mark(overlay, 'wait');
    box.setAttribute('data-glass-box', '');
    const handle = glassUnder(box, { onReady: () => mark(overlay, 'keep'), blur: MODAL_BLUR });
    // A modal taller than the window scrolls, and the box with it
    const scrolled = () => handle.resend();
    overlay.addEventListener('scroll', scrolled, { passive: true });
    return { overlay, box, handle, scrolled };
  };
  const release = (entry) => {
    entry.handle.close();
    entry.overlay.removeEventListener('scroll', entry.scrolled);
    mark(entry.overlay, null);
    entry.box.removeAttribute('data-glass-box');
  };
  const sync = () => {
    const shown = [...document.querySelectorAll(OVERLAY)].filter((el) => !el.closest('.md\\:hidden'));
    const top = shown[shown.length - 1] || null;
    if (current?.overlay === top) return;
    if (current) release(current);
    current = top ? glassFor(top) : null;
  };
  // Before the frame that would show a new overlay: mutations are handled
  // ahead of painting
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
}
