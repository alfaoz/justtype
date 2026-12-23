# justtype developer api — full reference & crypto contract

This is the complete, plain-text reference for integrating with justtype's OAuth 2.0
API, including the end-to-end-encryption contract third-party apps must follow to
read and write private slates. It is served as static markdown (no JavaScript
required) so tools, AI agents, and `curl` can read it directly.

- Base URL: `https://justtype.io`
- This document: `https://justtype.io/dev/spec.md`
- Interactive version (human): `https://justtype.io/dev`

justtype is zero-knowledge: the server never sees the plaintext of a private slate.
Identity and published content are normal REST. Private slates require a small amount
of client-side cryptography, fully specified below.

---

## 1. Concepts

A **slate** is a document. It is one of:

- **published** — world-public. Stored unencrypted (it is served to anonymous
  viewers at `/s/:shareId`). An app reads its plaintext directly.
- **private** — end-to-end encrypted under the user's master key. The server only
  holds ciphertext. An app can read/write a private slate **only** if the user
  delegates it (see §6), via per-slate key wrapping. Delegation targets a key your
  app registers **per installation** (§6), not a single shared app key — so each
  device decrypts only what is wrapped to it, and one extracted key can never read
  another user's or another install's slates.

There is one read endpoint for individual slates (`GET /api/oauth/slates/:n`); it
returns plaintext for published slates, a decryptable blob for delegated private
slates, and opaque ciphertext for private slates not shared with you.

Apps can also **create** brand-new private slates for a user without ever holding
the user's master key — the "drop box" (see §7). Each user publishes an RSA-OAEP
public key; an app encrypts a new slate to it and drops it in. The user's client
decrypts it on next unlock and adopts it as a normal private slate. A richer variant,
`create-delegated` (§9), creates the slate **already editable by the app** — useful
when you need to keep editing what you just created. Both author end-to-end-encrypted
content; `slates:write`, by contrast, only ever produces plaintext slates.

---

## 2. OAuth 2.0 flow (authorization code + PKCE)

Standard PKCE flow, S256 only. Public clients need no secret.

1. Generate a PKCE `code_verifier` (random) and `code_challenge = base64url(sha256(verifier))`.
2. Redirect the user to `GET /oauth/authorize` with query params:
   `response_type=code`, `client_id`, `redirect_uri`, `scope` (space-separated),
   `state`, `code_challenge`, `code_challenge_method=S256`. If you want private-slate
   access, also pass `device_public_key` (this install's base64-SPKI RSA-OAEP key, see
   §6) and optionally `device_name` — this registers the install during consent so
   reads work immediately and "allow full access" wraps your library before redirect.
3. The user approves on a justtype consent screen; you receive `?code=...` (and your
   `state`) at your `redirect_uri`. Codes are single-use and expire in 60 seconds.
4. Exchange the code at `POST /oauth/token`.

Always verify `state`. Tokens go in the `Authorization: Bearer <token>` header (never
cookies). Access tokens last 1 hour; refresh tokens last 90 days and rotate on every
refresh (use the new one each time).

### Redirect URIs
Registered redirect URIs are matched exactly. Allowed forms:
- `https://...` (web apps)
- `http://localhost/...` or `http://127.0.0.1/...` (desktop/dev loopback)
- Private-use URI schemes for native apps, e.g. `com.example.app://callback`
  (reverse-domain recommended, RFC 8252). `javascript:`, `data:`, `file:`,
  `blob:`, and `vbscript:` are rejected.

---

## 3. Scopes

| scope | grants |
|---|---|
| `identity` | username (and user id) |
| `email` | verified email address |
| `slates:read:public` | read published slates (title + full text) |
| `slates:read:meta` | list slates with counts/dates (private titles stay encrypted) |
| `slates:read:private` | read private slates the user shares with you (per-slate, revocable). **Also satisfies `slates:read:public`** — it is the full-read scope. Does NOT include `slates:read:meta`. |
| `slates:write` | create/edit **published** (plaintext) slates |
| `slates:create` | drop **new private (E2E) slates** into the user's account (§7). Does not grant read of anything. |
| `slates:delete` | delete slates |
| `slates:publish` | publish/unpublish slates |

Note: the **delegated write** of an *existing* private slate (§6) is authorized by
`slates:read:private`, NOT `slates:write`. **Creating** a new private slate (§7) is
authorized by `slates:create`. `slates:write` is only for plaintext/published
slates — it can never produce or edit E2E content.

The two private-slate capabilities are independent: `slates:read:private` lets you
read/edit slates the user shares **with you**; `slates:create` lets you add **new**
encrypted slates **to the user**. An app can hold either, both, or neither.

### Recommended: a full justtype integration

If you are building a real justtype client — something that behaves the way justtype
itself does, with full access to a user's writing — request this bundle:

```
identity slates:read:meta slates:read:private slates:create slates:delete slates:publish
```

| scope | what it lets your client do |
|---|---|
| `identity` | know who the user is |
| `slates:read:meta` | list the user's slates (counts, dates) to build a library view |
| `slates:read:private` | read **and edit** the private slates the user shares with you (also covers all published content) |
| `slates:create` | add brand-new **end-to-end-encrypted** slates to the user (the drop box) |
| `slates:delete` | delete slates on the user's behalf |
| `slates:publish` | publish / unpublish slates |

This is the **intended** shape of a justtype integration: end-to-end-encrypted by
default (`read:private` + `create`), with full lifecycle control (`delete`,
`publish`). The user approves it on **one** consent screen, and — because you
requested `read:private` — that same screen offers a one-tap **"allow full access to
all my private slates (current + future)"** toggle. If you passed your installation's
`device_public_key` on `/oauth/authorize` (see §6), ticking it wraps the user's whole
library to your key **during consent**, so it's readable the instant you exchange your
code. (Without a device key at authorize, it records intent and the library wraps on
the user's next sync once you register one.)

Add `slates:write` **only** if you also need to create/edit *plaintext, published*
slates directly (e.g. a blog-style publishing tool). An E2E-first client does not
need it: new private notes go through `slates:create`, and edits to shared private
notes go through the delegated write (§6) under `slates:read:private`.

Request `email` only if you actually need the address — fewer scopes, more trust.

---

## 4. Endpoints

| method | path | scope | notes |
|---|---|---|---|
| GET | `/oauth/authorize` | — | start the flow (browser redirect) |
| POST | `/oauth/token` | — | exchange code, or refresh (rotates both tokens) |
| POST | `/oauth/revoke` | — | revoke an access or refresh token |
| GET | `/api/oauth/userinfo` | identity | `{ id, username, email?, email_verified?, public_key? }` (public_key present with `slates:create`) |
| POST | `/api/oauth/devices` | slates:read:private | register THIS installation's public key (§6). Required before any private read/write. |
| GET | `/api/oauth/devices` | slates:read:private | list installs registered under this grant (`is_self` flags yours) |
| DELETE | `/api/oauth/devices/:deviceId` | slates:read:private | de-register an installation |
| GET | `/api/oauth/users/me/public-key` | slates:create | the user's RSA-OAEP public key to wrap a drop to (`null` if not generated yet) |
| POST | `/api/oauth/slates/drop` | slates:create | create a new private (E2E) slate for the user (§7) |
| POST | `/api/oauth/slates/create-delegated` | slates:create + slates:read:private | create a new private slate **already editable by your app** (§9) |
| GET | `/api/oauth/dropbox` | slates:create | drop-box sync status: keypair readiness + pending/delivered counts (§7) |
| GET | `/api/oauth/drops` | slates:create | list your drops + adoption status; `?status=pending\|adopted\|discarded` (§7) |
| GET | `/api/oauth/drops/:id` | slates:create | one drop's status + the resulting `slate_number` once adopted (§7) |
| GET | `/api/oauth/slates` | slates:read:meta | slate list + counts |
| GET | `/api/oauth/sync` | slates:read:meta | incremental sync: `?since=<ISO>` → changed + deleted (tombstones) + cursor (§8) |
| GET | `/api/oauth/slates/published` | slates:read:public | all published slates with full text |
| GET | `/api/oauth/slates/:n` | slates:read:private | published→plaintext, delegated→decryptable, else ciphertext. **Needs a registered device (§6).** |
| POST | `/api/oauth/slates/batch` | slates:read:private | read many slates at once: `{ slate_numbers }` (max 100). **Needs a registered device.** |
| GET | `/api/oauth/shared` | slates:read:private | slates delegated to **this installation**, **with `wrapped_key` + `enc_title`** (render titles without N fetches). **Needs a registered device.** |
| POST | `/api/oauth/slates` | slates:write | create a slate (published by default) |
| PUT | `/api/oauth/slates/:n` | slates:write | update a plaintext slate |
| PATCH | `/api/oauth/slates/:n/delegated` | slates:read:private | write back a delegated private slate |
| PATCH | `/api/oauth/slates/:n/publish` | slates:publish | publish/unpublish |
| DELETE | `/api/oauth/slates/:n` | slates:delete | delete |
| GET | `/api/oauth/scopes` | — | scope catalogue |

**Conventions (apply to every endpoint):** all timestamps are **ISO8601 UTC** (`2026-05-31T09:55:16.000Z`); all ids (`drop_id`, `slate_number`) are **integers**; every error is **JSON** `{ error, error_description }` — never HTML, including 404s, malformed bodies, rate limits, and upstream errors.

### Response shapes (real field names)

```
POST /oauth/token
  { access_token, token_type: "Bearer", expires_in, refresh_token, scope }

GET /api/oauth/userinfo
  { id, username, email?, email_verified?,
    public_key?, key_scheme? }            // public_key + key_scheme only with slates:create

POST /api/oauth/devices                    (scope slates:read:private)
  request:  { public_key: "<base64 SPKI>", key_scheme?: "rsa-oaep-sha256", name?: "..." }
  success:  { device_id, key_scheme }       // stamps this token; reads now resolve your install
GET /api/oauth/devices                     (scope slates:read:private)
  [ { device_id, key_scheme, name|null, created_at, last_seen_at, is_self } ]

GET /api/oauth/users/me/public-key         (scope slates:create)
  { public_key: "<base64 SPKI>" | null, key_scheme: "rsa-oaep-sha256" }

POST /api/oauth/slates/drop                 (scope slates:create)
  request:  { wrapped_key, enc_content, enc_title? }
  success:  { success: true, drop_id, status: "pending_adoption" }   // drop_id is an integer
  409:      { error: "keypair_unavailable" }   // user has no published key yet; retry later

POST /api/oauth/slates/create-delegated     (scope slates:create + slates:read:private)
  request:  { wrapped_key_user, wrapped_key_app, enc_content, enc_title?,
              word_count?, char_count?, editor_mode? }
            // editor_mode: "plain" (default) or "wysiwyg" (rich: markdown is rendered when the slate opens)
            // one content key, wrapped to the USER's public key (wrapped_key_user) AND
            // to THIS installation's registered device key (wrapped_key_app, see §6)
  success:  { success: true, slate_number, drop_id, status: "pending_adoption" }
  409:      { error: "keypair_unavailable" }   // user has no key yet (see §9)
  409:      { error: "needs_device" }          // register your install first (§6)

GET /api/oauth/drops[/:id]                   (scope slates:create)
  /:id ->  { drop_id, status, slate_number|null, created_at, adopted_at, discarded_at }
  list ->  [ { ...same... } ]   // optional ?status=pending|adopted|discarded
  // status is "pending" | "adopted" | "discarded"; slate_number is set once the user adopts.

GET /api/oauth/sync                          (scope slates:read:meta)
  ?since=<ISO8601>  ->  { changed: [ <meta rows, same shape as GET /slates> ],
                          deleted: [ { slate_number, deleted_at } ],
                          cursor, has_more }
  // omit `since` for a full baseline (all current slates, no deletes). Page while has_more,
  // passing the returned `cursor` back as the next `since`.

POST /api/oauth/slates/batch                 (scope slates:read:private)
  request:  { slate_numbers: [..] }          // max 100
  success:  { slates: [ <same per-slate shape as GET /slates/:n> ], missing: [..] }

GET /api/oauth/slates                      (scope slates:read:meta)
  [ { slate_number, is_published, share_id, title|null, title_encrypted,
      word_count, char_count, created_at, updated_at, published_at } ]

GET /api/oauth/slates/published            (scope slates:read:public)
  [ { slate_number, title, share_id, content, word_count, char_count,
      created_at, updated_at, published_at } ]

GET /api/oauth/slates/:n  — published
  { slate_number, delegated: false, published: true, title, content }   // plaintext

GET /api/oauth/slates/:n  — delegated private
  { slate_number, delegated: true, key_scheme: "rsa-oaep-sha256",
    content_scheme: "aes-256-gcm", wrapped_key, enc_content, enc_title, shared_at }

GET /api/oauth/slates/:n  — private, not shared with you
  { slate_number, delegated: false, encrypted: true, encrypted_content, note }

GET /api/oauth/slates/:n  — shared, but not yet wrapped to THIS installation
  { slate_number, delegated: false, pending_device: true, note }
  // the slate is shared with your app but the user's client hasn't re-wrapped it to
  // this install's device key yet; it appears after their next sync. Poll again.

GET /api/oauth/shared                      (scope slates:read:private)
  [ { slate_number, shared_at, key_scheme, content_scheme,
      wrapped_key, enc_title, word_count, char_count, created_at, updated_at } ]
  // Only slates already wrapped to THIS installation are listed. wrapped_key is the
  // content key wrapped to your device key; unwrap it once (your RSA private key),
  // then AES-decrypt each enc_title to render titles without fetching each slate.
  // enc_content is NOT included here — use POST /api/oauth/slates/batch for bodies.

PATCH /api/oauth/slates/:n/delegated  ->  { success: true }
  // request: { enc_content, enc_title?, word_count?, char_count?, editor_mode? }. editor_mode may also be sent alone
  // to switch how the slate opens without touching its text; it comes back in the answer
POST  /oauth/revoke                   ->  { success: true }   // body { token }, JSON or form; always 200
```

All `created_at` / `updated_at` / `published_at` / `shared_at` / `last_drop_at` /
`last_delivered_at` / `adopted_at` / `discarded_at` fields are ISO8601 UTC strings (or `null`).

### Errors
Every error is JSON `{ error, error_description }` — never an HTML page. This holds for
404s (unknown endpoint/method), malformed request bodies, rate limiting, and upstream
failures alike, so you can `JSON.parse` an error response unconditionally.

- `400 invalid_request` / `invalid_grant` — bad/expired code, PKCE mismatch, missing params, or a malformed JSON body.
- `401 invalid_client` — wrong client_id/secret. `401 invalid_token` — missing/expired/revoked bearer token.
- `403 insufficient_scope` — token lacks the required scope (`error_description` names it).
- `403` on a delegated slate — the user has not shared that slate with you.
- `404 not_found` — no such slate, drop, or endpoint.
- `409 keypair_unavailable` on `POST /api/oauth/slates/drop` (or `/create-delegated`) — the
  user has not generated an encryption keypair yet (they will on next unlock). Retry later.
- `409 needs_device` on any private read/write (`/shared`, `/slates/:n`, `/slates/batch`,
  `/slates/:n/delegated`, `/create-delegated`) — this installation has not registered a
  device key yet. `POST /api/oauth/devices` with your install's public key first (§6).
- `413` — content over 5 MB, or a grant/drop blob over 8 MB per field.
- `429 rate_limited` — too many requests. Honour the **`Retry-After`** response header
  (seconds) and back off. The body is JSON like any other error.
- A GCM "unable to authenticate data" error on decrypt is a **client-side** condition,
  not a server error — see §5.4.

---

## 5. The crypto contract

This is the exact, language-agnostic specification for private-slate content. Implement
it the same way in every language.

### 5.1 Blob format
Every encrypted blob (`enc_content`, `enc_title`, `wrapped_key`) is base64 of:

```
IV (16 bytes) || AuthTag (16 bytes) || Ciphertext
```

**The IV is 16 bytes, not the conventional 12.** This matters: some libraries
(notably Apple CryptoKit) default to or enforce a 12-byte GCM nonce and will reject
these blobs. Use an API that accepts a 16-byte nonce, or assemble the GCM call manually.

### 5.2 Algorithms
- Content/title symmetric encryption: **AES-256-GCM**, 16-byte IV, 16-byte tag.
- Per-slate content key: **32 random bytes**.
- Key wrapping to an installation: **RSA-OAEP** with **SHA-256** (`oaepHash: "sha256"`).
  Note: many RSA libraries default OAEP to SHA-1 — you must set SHA-256 explicitly
  or decryption silently produces garbage.
- Installation keypair: **RSA 2048**, public key registered (per install, §6) as
  base64 SPKI (DER). The content key is wrapped once per registered device key, so
  `wrapped_key` on a read is the copy encrypted to **your** install's key.

### 5.3 Plaintext encoding (after AES-GCM decryption)
- **Content** decrypts to JSON: `{ "content": "<the text>", "uploadedAt": "<ISO8601>" }`.
  Read `.content`. When you write, set `uploadedAt` to an ISO timestamp (informational).
- **Title** decrypts to a **raw string** (not JSON), or is absent (`null`) for untitled.

### 5.4 Key rotation (read this before writing)
The per-slate content key is **rotated whenever the user edits the slate in justtype**.
A content key you cached earlier will then fail to decrypt the latest blob, surfacing
as a GCM auth-tag failure (e.g. "unable to authenticate data"). This is **expected**,
not a bug. Always `GET /api/oauth/slates/:n` immediately before writing to obtain the
current `wrapped_key`, and use that key for the write.

### 5.5 Two-way sync
When you `PATCH .../delegated`, justtype stores your re-encrypted blob and marks the
slate as app-edited. The next time the user opens that slate in justtype, their client
decrypts your edit with their master key and merges it into their canonical copy. The
content key is stored wrapped to the user's master key (for this round-trip) and to
each registered installation key, so the round-trip works without the server ever
seeing plaintext. An edit keeps the same content key, so existing device wraps stay
valid — no re-registration needed.

### 5.6 Creating private slates (drop crypto)
Delegation (§5.1–5.5) wraps a content key to **your app's** public key — that is for
reading/editing slates the user shares with you. Creating a **new** private slate is
the mirror image: you wrap to the **user's** public key instead. Same blob format,
same algorithms (§5.1, §5.2) — only the wrap target changes.

To drop a new slate:
1. Fetch the user's public key (`GET /api/oauth/users/me/public-key`, or the
   `public_key` field of `userinfo`). If it is `null`, the user has not generated a
   keypair yet — retry after they next open justtype.
2. Generate a fresh 32-byte content key.
3. `enc_content` = AES-256-GCM of `{ "content": "<text>", "uploadedAt": "<ISO>" }`
   under the content key; `enc_title` = AES-256-GCM of the raw title string (optional).
4. `wrapped_key` = the content key, RSA-OAEP-SHA256 encrypted to the **user's** public
   key (base64 SPKI you fetched in step 1).
5. `POST /api/oauth/slates/drop` with `{ wrapped_key, enc_content, enc_title? }`.

You never see the user's master key, and justtype never sees your plaintext. After the
user's client adopts the drop it is re-keyed to their master key; the content key you
used is discarded. See §7 for the full flow, timing, and what the user experiences.

---

## 6. Delegated private slates — read & write

### Setup — register a per-installation key
There is **no shared app key**. Each installation of your app generates its **own**
RSA-2048 keypair on first run and keeps the private key locally (e.g. the OS
keychain). The matching public key (base64 SPKI) is what slates get wrapped to.

> Do **not** embed a private key in a distributed binary. It is extractable, and a
> shared key would let one copy decrypt every user's slates. Generate per install.

**Register it at authorization time (recommended).** Add `device_public_key` (and
optionally `device_name`) to your `/oauth/authorize` request:

```
GET /oauth/authorize?response_type=code&client_id=…&redirect_uri=…
      &scope=identity%20slates:read:private%20slates:create
      &code_challenge=…&code_challenge_method=S256&state=…
      &device_public_key=<base64 SPKI>&device_name=MyApp%20on%20MacBook
```

justtype registers the install as part of the approval and binds it to the token you
get from the code exchange — so private reads work **immediately**, with nothing
extra to send. Crucially, if the user also ticks **"allow full access"** on the
consent screen, their browser wraps their **entire** private library to this key
**during consent**, before redirecting back — so the moment you exchange your code,
`GET /api/oauth/shared` already returns the whole library. (If the user's browser is
locked at that instant, wrapping is deferred to their next unlock; the grant intent is
recorded either way.)

**Or register after the token exchange** (e.g. you didn't pass it at authorize, or
you're adding another install / rotating a key):

```
POST /api/oauth/devices            Authorization: Bearer <access_token>
  { "public_key": "<base64 SPKI>", "key_scheme": "rsa-oaep-sha256", "name": "MyApp on MacBook" }
  -> { "device_id": "dev_…", "key_scheme": "rsa-oaep-sha256" }
```

Either path binds the device to your token, so every later private read/write resolves
your installation automatically — **you send nothing extra** on reads. Until a device
is registered, private endpoints return `409 needs_device`. Re-registering the same
public key is idempotent (same `device_id`); a reinstall that kept its key keeps its
access. List or remove installs via `GET`/`DELETE /api/oauth/devices`.

The user can also manage sharing later in **justtype account → connected apps → manage
slate access** (allow-all, pick specific slates, or revoke). However a slate becomes
shared, call `GET /api/oauth/shared` to see what **this installation** can read and
`GET /api/oauth/slates/:n` to read each. A slate shared with your app but not yet
wrapped to this install (e.g. you registered via `POST /devices` after the fact, or a
sibling install) appears as `pending_device: true` on `GET /slates/:n` and fills in on
the user's next sync — poll, don't treat it as an error.

### Read (Node)
```js
const { privateDecrypt, createDecipheriv, constants } = require('crypto');
const PRIVATE_KEY = loadDevicePrivateKey();          // this install's local RSA private key (§6)
const b64 = (s) => Buffer.from(s, 'base64');

function aesGcmDecrypt(blob, key) {
  const d = b64(blob);
  const iv = d.subarray(0, 16), tag = d.subarray(16, 32), ct = d.subarray(32);
  const dec = createDecipheriv('aes-256-gcm', key, iv);
  dec.setAuthTag(tag);
  return Buffer.concat([dec.update(ct), dec.final()]).toString('utf8');
}

const slate = await (await fetch(`https://justtype.io/api/oauth/slates/${n}`, {
  headers: { Authorization: 'Bearer ' + accessToken }
})).json();
if (!slate.delegated) throw new Error('not shared with this app');

const contentKey = privateDecrypt(
  { key: PRIVATE_KEY, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
  b64(slate.wrapped_key));
const content = JSON.parse(aesGcmDecrypt(slate.enc_content, contentKey)).content;
const title = slate.enc_title ? aesGcmDecrypt(slate.enc_title, contentKey) : null;
```

### Write back (Node)
```js
const { privateDecrypt, createCipheriv, randomBytes, constants } = require('crypto');

function aesGcmEncrypt(plaintext, key) {
  const iv = randomBytes(16);                       // 16-byte IV (not 12)
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');  // IV||tag||ct
}

// GET first to obtain the CURRENT key (it rotates on the user's edits)
const slate = await (await fetch(`https://justtype.io/api/oauth/slates/${n}`, {
  headers: { Authorization: 'Bearer ' + accessToken }})).json();
const contentKey = privateDecrypt(
  { key: PRIVATE_KEY, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
  b64(slate.wrapped_key));

const enc_content = aesGcmEncrypt(
  JSON.stringify({ content: newText, uploadedAt: new Date().toISOString() }), contentKey);
const enc_title = newTitle ? aesGcmEncrypt(newTitle, contentKey) : null;

await fetch(`https://justtype.io/api/oauth/slates/${n}/delegated`, {
  method: 'PATCH',
  headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
  body: JSON.stringify({ enc_content, enc_title,
    word_count: newText.trim().split(/\s+/).length, char_count: newText.length })
});
```

### Read (Python)
```python
import base64, json, requests
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

priv = serialization.load_pem_private_key(os.environ["JT_PRIVATE_KEY"].encode(), None)
b64 = base64.b64decode

slate = requests.get(f"https://justtype.io/api/oauth/slates/{n}",
    headers={"Authorization": "Bearer " + access_token}).json()
assert slate["delegated"]

content_key = priv.decrypt(b64(slate["wrapped_key"]),
    padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))

def gcm_decrypt(blob):
    d = b64(blob); iv, tag, ct = d[:16], d[16:32], d[32:]
    return AESGCM(content_key).decrypt(iv, ct + tag, None).decode()  # cryptography wants ct||tag

content = json.loads(gcm_decrypt(slate["enc_content"]))["content"]
title = gcm_decrypt(slate["enc_title"]) if slate.get("enc_title") else None
```

### Read (Swift / iOS)
```swift
import Foundation
import Security
import CryptoKit

// RSA-OAEP-SHA256 unwrap via the Security framework (CryptoKit has no RSA).
func unwrapKey(_ wrapped: Data, privateKey: SecKey) -> Data? {
    var err: Unmanaged<CFError>?
    return SecKeyCreateDecryptedData(privateKey, .rsaEncryptionOAEPSHA256,
        wrapped as CFData, &err) as Data?
}

// AES-256-GCM with justtype's 16-byte IV layout: IV(16) || tag(16) || ciphertext.
// NOTE: CryptoKit's AES.GCM.Nonce is built for 12-byte nonces. On OS versions where
// AES.GCM.Nonce(data:) rejects a 16-byte nonce, use a BoringSSL/CommonCrypto GCM
// path instead — this is the most common iOS integration snag.
func gcmDecrypt(_ blob: Data, key: SymmetricKey) throws -> Data {
    let iv = blob.prefix(16)
    let tag = blob.dropFirst(16).prefix(16)
    let ct  = blob.dropFirst(32)
    let box = try AES.GCM.SealedBox(nonce: try AES.GCM.Nonce(data: iv),
                                    ciphertext: ct, tag: tag)
    return try AES.GCM.open(box, using: key)
}
// content -> JSON { content, uploadedAt }; title -> raw string.
```

### curl (auth + read)
```sh
# after exchanging the code for a token:
curl https://justtype.io/api/oauth/slates/3 -H "Authorization: Bearer $ACCESS_TOKEN"
# -> { "delegated": true, "wrapped_key": "...", "enc_content": "...", ... }
# decrypt wrapped_key (RSA-OAEP-SHA256) then enc_content (AES-256-GCM) per §5.
```

---

## 7. The drop box — creating private slates for a user

`slates:create` lets your app deposit **new end-to-end-encrypted slates** into a
user's account. You encrypt to the user's published public key; their client decrypts
on next unlock and adopts the note as a normal private slate. Neither justtype nor
your server ever sees the plaintext, and you never touch the user's master key.

### Create (Node)
```js
const { publicEncrypt, createCipheriv, randomBytes, constants } = require('crypto');
const b64 = (s) => Buffer.from(s, 'base64');

function aesGcmEncrypt(plaintext, key) {
  const iv = randomBytes(16);                         // 16-byte IV (not 12)
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');  // IV||tag||ct
}

// 1. fetch the USER's public key (base64 SPKI). null => user has no keypair yet.
const { public_key } = await (await fetch(
  'https://justtype.io/api/oauth/users/me/public-key',
  { headers: { Authorization: 'Bearer ' + accessToken } })).json();
if (!public_key) throw new Error('keypair_unavailable — retry after the user opens justtype');

// 2. fresh content key, 3. encrypt content + title under it
const contentKey = randomBytes(32);
const enc_content = aesGcmEncrypt(
  JSON.stringify({ content: text, uploadedAt: new Date().toISOString() }), contentKey);
const enc_title = title ? aesGcmEncrypt(title, contentKey) : null;

// 4. wrap the content key to the USER's RSA-OAEP-SHA256 public key
const userPub = `-----BEGIN PUBLIC KEY-----\n${public_key.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----`;
const wrapped_key = publicEncrypt(
  { key: userPub, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
  contentKey).toString('base64');

// 5. drop it
await fetch('https://justtype.io/api/oauth/slates/drop', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
  body: JSON.stringify({ wrapped_key, enc_content, enc_title })
});
```

### Create (Python)
```python
import os, json, base64, requests
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

tok = {"Authorization": "Bearer " + access_token}
pub_b64 = requests.get("https://justtype.io/api/oauth/users/me/public-key", headers=tok).json()["public_key"]
if not pub_b64:
    raise SystemExit("keypair_unavailable — retry after the user opens justtype")
user_pub = serialization.load_der_public_key(base64.b64decode(pub_b64))

content_key = os.urandom(32)
def gcm(plaintext):
    iv = os.urandom(16)                                  # 16-byte IV
    out = AESGCM(content_key).encrypt(iv, plaintext.encode(), None)  # returns ct||tag
    ct, tag = out[:-16], out[-16:]
    return base64.b64encode(iv + tag + ct).decode()      # reorder to IV||tag||ct

enc_content = gcm(json.dumps({"content": text, "uploadedAt": "2026-01-01T00:00:00Z"}))
enc_title = gcm(title) if title else None
wrapped_key = base64.b64encode(user_pub.encrypt(content_key,
    padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))).decode()

requests.post("https://justtype.io/api/oauth/slates/drop", headers=tok,
    json={"wrapped_key": wrapped_key, "enc_content": enc_content, "enc_title": enc_title})
```

### When does the note appear? (timing — set user expectations)
A drop can only be **decrypted on a device that holds the user's key** — that is the
zero-knowledge guarantee, so the server can never adopt it for them. What the server
*can* do is signal instantly. In practice:

| user's state | when the note appears |
|---|---|
| justtype open in a tab | ~1 second — the server signals the open client over SSE and it adopts immediately |
| no tab open | the next time the user opens justtype (unlocked); the drop waits, encrypted, until then |

justtype does **not** send notifications for drops — they surface silently in the
user's slate list, never as a system notification. So **don't promise users an
instant appearance** unless justtype is already open. The honest phrasing is "shows
up next time you open justtype." The note is never lost in the meantime — it waits,
encrypted to the user, until a device can open it.

To track delivery yourself, poll **`GET /api/oauth/dropbox`** (below): it tells you
how many of your drops are still `pending` vs `delivered`, so you can show your own
"synced / waiting" state instead of guessing.

### Checking sync status — `GET /api/oauth/dropbox`
Scoped to your app + the user. Reveals no slate content.

```
GET /api/oauth/dropbox            (scope slates:create)
  {
    keypair_ready: true,                 // user has a key; drops will be accepted
    public_key: "<base64 SPKI>" | null,  // same value as /users/me/public-key
    key_scheme: "rsa-oaep-sha256",
    pending: 2,                          // your drops not yet adopted by the user
    delivered: 5,                        // your drops the user has adopted (kept)
    last_drop_at: "2026-05-30T...Z",     // ISO8601 of your latest pending drop, or null
    last_delivered_at: "2026-05-30T...Z",// ISO8601 the user last adopted one, or null
    synced: false                        // true when pending == 0
  }
```

Typical uses: gate creation on `keypair_ready` (avoid a `409`); show "2 notes waiting
for you to open justtype" from `pending`; flip your UI to "all synced" when `synced`.

### Per-drop status — `GET /api/oauth/drops` and `GET /api/oauth/drops/:id`
`dropbox` gives aggregate counts; these give per-drop outcomes, so you learn exactly
**when a note you pushed went live and which `slate_number` it became** — no
content-hash guessing.

```
GET /api/oauth/drops/:id          (scope slates:create)
  { drop_id, status, slate_number | null, created_at, adopted_at, discarded_at }

GET /api/oauth/drops              (scope slates:create)   ?status=pending|adopted|discarded
  [ { drop_id, status, slate_number, created_at, adopted_at, discarded_at }, ... ]
```

`status` is `pending` (waiting for the user), `adopted` (the user kept it — `slate_number`
is now set), or `discarded` (the user rejected it). A drop row persists after
adoption/discard as a thin receipt — its encrypted blobs are dropped, but you can keep
polling its status. Poll `GET /api/oauth/drops/:id` with the `drop_id` you got from the
drop response to drive a "synced / waiting" UI per note.

### What the user sees, and what happens to the note long-term
- Adopted slates are **tagged with your app's name** ("from <app>") in the user's slate
  list, and appear silently (no notification). It is not a hidden insertion — the tag
  and the **filter-by-app** control in their slate list make every app-created note
  visible and reviewable.
- Once adopted, the note is **re-encrypted to the user's own master key** and is
  indistinguishable from one they wrote. **It is theirs permanently** — it stays even
  if the user later removes your app, and your app has no further claim on it.
- A drop the user has **not yet adopted** survives your app being revoked too (it is
  encrypted to the user, not to your app), so the user never loses a note by
  disconnecting you. They can also discard a pending drop without adopting it.

This behavior is disclosed on the consent screen when you request `slates:create`, so
users approve with the timing and permanence in mind.

---

## 8. Incremental sync — `GET /api/oauth/sync`

Instead of re-listing every slate to find what changed, sync against a cursor. You get
slates modified since the cursor, **plus tombstones for deletions**, so edits and
deletes both propagate without a full pull.

```
GET /api/oauth/sync                          (scope slates:read:meta)
  ?since=<ISO8601>   // omit for a full baseline (all current slates, no deletes)
  ->
  {
    changed: [ { slate_number, is_published, share_id, title|null, title_encrypted,
                 word_count, char_count, created_at, updated_at, published_at }, ... ],
    deleted: [ { slate_number, deleted_at }, ... ],
    cursor:  "2026-05-31T09:55:16.000Z",   // pass this back as the next ?since
    has_more: false                        // true when a page was capped — call again with cursor
  }
```

Flow:
1. First run with **no `since`** → a full baseline (`changed` = all current slates,
   `deleted` = `[]`). Store the returned `cursor`.
2. Later, call `?since=<cursor>`. Treat every `changed` entry as an upsert and every
   `deleted` entry as a removal. Save the new `cursor`.
3. While `has_more` is `true`, immediately call again with the new `cursor` to drain the
   next page before sleeping.

Notes:
- `changed` rows are the same shape as `GET /api/oauth/slates`; for a private slate the
  title stays encrypted (`title_encrypted: true`) — fetch bodies/titles via §6 / batch as
  needed.
- Timestamps are **second-resolution** and the cursor is **exclusive** (`>`). Because
  `changed` is an idempotent upsert, briefly re-seeing a boundary row across calls is
  harmless — just apply it again.
- Tombstones are retained ~90 days. A client offline longer than that must drop its
  cursor and take a fresh full baseline (step 1).

---

## 9. Create already-delegated — `POST /api/oauth/slates/create-delegated`

An ordinary drop (§7) is **write-once**: you cannot read or edit it back until the user
adopts it. `create-delegated` removes that wait — it creates a **new private slate that
is already a real, numbered slate your app can read and edit immediately**, while still
being end-to-end encrypted and owned by the user once they open justtype.

How it works: you generate **one** fresh content key and wrap it to **both** —
`wrapped_key_user` (to the user's public key, so they can adopt it later) and
`wrapped_key_app` (to **this installation's** registered device key, so you can
read/edit it now). The server creates the slate in a *pending-adoption* state and
immediately delegates it to your install; the user's client re-keys it to their master
key on next open (in place — the slate keeps its number), after which two-way sync
(§5.5) works normally. (Other installs of your app pick it up once the user adopts it
and their client wraps it to every registered device key.)

Requires **both** `slates:create` and `slates:read:private`, and a **registered device
key** (§6). Same blob format and algorithms as everywhere else (§5.1–5.2).

```
POST /api/oauth/slates/create-delegated      (scope slates:create + slates:read:private)
  request:  { wrapped_key_user, wrapped_key_app, enc_content, enc_title?,
              word_count?, char_count?, editor_mode? }
  success:  { success: true, slate_number, drop_id, status: "pending_adoption", editor_mode }
  409:      { error: "keypair_unavailable" }     // user has no published key yet; retry later
  409:      { error: "needs_device" }            // register this install first (§6)
```

Steps:
1. Generate a fresh 32-byte content key.
2. `enc_content` = AES-256-GCM of `{ "content": "...", "uploadedAt": "<ISO>" }`;
   `enc_title` = AES-256-GCM of the raw title (optional) — both under the content key.
3. `wrapped_key_user` = content key RSA-OAEP-SHA256-wrapped to the **user's** public key
   (`GET /api/oauth/users/me/public-key`).
4. `wrapped_key_app` = the **same** content key wrapped to **this installation's** device
   public key (the one you registered via `POST /api/oauth/devices`, §6).
5. `POST` it. You immediately get a `slate_number` you can `GET /api/oauth/slates/:n`
   (returns it as a delegated slate) and `PATCH .../delegated` to edit.

While the slate is still pending adoption, your delegated edits are mirrored into the
pending payload automatically (the content key is unchanged, so the user's wrap stays
valid) — so the user adopts whatever you last wrote. Track adoption via `GET
/api/oauth/drops/:id` (§7): once `status` is `adopted`, the user owns it and ordinary
two-way sync continues. If the user **discards** it before adopting, the pending slate is
removed and the drop shows `status: "discarded"`.

---

## 10. Native apps (iOS/Android/desktop)

- Use a private-use redirect scheme (`com.example.app://callback`) or a claimed
  HTTPS universal/app link. Both are accepted; register the exact URI at `/dev`.
- Drive the browser step with the platform's OAuth view (`ASWebAuthenticationSession`
  on iOS, Custom Tabs on Android).
- The OAuth/identity half needs no crypto. Only private-slate read/write does — see §5,
  and mind the 16-byte IV note for CryptoKit.

---

## 11. Integration checklist (end to end)

A full justtype client, in order. Each step links to the section that specifies it.

1. **Register** your app at `https://justtype.io/dev` (or `POST /api/oauth/clients`).
   Request the full bundle from §3: `identity slates:read:meta slates:read:private
   slates:create slates:delete slates:publish`. Registering with `slates:read:private`
   generates your RSA-2048 keypair — **store the private key PEM** (shown once).
2. **Implement the OAuth flow** (§2): PKCE S256, exchange code at `/oauth/token`,
   store + rotate refresh tokens, always verify `state`.
3. **Read the user's library:** `GET /api/oauth/slates` (meta list, §4) and
   `GET /api/oauth/slates/:n` per slate. Published → plaintext; delegated private →
   decrypt per §5/§6; not-shared private → opaque (ask the user to share).
4. **Get private slates shared with you** (§6): the user can grant all of them in one
   tap on the consent screen, or later in their account. Poll `GET /api/oauth/shared`.
5. **Edit a shared private slate** (§6): GET it for the current `wrapped_key`,
   re-encrypt under that same content key, `PATCH .../delegated`.
6. **Create new private slates** (§7): fetch the user's public key, wrap a fresh
   content key to it, `POST /api/oauth/slates/drop`. Handle `409 keypair_unavailable`
   by retrying later. Poll `GET /api/oauth/dropbox` for sync status (keypair
   readiness, pending vs delivered) to drive your own "synced / waiting" UI.
7. **Manage lifecycle:** `DELETE /api/oauth/slates/:n` (§4) and
   `PATCH /api/oauth/slates/:n/publish` (§4).
8. **Respect the model:** never expect the server to reveal plaintext of a private
   slate or any key; surface drop timing honestly ("shows up next time you open
   justtype"); tell users that `slates:write` content is plaintext-on-server, while
   `slates:create` content is end-to-end encrypted.

If you implement steps 1–7 correctly, your client is a first-class justtype app:
end-to-end encrypted, two-way syncing, with full lifecycle control — exactly how
justtype itself treats a user's writing.
