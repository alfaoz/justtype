// What every hover card shares (HoverNote.jsx, hoverNote.js, VerifyBadge.jsx):
// where it goes and what it is made of.
//
// Where: beside the pointer, above it when it fits and below when it does
// not, never past an edge of the window. Made of: glass. On the Mac with the
// system's glass the app draws the card (mac/MathPeek.swift, a glass tip)
// and the page's own copy only holds its size and place; elsewhere the
// page's card is frosted (index.css .hover-card-box).
import { macGlass } from './macGlass';
import { nativeHost } from './shell';

const EDGE = 8;

// The wrapper's class: invisible from its first frame where the app draws it
export const cardClass = `hover-card${macGlass ? ' is-native' : ''}`;

// Where the page's own view begins: under the header (and, on the Mac, the
// tab bar under it), which a card never covers
export function safeTop() {
  let top = EDGE;
  for (const el of document.querySelectorAll('.app-header, .page-header')) {
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.top < innerHeight / 3) top = Math.max(top, r.bottom + 4);
  }
  return top;
}

// `card` is the fixed wrapper, `box` the visible card inside it
export function placeCard(card, box, x, y) {
  if (!card) return;
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  let left = x + 12;
  if (left + width > innerWidth - EDGE) left = x - 12 - width;
  left = Math.max(EDGE, Math.min(left, innerWidth - width - EDGE));
  const floor = safeTop();
  let top = y - 10 - height;
  if (top < floor) top = y + 18;
  top = Math.max(floor, Math.min(top, innerHeight - height - EDGE));
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
  card.style.right = '';
  card.style.transform = '';
  if (macGlass && box) showGlass(box);
}

// The app's glass card over the page's invisible one
const styles = () => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href).filter(Boolean);
export function showGlass(box, id = 'hover') {
  const r = box.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  box.closest('.hover-card')?.classList.add('is-native');
  nativeHost?.nativePromise?.('ShellGlass', 'peek', {
    on: true,
    id,
    rect: { x: r.left, y: r.top, width: r.width, height: r.height },
    radius: parseFloat(getComputedStyle(box).borderTopLeftRadius) || 12,
    html: box.outerHTML,
    styles: styles(),
    root: document.documentElement.getAttribute('style') || '',
    bodyClass: document.body.className,
  })?.catch?.(() => {});
}

export function hideGlass(id = 'hover') {
  if (!macGlass) return;
  nativeHost?.nativePromise?.('ShellGlass', 'peek', { on: false, id })?.catch?.(() => {});
}
