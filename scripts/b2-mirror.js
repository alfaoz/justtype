// Copies every live prod slate file out of B2 into a dated folder: names,
// ids and bytes, read only, nothing on B2 is touched. Run from the app root
// before a prod deploy: `node scripts/b2-mirror.js`, then keep a copy off
// the VPS.
//
// A B2 file id never changes its bytes, so each file is kept once in
// backups/b2-cache/<fileId> and a later mirror takes it from there,
// downloading only what was uploaded since the last one. Every file, kept or
// fresh, must match the sha1 B2 lists for it: a kept copy that does not is
// fetched again, never trusted. Downloads run several at a time.
require('dotenv').config();
process.chdir(require('path').join(__dirname, '..'));
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const B2 = require('backblaze-b2');

const PARALLEL = 16;
const TRIES = 3;
const CACHE = path.join('backups', 'b2-cache');
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
// B2 lists "unverified:<sha1>" when the hash came at the end of the upload
// and "none" for large files sent in parts
const listedSha1 = (f) => {
  const m = /^(?:unverified:)?([0-9a-f]{40})$/.exec(f.contentSha1 || '');
  return m ? m[1] : null;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b2 = new B2({ applicationKeyId: process.env.B2_APPLICATION_KEY_ID, applicationKey: process.env.B2_APPLICATION_KEY });
  await b2.authorize();
  const bucketId = process.env.B2_BUCKET_ID;
  const prefix = `${process.env.B2_PREFIX || ''}slates/`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const dir = path.join('backups', `b2-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(CACHE, { recursive: true });
  const files = [];
  let startFileName;
  do {
    const r = await b2.listFileNames({ bucketId, prefix, maxFileCount: 1000, startFileName });
    files.push(...r.data.files);
    startFileName = r.data.nextFileName;
  } while (startFileName);

  // A refused download is tried again (B2 answers 503 when it is busy); a
  // 404 means the file was deleted after the listing
  const download = async (fileId) => {
    for (let i = 1; ; i++) {
      try {
        const r = await b2.downloadFileById({ fileId, responseType: 'arraybuffer' });
        return Buffer.from(r.data);
      } catch (e) {
        if (i >= TRIES || e.response?.status === 404) throw e;
        await wait(500 * i);
      }
    }
  };

  // A file deleted between the listing and its download is noted and
  // skipped: one object going is not a reason to have no backup
  const missing = [];
  const entries = new Array(files.length);
  let downloaded = 0;
  const copy = async (f, i) => {
    const want = listedSha1(f);
    const kept = path.join(CACHE, f.fileId);
    let buf = null;
    try {
      buf = fs.readFileSync(kept);
      if (want && sha1(buf) !== want) buf = null;
    } catch { buf = null; }
    if (!buf) {
      try {
        buf = await download(f.fileId);
      } catch (e) {
        missing.push({ fileName: f.fileName, fileId: f.fileId, why: e.response?.status || e.message });
        return;
      }
      if (want && sha1(buf) !== want) {
        missing.push({ fileName: f.fileName, fileId: f.fileId, why: 'sha1 does not match the listing' });
        return;
      }
      fs.writeFileSync(`${kept}.part`, buf);
      fs.renameSync(`${kept}.part`, kept);
      downloaded++;
    }
    fs.writeFileSync(path.join(dir, f.fileName.replace(/\//g, '__')), buf);
    entries[i] = { fileName: f.fileName, fileId: f.fileId, size: buf.length, sha1: sha1(buf), uploadTimestamp: f.uploadTimestamp };
  };
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      await copy(files[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker));

  // The cache holds only what is live now; anything older is in the earlier
  // mirrors' archives. Only file ids this listing no longer has are dropped,
  // and nothing outside backups/b2-cache is touched.
  const live = new Set(files.map((f) => f.fileId));
  for (const name of fs.readdirSync(CACHE)) {
    if (!live.has(name.replace(/\.part$/, '')) || name.endsWith('.part')) fs.rmSync(path.join(CACHE, name), { force: true });
  }

  const manifest = entries.filter(Boolean);
  const bytes = manifest.reduce((n, e) => n + e.size, 0);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ takenAt: new Date().toISOString(), prefix, count: manifest.length, bytes, downloaded, missing, files: manifest }, null, 2));
  console.log(`${dir}: ${manifest.length} files, ${bytes} bytes, ${downloaded} downloaded${missing.length ? `, ${missing.length} gone while copying` : ''}`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
