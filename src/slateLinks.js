import { makePref } from './pref';

// A link from one slate to another: an ordinary markdown link to the slate's
// own address, `[title](/slate/12)`, made with `@` in the rich editor or the
// palette. The writer opens it; a public page shows only its words (the
// slate behind it is the owner's), and exports keep only the title.
export const SLATE_PATH = /^\/slate\/(\d+)$/;

export const slateNumberOf = (url) => {
  const m = SLATE_PATH.exec((url || '').trim());
  return m ? Number(m[1]) : null;
};

// A slate's name as a link's words: its first forty or so letters, cut at a
// word (a title is the slate's first line, which can be a whole paragraph)
export const linkLabel = (title, max = 40) => {
  const words = String(title).replace(/\s+/g, ' ').trim();
  if (words.length <= max) return words;
  const cut = words.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space >= max / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
};

export const slateLink = (title, n) =>
  `[${linkLabel(title).replace(/([[\]\\])/g, '\\$1')}](/slate/${n})`;

export const unlinkSlates = (text) =>
  (text || '').replace(/\[((?:\\.|[^\]\\])*)\]\(\/slate\/\d+\)/g, (m, words) => words.replace(/\\([[\]\\])/g, '$1'));

// Open a slate from anywhere in the page (App.jsx listens)
export const openSlate = (n, { tab = false } = {}) =>
  window.dispatchEvent(new CustomEvent('jt:open-slate', { detail: { n, tab } }));

// Where a followed slate link opens (account, accessibility): a new tab, or
// this one; ⌘ (ctrl) on the click does the other. The phone has no tabs.
export const slateLinksPref = makePref({ key: 'justtype-slate-links', values: ['new tab', 'this tab'], fallback: 'new tab', inApp: false });
export const followSlateLink = (n, other = false) =>
  openSlate(n, { tab: (slateLinksPref.get() === 'new tab') !== other });
