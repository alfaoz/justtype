// Native menus in the iOS shell: the page hands over the items and where
// they hang from, and iOS draws its own menu there (glass, nested, the way
// every menu on the phone looks). Resolves with the id picked, or null.
// In a browser there is no shell and the caller draws its own menu.
//
// item = { id, label, danger?, checked?, disabled?, children?: [item], inline?: true }
// `children` makes a submenu; `inline` makes a divided section instead.
//
// The plugin lives in the shell (ios/App/App/ShellMenuPlugin.swift). The
// page carries no Capacitor runtime of its own, so it talks to the plugin
// through the bridge the shell injects. Nothing here may throw at load: a
// missing bridge means no native menus, never no app.
import { useEffect, useRef } from 'react';
import { inShell, inMac, nativeHost } from './shell';
import { PUBLIC_URL } from './config';

const cap = inShell ? window.Capacitor : null;
export const canNativeMenu = Boolean(cap
  && typeof cap.nativePromise === 'function'
  && typeof cap.isPluginAvailable === 'function'
  && cap.isPluginAvailable('ShellMenu'));

// The Mac app draws the same menus as its own (mac/NativeBridge.swift), but
// it is no phone: canNativeMenu stays the phone's (long presses, the share
// sheet), canMenuPopup is either app drawing a menu. `anchor` is the element
// the menu hangs from, or a point ({ x, y }) where a right click landed.
export const canMenuPopup = canNativeMenu || inMac;

// `preview`: the Mac tells the page which row is lit as the pointer moves,
// through window.__jtMenuPreview(id), and null when the menu closes.
export async function nativeMenu(anchor, items, { preview = false } = {}) {
  const host = canNativeMenu ? cap : (inMac ? nativeHost : null);
  if (!host || !anchor) return undefined;
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, top: anchor.y, width: 0, height: 0 };
  try {
    const res = await host.nativePromise('ShellMenu', 'show', { x: r.left, y: r.top, width: r.width, height: r.height, items, preview });
    return res?.id ?? null;
  } catch (err) {
    // undefined, not null: the caller falls back to its own menu
    console.warn('native menu failed', err);
    return undefined;
  }
}

// A text file picked in the Mac's open panel ({ name, text }, or null), for
// what a file input cannot do after a native menu: it needs a press in the page
export const nativeOpenText = (types) => (inMac
  ? nativeHost.nativePromise('ShellMenu', 'openText', { types }).then((r) => (r?.text != null ? r : null)).catch(() => null)
  : Promise.resolve(null));

// A yes-or-no question as the Mac's own alert, a sheet on the window, in
// place of the page's modal (mac/NativeBridge.swift ShellAlert): while
// `open`, the Mac asks; either answer calls `close`, and yes then calls
// `onConfirm`. `macAlerts` says the page draws no modal of its own for it.
export const macAlerts = inMac;
export function useMacConfirm(open, close, { title, message, confirm, cancel, danger = false }, onConfirm) {
  const latest = useRef(null);
  latest.current = { close, onConfirm };
  useEffect(() => {
    if (!open || !inMac) return undefined;
    let live = true;
    nativeHost.nativePromise('ShellAlert', 'confirm', { title, message, confirm, cancel, danger })
      .catch(() => null)
      .then((answer) => {
        if (!live) return;
        latest.current.close();
        if (answer?.confirmed) latest.current.onConfirm();
      });
    return () => { live = false; };
  }, [open]);
}

// A slate's tags in the phone's own sheet (ShellMenuPlugin `tags`).
// Resolves with the tags the slate should carry once the sheet closes, or
// undefined when this app has no such sheet (an older build): the caller
// draws its own.
export async function nativeTags(data) {
  if (!canNativeMenu) return undefined;
  try {
    const res = await cap.nativePromise('ShellMenu', 'tags', data);
    return Array.isArray(res?.tags) ? res.tags : undefined;
  } catch {
    return undefined;
  }
}

// The writer's pill, drawn by the phone (ios/App/App/ShellPillPlugin.swift):
// the page keeps it current and listens for `shell:pick` on window
export const canNativePill = Boolean(cap
  && typeof cap.nativePromise === 'function'
  && typeof cap.isPluginAvailable === 'function'
  && cap.isPluginAvailable('ShellPill'));
// The writing menu as last sent, for handing the pill straight back to it
let lastPill = { label: '', items: [] };
export const setNativePill = (data) => { lastPill = data; return canNativePill ? cap.nativePromise('ShellPill', 'set', data).catch(() => {}) : Promise.resolve(); };
// Without a status: a message belongs to the moment it was sent
export const restoreNativePill = () => setNativePill({ ...lastPill, status: '' });
// The updates the pill's tray opens; a pick comes back as shell:nav "update:<id>"
export const setNativeUpdates = (data) => (canNativePill ? cap.nativePromise('ShellPill', 'updates', data).catch(() => {}) : Promise.resolve());
// One word in the pill's place for a page with no writing menu ({} gives it back)
export const setNativePillAction = (data) => (canNativePill ? cap.nativePromise('ShellPill', 'action', data).catch(() => {}) : Promise.resolve());
// A new slate is up after a quick new from the pill: its cover can lift
export const nativeNewSettled = () => (canNativePill ? cap.nativePromise('ShellPill', 'settled', {}).catch(() => {}) : Promise.resolve());
export const hideNativePill = () => (canNativePill ? cap.nativePromise('ShellPill', 'hide', {}).catch(() => {}) : Promise.resolve());

// In a narrow Mac window the writer's pill opens the panel the phone's pill
// opens, drawn by the app on the system's glass (mac PillPanel.swift, macOS
// 26): the page keeps its items current as it does the phone's ({ open } or
// { toggle } shows it), picks come back as `shell:pick` and the updates
// tray's as `shell:nav`
export const canMacPill = Boolean(inMac && nativeHost?.isPluginAvailable?.('ShellGlass'));
export const setMacPill = (data) => (canMacPill ? nativeHost.nativePromise('ShellGlass', 'pill', data).catch(() => {}) : Promise.resolve());
export const setMacPillUpdates = (data) => (canMacPill ? nativeHost.nativePromise('ShellGlass', 'pillUpdates', data).catch(() => {}) : Promise.resolve());

// The words at the bottom left, drawn by the phone (ShellBarPlugin): the page
// sends the words and listens for `shell:nav` on window. The same plugin
// sets the phone's light or dark for what it draws, from the theme.
export const canNativeBar = Boolean(cap
  && typeof cap.nativePromise === 'function'
  && typeof cap.isPluginAvailable === 'function'
  && cap.isPluginAvailable('ShellBar'));
// `companion`: a pill of its own beside the words ({ id, label }), or none
export const setNativeBar = (words, leftHanded = false, companion = null) => (canNativeBar ? cap.nativePromise('ShellBar', 'set', { words, leftHanded, companion }).catch(() => {}) : Promise.resolve());
export const hideNativeBar = () => (canNativeBar ? cap.nativePromise('ShellBar', 'hide', {}).catch(() => {}) : Promise.resolve());
export const setNativeAppearance = (dark) => (canNativeBar ? cap.nativePromise('ShellBar', 'appearance', { dark }).catch(() => {}) : Promise.resolve());

// Browser downloads and window.print have no browser UI in WKWebView.
// Hand exports to the system share sheet instead.
export const nativeExportText = (text, filename) => cap.nativePromise('ShellMenu', 'exportText', { text, filename });
export const nativeExportPDF = (filename) => cap.nativePromise('ShellMenu', 'exportPDF', { filename });
export const nativeExportFile = (base64, filename) => cap.nativePromise('ShellMenu', 'exportFile', { base64, filename });

// A link out through the share sheet people know from every app: the phone's
// own in the shell, the browser's on a touch screen that has one. Resolves
// with true when it went somewhere; `canShareLink` false means copy instead.
const touchShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  && typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
export const canShareLink = canNativeMenu || touchShare;
export async function shareLink(url, anchorEl = null) { return shareOut({ url }, anchorEl); }
// The same for plain text (a nearby device's code)
export async function shareText(text, anchorEl = null) { return shareOut({ text }, anchorEl); }
async function shareOut(item, anchorEl) {
  if (canNativeMenu) {
    const r = anchorEl?.getBoundingClientRect();
    const at = r ? { x: r.left, y: r.top, width: r.width, height: r.height } : {};
    return cap.nativePromise('ShellMenu', 'shareURL', { ...item, ...at }).then(res => Boolean(res?.shared)).catch(() => false);
  }
  try { await navigator.share(item); return true; } catch { return false; }
}

// The phone's own QR reader (ShellScanPlugin): the text of the first code
// it sees, or null when closed or there is no camera
export const canNativeScan = Boolean(cap && typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable('ShellScan'));
export const nativeScan = (prompt) => cap.nativePromise('ShellScan', 'scan', { prompt }).then(r => r?.text || null).catch(() => null);

// Resolve the same Tailwind status color used by the web footer to sRGB for
// UIKit, including any palette overrides. Canvas handles CSS color formats.
const statusColors = new Map();
export function nativeStatusColor(tone) {
  const css = getComputedStyle(document.documentElement).getPropertyValue(tone.replace('text-', '--color-')).trim();
  if (!statusColors.has(css)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    context.fillStyle = css || '#00c951';
    context.fillRect(0, 0, 1, 1);
    statusColors.set(css, Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3));
  }
  return statusColors.get(css);
}

// Google sign-in. On the web the server's page takes over. In the app the
// system's sign-in sheet opens it (Google refuses web views), the server sends
// the result back to justtype://auth, and the app reloads with that query so
// App.jsx exchanges the code exactly as the web does.
export async function startGoogleSignIn() {
  // The Mac app answers the same sign-in call with the Mac's sheet, without
  // claiming the rest of ShellMenu (the phone's native menus)
  const host = canNativeMenu ? cap : (inMac ? nativeHost : null);
  if (!host) { window.location.href = '/auth/google'; return; }
  const result = await host.nativePromise('ShellMenu', 'signIn', { url: `${PUBLIC_URL}/auth/google?app=1`, scheme: 'justtype' }).catch(() => null);
  if (!result?.url) return;
  const query = new URL(result.url).search;
  if (query) window.location.replace(`/${query}`);
}

// The app's own pages (a shared slate, terms, what's new), at the app's
// address or the public site's, open in place: the shell's bar takes you
// back. Any other page asking for a new window opens in Safari's sheet over
// the app. Left alone, the web view hands its own capacitor:// address to
// whatever other app claims that scheme, and loads the website itself over
// the app for a justtype.io link. /verify is about what the website serves,
// so it stays in Safari. The Mac app makes the same call natively
// (mac/MainWindow.swift appPage) and opens them as tabs.
const here = (url) => url.protocol === window.location.protocol && url.host === window.location.host;

function appPath(url) {
  const site = new URL(PUBLIC_URL);
  const ours = here(url) || (/^https?:$/.test(url.protocol) && (url.host === site.host || url.host === `www.${site.host}`));
  if (!ours) return null;
  if (/^\/(api|oauth|auth|collab|\.well-known|assets)\//.test(url.pathname) || url.pathname === '/verify' || /\.\w+$/.test(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

function openInPlace(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function openInSafari(url) {
  const out = here(url) ? `${PUBLIC_URL}${url.pathname}${url.search}${url.hash}` : url.href;
  if (!/^https?:/.test(out)) return false;
  cap.nativePromise('ShellMenu', 'openURL', { url: out }).catch(() => {});
  return true;
}

const addressOf = (href) => { try { return new URL(href, window.location.href); } catch { return null; } };

if (canNativeMenu) {
  document.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!link || e.defaultPrevented || link.hasAttribute('download')) return;
    const href = link.getAttribute('href');
    const url = href.startsWith('#') ? null : addressOf(href);
    if (!url) return;
    const path = appPath(url);
    if (path) { e.preventDefault(); openInPlace(path); return; }
    if (link.target === '_blank' && openInSafari(url)) e.preventDefault();
  });
  // Pages opened from script: a link inside a slate, a notification's link
  const open = window.open.bind(window);
  window.open = (href, ...rest) => {
    const url = href ? addressOf(String(href)) : null;
    const path = url && appPath(url);
    if (path) { openInPlace(path); return null; }
    if (url && openInSafari(url)) return null;
    return open(href, ...rest);
  };
}
