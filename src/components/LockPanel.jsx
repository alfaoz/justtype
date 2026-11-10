import React, { useEffect, useRef, useState } from 'react';
import { strings } from '../strings';
import { SecretColumn } from './SecretColumn';
import { MIN_SECRET_LENGTH, normalizeSecret, normalizePhrase } from '../slateLock';

/**
 * A slate's lock, as one column (SecretColumn). Everything a task needs is
 * on the one screen; nothing is asked a step at a time.
 *
 * `setup`  choose a secret for this slate: the secret, the same again, and
 *          the password (or pin) once when `needsLogin` says the account
 *          has no lock-recovery key it opens yet. The sentence under the
 *          lines says what opens a forgotten secret. "lock it" checks the
 *          password with `onVerify` first, then calls
 *          onSubmit({ secret, login }) where login is { kind, secret }.
 * `gate`   the slate is locked: its secret opens it (onSubmit({ secret })),
 *          or "forgot it?" asks for `onForgot`. With `device` ('face id',
 *          'touch id') the phone is asked first (`onDevice`), once as the
 *          gate appears and again from its word; typing is always there.
 * `recover` when set, the gate's column asks for what opens a forgotten
 *          secret instead, in place: { ways, onVerify(via), onRecover({ via }),
 *          onClose }. `ways` says what the slate's keypair opens with; when
 *          there is more than one way a word swaps between them. What is
 *          typed is checked with onVerify, then onRecover opens the slate
 *          and takes its lock off.
 *
 * onSubmit and onRecover also get `settle`: awaited once the secret is
 * known to fit, it lets the stars drift apart before the slate arrives.
 */

// "password", "pin", or "password or pin" for a list of login kinds
const loginWord = (kinds) => {
  const s = strings.writer.lock;
  const list = [...new Set(kinds)];
  return list.length > 1 ? s.loginWords.both : s.loginWords[list[0] || 'password'];
};
// What opens a forgotten secret, as one phrase
const waysWord = ({ logins = [], phrase = false } = {}) => {
  const words = [];
  if (logins.length) words.push(loginWord(logins));
  if (phrase) words.push(strings.writer.lock.loginWords.phrase);
  return words.join(strings.writer.lock.loginWords.or);
};
// A mistake the column shows: its words, the line it is about, the lines to empty
const mistake = (message, at, clear = [at]) => Object.assign(new Error(message), { at, clear });

export function LockPanel({ mode, needsLogin = false, loginKind = 'password', ways: initialWays = null, onVerify, onSubmit, onForgot, recover = null, onCancel, device = null, onDevice, className = '' }) {
  const s = strings.writer.lock;
  const [phraseWay, setPhraseWay] = useState(false);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [notice, setNotice] = useState('');

  // The phone's face (or finger) types the secret: asked once as the gate
  // appears, the keyboard kept down while its sheet is up
  const askDevice = async () => {
    if (deviceBusy) return;
    document.activeElement?.blur?.();
    setDeviceBusy(true);
    setNotice('');
    try { await onDevice(); } catch (err) { setNotice(err?.message === 'wrong' ? s.wrong : s.failed); } finally { setDeviceBusy(false); }
  };
  const askedDevice = useRef(false);
  useEffect(() => {
    if (mode !== 'gate' || !device || askedDevice.current) return;
    askedDevice.current = true;
    askDevice();
  }, [device]);

  // A forgotten secret: the password (or the pin, or the twelve words)
  if (recover) {
    const kinds = recover.ways?.logins?.length ? recover.ways.logins : [];
    const byPhrase = phraseWay || !kinds.length;
    const word = loginWord(kinds.length ? kinds : [loginKind]);
    const pin = !byPhrase && kinds.length === 1 && kinds[0] === 'pin';
    const line = byPhrase
      ? { id: 'phrase', kind: 'phrase', label: s.phrasePlaceholder }
      : { id: 'login', kind: pin ? 'pin' : 'password', label: s.loginPlaceholder(word) };
    return (
      <SecretColumn
        className={className}
        resetKey={byPhrase ? 'recover-phrase' : 'recover-login'}
        title={s.recoverTitle}
        lines={[line]}
        message={byPhrase ? s.recoverHintPhrase : s.recoverHintLogin(word)}
        go={s.recoverGo}
        busyWord={s.recovering}
        cancel={{ label: s.cancel, onClick: recover.onClose }}
        links={recover.ways?.phrase && kinds.length > 0 ? [{ label: byPhrase ? s.useLogin(word) : s.usePhrase, onClick: () => setPhraseWay(!byPhrase) }] : []}
        validate={(v) => (byPhrase && normalizePhrase(v.phrase).split(' ').length !== 12 ? { message: s.phraseInvalid, at: 'phrase' } : null)}
        onSubmit={async (v, { settle }) => {
          const via = byPhrase ? { kind: 'phrase', secret: normalizePhrase(v.phrase) } : { kinds, secret: v.login };
          try {
            await recover.onVerify(via);
            await recover.onRecover({ via, settle });
          } catch (err) {
            const m = err?.message;
            if (m !== 'wrong phrase' && m !== 'wrong login') console.error('lock recovery failed:', err);
            throw mistake(m === 'wrong phrase' ? s.wrongPhrase : m === 'wrong login' ? s.wrongLogin(word) : s.failed, line.id);
          }
        }}
      />
    );
  }

  if (mode === 'setup') {
    const word = loginWord([loginKind]);
    const setupWays = { logins: [loginKind], phrase: false };
    const lines = [
      { id: 'secret', kind: 'secret', label: s.setupHint },
      { id: 'again', kind: 'secret', label: s.confirmHint },
    ];
    if (needsLogin) lines.push({ id: 'login', kind: loginKind === 'pin' ? 'pin' : 'password', label: s.loginPlaceholder(word) });
    return (
      <SecretColumn
        className={className}
        resetKey="setup"
        title={s.setupTitle}
        lines={lines}
        message={s.sureBody(waysWord(needsLogin ? setupWays : initialWays || setupWays))}
        go={s.lockIt}
        busyWord={s.locking}
        cancel={onCancel ? { label: s.cancel, onClick: onCancel } : null}
        validate={(v) => {
          if (normalizeSecret(v.secret).length < MIN_SECRET_LENGTH) return { message: s.tooShort, at: 'secret' };
          // Two that do not match start over from the first
          if (normalizeSecret(v.again) !== normalizeSecret(v.secret)) return { message: s.mismatch, at: 'secret', clear: ['secret', 'again'] };
          return null;
        }}
        onSubmit={async (v) => {
          // The login secret is checked here, before anything is wrapped
          // to it and before the slate is touched
          const login = needsLogin ? { kind: loginKind, secret: v.login } : null;
          if (login && onVerify) {
            try { await onVerify(login); } catch (err) {
              throw mistake(err?.message === 'wrong login' ? s.wrongLogin(word) : s.failed, 'login');
            }
          }
          try { await onSubmit({ secret: normalizeSecret(v.secret), login }); } catch (err) {
            throw mistake(err?.message === 'wrong login' ? s.wrongLogin(word) : s.failed, needsLogin ? 'login' : 'secret', []);
          }
        }}
      />
    );
  }

  const links = [];
  if (device) links.push({ label: s.useDevice(device), onClick: askDevice });
  if (onForgot) links.push({ label: s.forgot, onClick: onForgot });
  return (
    <SecretColumn
      className={className}
      resetKey="gate"
      title={s.gateTitle}
      lines={[{ id: 'secret', kind: 'secret', label: s.gateHint }]}
      notice={notice}
      onEdit={() => notice && setNotice('')}
      busy={deviceBusy}
      go={s.recoverGo}
      busyWord={s.recovering}
      cancel={onCancel ? { label: s.cancel, onClick: onCancel } : null}
      links={links}
      validate={(v) => (normalizeSecret(v.secret).length < MIN_SECRET_LENGTH ? { message: s.tooShort, at: 'secret' } : null)}
      onSubmit={async (v, { settle }) => {
        try { await onSubmit({ secret: normalizeSecret(v.secret), settle }); } catch (err) {
          throw mistake(err?.message === 'wrong' ? s.wrong : s.failed, 'secret');
        }
      }}
    />
  );
}
