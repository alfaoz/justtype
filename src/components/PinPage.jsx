import React, { useState } from 'react';
import { strings } from '../strings';
import { SecretColumn } from './SecretColumn';

/**
 * The account pin (google sign-in), as one column over the whole app:
 * nothing of the account shows until the pin is in.
 *
 * `isSetup`  choose a pin: the pin and the same again, on one screen.
 * otherwise  enter the pin. "forgot pin?" asks for the twelve words and a
 *            new pin, twice, on one screen; the words are tried when the
 *            new pin is set, as `onRecover(phrase, newPin)` always did.
 *
 * onSubmit(pin) and onRecover(phrase, newPin) also get { settle } last:
 * awaited once the pin is known to fit, it lets the stars drift apart
 * before the page goes.
 */
const sixDigits = (v) => /^\d{6}$/.test(v);
const mistake = (message, at, clear = []) => Object.assign(new Error(message), { at, clear });

export function PinPage({ onSubmit, onRecover, isSetup = true }) {
  const s = strings.pin;
  const [view, setView] = useState(isSetup ? 'setup' : 'unlock'); // 'setup' | 'unlock' | 'recovery' | 'noKey'

  const columns = {
    setup: {
      title: s.setup.title,
      lines: [{ id: 'pin', kind: 'pin', label: '' }, { id: 'again', kind: 'pin', label: s.setup.confirmLabel }],
      message: s.setup.description,
      go: s.setup.submit,
      busyWord: s.setup.saving,
      validate: (v) => {
        if (!sixDigits(v.pin)) return { message: s.errors.required, at: 'pin' };
        if (!sixDigits(v.again)) return { message: s.errors.required, at: 'again' };
        if (v.again !== v.pin) return { message: s.errors.mismatch, at: 'again', clear: ['again'] };
        return null;
      },
      onSubmit: async (v, hooks) => {
        try { await onSubmit(v.pin, hooks); } catch (err) { throw mistake(err.message || s.errors.failed, 'pin'); }
      },
    },
    unlock: {
      title: s.unlock.title,
      lines: [{ id: 'pin', kind: 'pin', label: '' }],
      go: s.unlock.submit,
      busyWord: s.unlock.unlocking,
      links: onRecover ? [{ label: s.unlock.forgotPin, onClick: () => setView('recovery') }] : [],
      validate: (v) => (sixDigits(v.pin) ? null : { message: s.errors.required, at: 'pin' }),
      onSubmit: async (v, hooks) => {
        try { await onSubmit(v.pin, hooks); } catch (err) { throw mistake(err.message || s.errors.failed, 'pin', ['pin']); }
      },
    },
    recovery: {
      title: s.recovery.title,
      lines: [
        { id: 'phrase', kind: 'phrase', label: s.recovery.placeholder },
        { id: 'pin', kind: 'pin', label: s.recovery.newPinTitle },
        { id: 'again', kind: 'pin', label: s.setup.confirmLabel },
      ],
      go: s.setup.submit,
      busyWord: s.recovery.recovering,
      cancel: { label: s.setup.back, onClick: () => setView('unlock') },
      links: [{ label: s.recovery.noKey, onClick: () => setView('noKey') }],
      validate: (v) => {
        if (v.phrase.trim().split(/\s+/).length !== 12) return { message: s.recovery.errors.invalid, at: 'phrase' };
        if (!sixDigits(v.pin)) return { message: s.errors.required, at: 'pin' };
        if (!sixDigits(v.again)) return { message: s.errors.required, at: 'again' };
        if (v.again !== v.pin) return { message: s.errors.mismatch, at: 'again', clear: ['again'] };
        return null;
      },
      onSubmit: async (v, hooks) => {
        try { await onRecover(v.phrase.trim().toLowerCase(), v.pin, hooks); } catch (err) {
          // A key that does not fit empties its line; the new pin stays typed
          const wrongKey = err.message === s.recovery.errors.invalid;
          throw mistake(err.message || s.recovery.errors.failed, wrongKey ? 'phrase' : 'pin', wrongKey ? ['phrase'] : []);
        }
      },
    },
    noKey: {
      title: s.recovery.title,
      lines: [],
      message: s.recovery.noKeyWarning,
      cancel: { label: s.setup.back, onClick: () => setView('recovery') },
    },
  };

  return (
    <div className="secret-page fixed inset-0 p-4 z-[60] bg-[var(--theme-bg)] overflow-y-auto animate-modal-overlay">
      <SecretColumn resetKey={view} {...columns[view]} />
    </div>
  );
}
