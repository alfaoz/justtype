// Slates by name, for the command palette and for `@` in the rich editor.
// Titles are end-to-end encrypted, so they are decrypted here on the device
// and kept in memory for the session only; offline, the list this device
// last saw stands in.
import { API_URL } from './config';
import { decryptTitle, unwrapKey } from './crypto';
import { getSlateKey } from './keyStore';
import { getCachedList } from './offlineStore';
import { capTitle } from './titles';

let cache = { userId: null, rows: [], at: 0 };
let inflight = null;

async function withTitles(rows, userId) {
  const master = await getSlateKey(userId).catch(() => null);
  const out = [];
  for (const row of rows || []) {
    if (row.deleted_at || row.shared || typeof row.slate_number !== 'number') continue;
    let title = row.title;
    if (!title && row.encrypted_title && master) {
      try {
        const key = row.is_collab && row.collab_wrapped_key ? await unwrapKey(row.collab_wrapped_key, master) : master;
        title = await decryptTitle(row.encrypted_title, key);
      } catch { title = null; }
    }
    title = capTitle((title || '').replace(/^#{1,6}\s+/, '').trim());
    if (title) out.push({ ...row, title });
  }
  return out.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
}

// Every slate with its title, newest first. Fresh at most every half minute.
export async function slateTitles(userId, { fresh = false } = {}) {
  if (!userId) return [];
  if (!fresh && cache.userId === userId && Date.now() - cache.at < 30000) return cache.rows;
  if (!inflight) {
    inflight = (async () => {
      let rows = null;
      try {
        const res = await fetch(`${API_URL}/slates`, { credentials: 'include' });
        if (res.ok) rows = await res.json();
      } catch { rows = null; }
      if (!Array.isArray(rows)) rows = (await getCachedList(userId).catch(() => null))?.rows || [];
      const titled = await withTitles(rows, userId);
      cache = { userId, rows: titled, at: Date.now() };
      return titled;
    })().finally(() => { inflight = null; });
  }
  return inflight;
}

// One slate as this session last saw it (its title, when, how long), for a
// link's hover card
export const knownSlate = (n) => cache.rows.find((r) => r.slate_number === n) || null;

// What was already decrypted this session, without waiting
export const knownTitles = (userId) => (cache.userId === userId ? cache.rows : []);

// The best matches for what was typed: the start of the title first, then
// the start of a word, then anywhere, then the letters in order. Nothing
// typed: the newest.
export function matchSlates(rows, query, limit = 6) {
  const q = (query || '').toLowerCase().trim();
  if (!q) return rows.slice(0, limit);
  const scored = [];
  for (const row of rows) {
    const t = row.title.toLowerCase();
    let score = 0;
    if (t.startsWith(q)) score = 100;
    else if (t.includes(` ${q}`)) score = 80;
    else if (t.includes(q)) score = 60;
    else {
      let i = 0;
      for (const ch of t) if (ch === q[i]) i++;
      if (i === q.length) score = 30;
    }
    if (score) scored.push({ row, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.row);
}
