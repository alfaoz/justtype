// A file opened with the Mac app (mac/Sources/Justtype/Files.swift): the
// tab's writer edits the file itself, and nothing about it reaches the
// account. The page holds only the tab's handle, given to it before its
// first script, and with it asks the app to read the file, save over it,
// keep a version on this Mac, or let it go. No path ever reaches the page.
import { inMac, nativeHost } from './shell';

export const fileTab = inMac && typeof window.__jtFile === 'string' ? window.__jtFile : null;

const call = (method, args) => nativeHost.nativePromise('ShellFile', method, args);

// { name, text, version, from?, held? } or { gone, name, held? }; `from`
// is the app that handed the file over
export const fileRead = (handle) => call('read', { handle });
// { saved, version }, { conflict, text, version }, { gone } or { error }
export const fileSave = (handle, text, base) => call('save', { handle, text, base });
export const fileHold = (handle, text, base, baseText) => call('hold', { handle, text, base, baseText });
export const fileClose = (handle) => call('close', { handle }).catch(() => {});

// Markdown opens in the rich editor, as an imported .md does
export const richFile = (name) => /\.(md|markdown)$/i.test(name || '');
