import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Writer } from './components/Writer';
import { SlateManager } from './components/SlateManager';
import { PublicViewer } from './components/PublicViewer';
import { AuthModal } from './components/AuthModal';
import { Account } from './components/Account';
import { ManageSubscription } from './components/ManageSubscription';
import { NotFound } from './components/NotFound';
import { WhatsNewModal } from './components/WhatsNewModal';
import { CommandPalette } from './components/CommandPalette';
import { slateLink } from './slateLinks';
import { DevPortal } from './components/DevPortal';
import { AuthorizeShare } from './components/AuthorizeShare';
import { Feedback } from './components/Feedback';
import { Verify } from './components/Verify';
import { Status } from './components/Status';
import { WhatsNew } from './components/WhatsNew';
import { CollabJoin } from './components/CollabJoin';
import { RecoveryKeyModal } from './components/RecoveryKeyModal';
import { PinPage } from './components/PinPage';
import { API_URL } from './config';
import { generateRecoveryPhrase, generateSalt, deriveKey, wrapKey, unwrapKey } from './crypto';
import { saveSlateKey, getSlateKey, deleteSlateKey } from './keyStore';
import { recoverLostSlates } from './slateRecovery';
import { wordlist } from './bip39-wordlist';
import { strings } from './strings';
import pages from './pages.json';
import { applyThemeVariables, themeExists, fetchAndMergePreferences, fetchPreferences, deviceDefaultTheme } from './themes';
import { ensureUserKeypair, clearUserPrivateKey } from './userKeys';
import { startDropRealtime, stopDropRealtime, onAccountEvent } from './dropRealtime';
import { withViewTransition } from './viewTransition';
import { reportNetworkFailure, reportNetworkSuccess } from './connectivity';
import { relock, ensureLockRecovery, rewrapLockRecovery } from './slateLock';
import { findTodaySlate, todayLine, DAILY_TAG } from './today';
import { filesFromDataTransfer, itemsFromFiles, importItems } from './importer';
import { Ico, PenIcon, SlatesIcon, UserIcon } from './components/icons';
import { useIcons } from './iconsPref';
import { useToast } from './components/Toast';
import { inShell, inMac, nativeHost } from './shell';
import { fileTab, fileClose } from './macFile';
import { useGlassUnder } from './macBackdrop';
import { leftyMode } from './lefty';
import { canNativeBar, canNativePill, canMacPill, setNativeBar, setNativeUpdates, setMacPillUpdates, setNativePillAction, hideNativePill, nativeNewSettled, restoreNativePill, startGoogleSignIn, macAlerts, useMacConfirm } from './shellMenu';

// The Mac app's page, fetched only when someone opens /mac
const MacPage = lazy(() => import('./components/MacPage'));

// Carries the release it announces, so a future version announces itself by
// bumping this one constant.
// Per release: a device that dismissed the last card must not silence this one
const WHATS_NEW_SEEN_KEY = `justtype-whats-new-seen-${strings.whatsNewModal.version}`;


// In the app the writer eases in like the other pages, so trading places with
// my slates glides both ways. The writer is heavy to mount, and a CSS entrance
// would spend itself before the first paint, so it starts two frames in. The
// web keeps its writer as it was.
function ShellWriterEnter({ children }) {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    let second;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setEntered(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []);
  return <div className={`h-full writer-enter${entered ? ' writer-entered' : ''}`}>{children}</div>;
}
const WriterEnter = inShell ? ShellWriterEnter : ({ children }) => children;

export default function App() {
  // Every view change tells the phone's dock first (dockAheadRef, below): the
  // page's own effects only run once the next view has rendered, and the
  // writer takes long enough to render that the dock would change late.
  const dockAheadRef = useRef(null);
  const [view, setViewState] = useState('writer');
  const setView = (next) => { dockAheadRef.current?.(next); setViewState(next); }; // 'writer' | 'slates' | 'account' | 'manage-subscription' | 'public' | 'notfound'

  // The tab title follows the view. The server puts the same words in the
  // html on first load (server/seo.js); the public viewer names its slate.
  useEffect(() => {
    if (view === 'public') return;
    const page = Object.values(pages.pages).find((entry) => entry.view === view);
    const name = page ? page.title : pages.views[view];
    // A tab in the Mac app is named by what it holds, not by the app: the
    // writer names its slate itself (Writer.jsx)
    if (inMac) {
      if (view !== 'writer') document.title = name ? `${name} | ${pages.brand}` : pages.brand;
      return;
    }
    document.title = name ? `${name} · ${pages.brand}` : pages.home.title;
  }, [view]);
  // Token state is now just a marker - actual auth is via HttpOnly cookie
  // We check if user might be logged in based on stored username
  const [token, setToken] = useState(localStorage.getItem('justtype-username') ? 'checking' : null);
  const [username, setUsername] = useState(localStorage.getItem('justtype-username'));
  const icons = useIcons();
  const [userId, setUserId] = useState(localStorage.getItem('justtype-user-id'));
  // Bumped whenever app-created drops are adopted, to refresh the slate list.
  const [dropRefreshKey, setDropRefreshKey] = useState(0);
  // Import: a file picker from the palette, or files dropped anywhere
  const importInputRef = useRef(null);
  const [dropping, setDropping] = useState(false);
  const dragDepthRef = useRef(0);
  const [showToast, toastNode] = useToast();
  const runImport = async (files) => {
    if (!token || !files?.length) return;
    let items = [];
    try { items = await itemsFromFiles(files); } catch { items = []; }
    if (!items.length) { showToast(strings.slates.importer.nothing); return; }
    try {
      const { created } = await importItems(userId, items, (a, b) => { if (b > 1) showToast(strings.slates.importer.working(a, b), { hold: 60000 }); });
      showToast(strings.slates.importer.done(created));
      setDropRefreshKey(k => k + 1);
      if (view !== 'slates') { setView('slates'); window.history.pushState({}, '', '/slates'); }
    } catch (err) {
      showToast(err?.message === 'locked' ? strings.slates.importer.locked : strings.slates.importer.failed);
    }
  };
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const onDragEnter = (e) => { if (!token || !hasFiles(e)) return; e.preventDefault(); dragDepthRef.current++; setDropping(true); };
  const onDragOver = (e) => { if (!token || !hasFiles(e)) return; e.preventDefault(); };
  const onDragLeave = (e) => { if (!token || !hasFiles(e)) return; dragDepthRef.current = Math.max(0, dragDepthRef.current - 1); if (!dragDepthRef.current) setDropping(false); };
  const onDrop = async (e) => {
    if (!token || !hasFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDropping(false);
    runImport(await filesFromDataTransfer(e.dataTransfer));
  };
  // Collab slate opened from the "shared with you" list (slates.id, not slate_number)
  const [sharedSlateId, setSharedSlateId] = useState(null);
  const [email, setEmail] = useState(localStorage.getItem('justtype-email'));
  const [emailVerified, setEmailVerified] = useState(localStorage.getItem('justtype-email-verified') === 'true');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showWhatsNewModal, setShowWhatsNewModal] = useState(false);
  const [resumeVerifyEmail, setResumeVerifyEmail] = useState(null);
  // OAuth login gate: when a logged-out user is sent to /login?gate=... from an
  // OAuth authorize request, we open the auth modal and bounce back to consent
  // once they finish (and any recovery-key / PIN steps are done).
  const [oauthGate, setOauthGate] = useState(null);
  const [oauthAppName, setOauthAppName] = useState('');
  const [showRepublishModal, setShowRepublishModal] = useState(false);
  const [showGoogleSuccessModal, setShowGoogleSuccessModal] = useState(false);
  const [showGoogleErrorModal, setShowGoogleErrorModal] = useState(false);
  const [pendingRecoveryPhrase, setPendingRecoveryPhrase] = useState(null);
  const [recoveryKeyPending, setRecoveryKeyPending] = useState(false);
  const [pendingMigrationKey, setPendingMigrationKey] = useState(null); // Google users needing PIN setup
  const [showPinSetup, setShowPinSetup] = useState(false);
  // Google user abandoned E2E migration and the one-time key is gone from this
  // device — only a fresh Google sign-in can re-release it for PIN setup.
  const [needsGoogleReauth, setNeedsGoogleReauth] = useState(false);
  const [googleErrorType, setGoogleErrorType] = useState('');
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showPaymentSuccessModal, setShowPaymentSuccessModal] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState(null);
  const [authProvider, setAuthProvider] = useState(localStorage.getItem('justtype-auth-provider') || 'local');
  const [currentSlate, setCurrentSlate] = useState(null);
  const [zenMode, setZenMode] = useState(false);
  const [showLoginNudge, setShowLoginNudge] = useState(false);
  const [loginNudgeDismissed, setLoginNudgeDismissed] = useState(false);
  const writerRef = useRef(null);
  const lastSlateRef = useRef(null); // Track last working slate when switching views
  const googleExchangeStartedRef = useRef(false); // One-time auth code must be spent exactly once
  const blankSlateContentRef = useRef(''); // Preserve blank slate content when navigating
  const writerScrollRef = useRef(0); // Preserve writer scroll position
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  // The iOS shell's keyboard: up or not (src/shell.js says)
  const [keyboardUp, setKeyboardUp] = useState(false);
  // The writer holds a new slate with words and no first save yet
  const [unsavedDraft, setUnsavedDraft] = useState(false);
  // The Mac's tab for a file opened with the app (macFile.js): the writer is
  // on the file until a slate or a new one is put in it
  const [fileDoc, setFileDoc] = useState(fileTab ? { handle: fileTab } : null);
  const fileDocRef = useRef(fileDoc);
  fileDocRef.current = fileDoc;
  const lefty = leftyMode.use();
  // The Mac app asks before it quits or hides its window: the writer's text
  // goes to the device's queue first, and uploads from there
  useEffect(() => {
    if (!inMac) return undefined;
    window.__jtFlush = () => Promise.resolve(writerRef.current?.saveBeforeNavigate?.());
    return () => { delete window.__jtFlush; };
  }, []);
  // The Mac's menu bar runs the command palette's commands
  // (mac/AppMenu.swift): the latest handler, so a command sees this render
  const commandRef = useRef(null);
  useEffect(() => {
    if (!inMac) return undefined;
    window.__jtMenu = (action, payload) => commandRef.current?.({ action, payload });
    return () => { delete window.__jtMenu; };
  }, []);
  // A link to another slate was followed (slateLinks.js): opened here, or in
  // a tab of its own (the Mac's, or the browser's; the phone has none)
  const openLinkedRef = useRef(null);
  useEffect(() => {
    const on = (e) => openLinkedRef.current?.(e.detail);
    window.addEventListener('jt:open-slate', on);
    return () => window.removeEventListener('jt:open-slate', on);
  }, []);
  // "select slates" from the Mac's menu: my slates opens with select on
  const [selectRequest, setSelectRequest] = useState(0);

  useEffect(() => {
    if (!inShell) return undefined;
    const on = (e) => setKeyboardUp(e.detail.height > 0);
    window.addEventListener('shell:keyboard', on);
    return () => window.removeEventListener('shell:keyboard', on);
  }, []);
  // The phone's own bar at the bottom left (ShellBarPlugin): the header's
  // words, or `done` while the keyboard is up; taps come back as shell:nav
  const wordsFor = (view) => !canNativeBar ? null : keyboardUp
    ? [{ id: 'done', label: strings.app.keyboardDone, active: true }]
    // The feedback page's back takes the bar (its send takes the pill)
    : view === 'feedback'
      ? [{ id: 'back', label: strings.feedback.cancel, active: false }]
    : view === 'whats-new'
      ? [{ id: 'back', label: strings.whatsNew.back, active: false }]
    : token
      // my slates sits next to the pill; lefty mirrors the pair
      ? [
        { id: 'account', label: strings.app.tabs.account, active: view === 'account' },
        { id: 'toggle', label: view === 'writer' || view === 'shared' ? strings.app.tabs.slates : strings.app.tabs.writer, active: false },
      ][lefty === 'on' ? 'reverse' : 'slice']()
      : [{ id: 'login', label: strings.app.tabs.login, active: false }];
  const barWords = wordsFor(view);
  // A new slate's first save: its own pill beside done, on the inner side
  // (after it, saves are automatic and my slates takes its place)
  const companionFor = (view) => (!keyboardUp || view !== 'writer' || !token ? null
    : unsavedDraft ? { id: 'save', label: strings.writer.buttons.save }
    : { id: 'toggle', label: strings.app.tabs.slates });
  const barCompanion = companionFor(view);
  const barKey = barWords ? JSON.stringify([barWords, barCompanion]) : '';
  useEffect(() => { if (barWords) setNativeBar(barWords, lefty === 'on', barCompanion); }, [barKey, lefty]);
  // The list has no writing menu: its `+ new slate` takes the pill's place.
  // The feedback page keeps its own send there (Feedback.jsx).
  useEffect(() => {
    if (view === 'feedback') return;
    setNativePillAction(view === 'slates' ? { id: 'new', label: strings.slates.newSlate } : {});
    // What's new has nothing for the pill to do: only back, in the bar
    if (view === 'whats-new') hideNativePill();
  }, [view]);
  // The same, sent the moment the view is set; the effects above repeat it
  // once the page has rendered, which the phone takes as no change
  dockAheadRef.current = (next) => {
    if (next === view) return;
    const words = wordsFor(next);
    if (words) setNativeBar(words, lefty === 'on', companionFor(next));
    if (next === 'feedback') return;
    setNativePillAction(next === 'slates' ? { id: 'new', label: strings.slates.newSlate } : {});
    if (next === 'whats-new') hideNativePill();
    // The writing menu takes the pill back straight away, as it last was
    if (next === 'writer' || next === 'shared') restoreNativePill();
  };
  const navRef = useRef(null);
  navRef.current = (id) => {
    if (id === 'done') document.activeElement?.blur?.();
    // From beside done too: the keyboard goes with the writer
    else if (id === 'toggle') { document.activeElement?.blur?.(); handleToggleView(); }
    else if (id === 'account') handleAccountToggle();
    else if (id === 'login') setShowAuthModal(true);
    else if (id === 'new') handleNewSlate().finally(nativeNewSettled);
    // The same save as the writing menu's
    else if (id === 'save') window.dispatchEvent(new CustomEvent('shell:pick', { detail: { id: 'save' } }));
    else if (id === 'back') { window.history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); }
    else if (id === 'updates') markNotificationsRead();
    else if (id.startsWith('update:')) {
      const n = notifications.find(x => String(x.id) === id.slice(7));
      if (n) openNotificationLink(n.link);
    }
  };
  useEffect(() => {
    // The Mac's pill panel sends its updates tray here too
    if (!canNativeBar && !canMacPill) return undefined;
    const on = (e) => { const id = e.detail?.id ?? e.id; if (id) navRef.current(id); };
    window.addEventListener('shell:nav', on);
    return () => window.removeEventListener('shell:nav', on);
  }, []);
  const notificationRef = useRef(null);
  const notificationPanelRef = useRef(null);
  // On the Mac the list stands on the system's glass (macBackdrop.js)
  useGlassUnder(showNotifications, notificationPanelRef, () => setShowNotifications(false));

  // Initialize theme on mount - this ensures CSS variables are set for all pages
  // including special pages like /verify, /status, /cli that don't render Writer
  useEffect(() => {
    const savedTheme = localStorage.getItem('justtype-theme') || deviceDefaultTheme();
    // Validate theme exists, fallback to the device default if not
    const themeToApply = themeExists(savedTheme) ? savedTheme : deviceDefaultTheme();
    applyThemeVariables(themeToApply);
  }, []);

  // First open for someone who already had an account: say what changed,
  // once per account. The account remembers which announcement was dismissed
  // (preferences); this device keeps a copy so the check is free next time,
  // and a device that dismissed it before the account could remember tells
  // the account instead of asking again. Signed-in only, writer view only
  // (so it never lands on top of /join, /verify or an auth flow).
  // The account is told once: after that (or once it has said it knows)
  // this device keeps a note per account and sends nothing more
  const whatsNewToldKey = (id) => `${WHATS_NEW_SEEN_KEY}-told-${id}`;
  const noteWhatsNewTold = (id) => { try { localStorage.setItem(whatsNewToldKey(id), '1'); } catch (e) { /* ignore */ } };
  const markWhatsNewSeen = (id = userId) => {
    try { localStorage.setItem(WHATS_NEW_SEEN_KEY, '1'); } catch (e) { /* ignore */ }
    try { if (id && localStorage.getItem(whatsNewToldKey(id))) return; } catch (e) { /* ignore */ }
    fetch(`${API_URL}/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ whatsNewSeen: strings.whatsNewModal.version }),
    }).then((r) => { if (r.ok && id) noteWhatsNewTold(id); }).catch(() => {});
  };

  useEffect(() => {
    if (!token || token === 'checking') return;
    if (view !== 'writer') return;
    let seenHere = false;
    try { seenHere = Boolean(localStorage.getItem(WHATS_NEW_SEEN_KEY)); } catch (e) { return; }
    if (seenHere) { markWhatsNewSeen(); return; }
    let cancelled = false;
    let timer = null;
    fetchPreferences()
      .then((prefs) => {
        if (cancelled) return;
        if (prefs && prefs.whatsNewSeen === strings.whatsNewModal.version) {
          try { localStorage.setItem(WHATS_NEW_SEEN_KEY, '1'); } catch (e) { /* ignore */ }
          if (userId) noteWhatsNewTold(userId);
          return;
        }
        if (!prefs) return; // could not ask: never nag on a guess
        timer = setTimeout(() => setShowWhatsNewModal(true), 700);
      })
      .catch(() => {});
    return () => { cancelled = true; clearTimeout(timer); };
  }, [token, view]);

  const dismissWhatsNew = () => {
    markWhatsNewSeen();
    setShowWhatsNewModal(false);
  };

  // On every authenticated device, preserve any origin-local incident copies
  // before normal use. E2E copies are decrypted only after the user unlocks.
  // The drop box still starts only when a master key is present.
  useEffect(() => {
    if (!userId || token === 'checking' || !token) return;
    let cancelled = false;
    (async () => {
      try {
        const masterKey = await getSlateKey(userId);
        recoverLostSlates(userId, masterKey).catch((e) => console.warn('slate recovery failed', e));
        if (!masterKey || cancelled) return;
        await ensureUserKeypair(userId, masterKey);
        if (cancelled) return;
        startDropRealtime(userId, masterKey, () => setDropRefreshKey((k) => k + 1));
      } catch (e) {
        console.warn('drop box init failed', e);
      }
    })();
    return () => { cancelled = true; stopDropRealtime(); };
  }, [userId, token, showPinSetup]);

  // Setup global login nudge trigger for Writer component
  useEffect(() => {
    const triggerNudge = () => {
      if (!showLoginNudge && !loginNudgeDismissed && !token) {
        setShowLoginNudge(true);
      }
    };

    window.triggerLoginNudge = triggerNudge;

    return () => {
      delete window.triggerLoginNudge;
    };
  }, [token, showLoginNudge, loginNudgeDismissed]);

  // Fetch current user data on mount to verify session and update user info
  useEffect(() => {
    const fetchUserData = async () => {
      // No early return on missing local state: a signup abandoned at the email
      // verification step leaves a valid session cookie but no localStorage user,
      // and we want to resume that session (and its verification prompt).
      //
      // Except on a Google callback load: the exchange effect is about to set
      // the session cookie and fetch /auth/me itself. Probing here races it,
      // and the guaranteed 401 (no cookie yet) can land after the exchange
      // succeeds and wipe the fresh login state, so a brand-new Google user
      // finished PIN setup looking logged out.
      if (new URLSearchParams(window.location.search).get('googleAuth') === 'success') return;
      try {
        const response = await fetch(`${API_URL}/auth/me`, {
          credentials: 'include' // Use HttpOnly cookie for auth
        });

        if (response.ok) {
          reportNetworkSuccess();
          const userData = await response.json();

          // If user needs encryption migration, force re-login to trigger it
          if (userData.requiresMigration) {
            try {
              await fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include' });
            } catch (e) { /* ignore */ }
            setToken(null);
            setUsername(null);
            setEmail(null);
            setEmailVerified(false);
            localStorage.removeItem('justtype-username');
            localStorage.removeItem('justtype-user-id');
            localStorage.removeItem('justtype-email');
            localStorage.removeItem('justtype-email-verified');
            localStorage.removeItem('justtype-auth-provider');
            setShowAuthModal(true);
            return;
          }

          setToken('authenticated'); // Confirm we're authenticated
          setUsername(userData.username);
          setUserId(userData.id);
          setEmail(userData.email);
          setEmailVerified(userData.email_verified);
          setAuthProvider(userData.auth_provider || 'local');
          localStorage.setItem('justtype-auth-provider', userData.auth_provider || 'local');
          localStorage.setItem('justtype-username', userData.username);
          localStorage.setItem('justtype-user-id', userData.id);
          localStorage.setItem('justtype-email', userData.email);
          localStorage.setItem('justtype-email-verified', userData.email_verified);

          // Fetch and merge theme preferences from server
          const prefs = await fetchAndMergePreferences();
          if (prefs.success && prefs.theme) {
            applyThemeVariables(prefs.theme);
          }

          // If the user left mid-signup before entering their email code, resume
          // the verification prompt instead of leaving them in limbo
          if (!userData.email_verified) {
            setResumeVerifyEmail(userData.email);
            setShowAuthModal(true);
          }

          // If recovery key was never shown to user, redirect to account to regenerate
          if (userData.recoveryKeyPending) {
            setView('account');
            setRecoveryKeyPending(true);
          }

          // Check if E2E user needs to unlock with PIN (missing IndexedDB key)
          if (userData.e2eMigrated && userData.id) {
            const existingKey = await getSlateKey(userData.id);
            if (!existingKey) {
              setShowPinSetup(true);
            }
          }

          // Google user needing first-time PIN setup (not yet migrated). The
          // migration key was saved to IndexedDB when the Google auth code was
          // exchanged — if it's still on this device (they closed the PIN modal
          // mid-setup), resume setup with it. Otherwise only a fresh Google
          // sign-in re-releases the legacy key.
          if (userData.needsPinSetup) {
            const migrationKey = await getSlateKey(userData.id);
            if (migrationKey) {
              setPendingMigrationKey(migrationKey);
              setShowPinSetup(true);
            } else {
              setNeedsGoogleReauth(true);
            }
          }
        } else if (response.status === 401 || response.status === 403) {
          // Session is invalid, clear everything
          setToken(null);
          setUsername(null);
          setEmail(null);
          setEmailVerified(false);
          localStorage.removeItem('justtype-username');
          localStorage.removeItem('justtype-user-id');
          localStorage.removeItem('justtype-email');
          localStorage.removeItem('justtype-email-verified');
          localStorage.removeItem('justtype-auth-provider');
        }
      } catch (err) {
        console.error('Failed to fetch user data:', err);
        reportNetworkFailure();
      }
    };

    fetchUserData();
  }, []);

  // Once an OAuth-gated user is authenticated, return them to the consent screen.
  // We wait until any post-auth steps (recovery key, PIN setup) are cleared so they
  // are never skipped, then hand back to the server via the signed gate.
  useEffect(() => {
    if (!oauthGate || !token) return;
    if (pendingRecoveryPhrase || showPinSetup) return;
    window.location.href = `/oauth/continue?gate=${encodeURIComponent(oauthGate)}`;
  }, [oauthGate, token, pendingRecoveryPhrase, showPinSetup]);

  // Fetch notifications when authenticated: once when the session is known,
  // again when the account's event stream says one arrived, when the tab
  // comes back after a minute or more, and every five minutes while it is
  // in view (the stream is not open in the app, nor before the account's
  // key is on this device)
  const notificationsFetchedAtRef = useRef(0);
  const fetchNotifications = async () => {
    notificationsFetchedAtRef.current = Date.now();
    try {
      const response = await fetch(`${API_URL}/notifications`, {
        credentials: 'include'
      });
      if (response.ok) {
        const data = await response.json();
        setNotifications(data.notifications || []);
        setUnreadCount((data.notifications || []).filter(n => !n.is_read).length);
      }
    } catch (err) {
      console.error('Failed to fetch notifications:', err);
    }
  };

  useEffect(() => {
    if (token && token !== 'checking') {
      fetchNotifications();
      const offEvents = onAccountEvent((e) => { if (e.type === 'notifications') fetchNotifications(); });
      const onVisible = () => {
        if (document.visibilityState === 'visible' && Date.now() - notificationsFetchedAtRef.current > 60 * 1000) fetchNotifications();
      };
      document.addEventListener('visibilitychange', onVisible);
      const interval = window.setInterval(() => { if (document.visibilityState === 'visible') fetchNotifications(); }, 5 * 60 * 1000);
      return () => {
        offEvents();
        document.removeEventListener('visibilitychange', onVisible);
        window.clearInterval(interval);
      };
    }
  }, [token]);

  // Close notifications dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notificationRef.current && !notificationRef.current.contains(e.target)) {
        setShowNotifications(false);
      }
    };
    if (showNotifications) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showNotifications]);

  // Opening the list marks everything in it read: one request for all of
  // them (200 at most each), one per notification where the server is older
  const markNotificationsRead = async () => {
    const unread = notifications.filter(n => !n.is_read);
    if (!unread.length) return;
    const one = (n) => fetch(`${API_URL}/notifications/${n.id}/read`, { method: 'POST', credentials: 'include' });
    for (let i = 0; i < unread.length; i += 200) {
      const batch = unread.slice(i, i + 200);
      const res = await fetch(`${API_URL}/notifications/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ids: batch.map(n => n.id) }),
      });
      if (res.status === 404) await Promise.all(batch.map(one));
    }
    setNotifications(prev => prev.map(n => ({ ...n, is_read: 1 })));
    setUnreadCount(0);
  };

  const handleOpenNotifications = () => {
    setShowNotifications(!showNotifications);
    if (!showNotifications) markNotificationsRead();
  };

  const openNotificationLink = (link) => {
    if (!link) return;
    if (link.startsWith('/')) {
      window.history.pushState({}, '', link);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } else {
      window.open(link, '_blank');
    }
  };

  // The pill's tray keeps its own copy of the list, so it opens at once
  // (the phone's, and the Mac's panel in a narrow window)
  useEffect(() => {
    if (!canNativePill && !canMacPill) return;
    (canNativePill ? setNativeUpdates : setMacPillUpdates)({
      title: token ? strings.notifications.title : '',
      empty: strings.notifications.empty,
      unread: unreadCount > 0,
      items: notifications.map(n => ({
        id: n.id, title: n.title, message: n.message, link: n.link || '',
        date: new Date(n.created_at).toLocaleDateString(),
      })),
    });
  }, [notifications, unreadCount, token]);

  // Check if viewing public slate or admin console or specific slate
  useEffect(() => {
    const handleRoute = () => {
      // Normalize path: remove trailing slash (except for root)
      let path = window.location.pathname;
      if (path.length > 1 && path.endsWith('/')) {
        path = path.slice(0, -1);
      }
      if (path.startsWith('/s/')) {
        setView('public');
      } else if (path === '/terms') {
        // Redirect to published system slate
        window.location.href = '/s/terms';
        return;
      } else if (path === '/privacy') {
        // Redirect to published system slate
        window.location.href = '/s/privacy';
        return;
      } else if (path === '/limits') {
        // Redirect to published system slate
        window.location.href = '/s/limits';
        return;
      } else if (path === '/project') {
        // Redirect to published system slate
        window.location.href = '/s/project';
        return;
      } else if (path.startsWith('/slate/')) {
        const slateId = path.split('/slate/')[1];
        if (slateId && token) {
          // Slates created offline carry a local id until they sync
          const n = slateId.startsWith('local-') ? slateId : parseInt(slateId);
          // A file's tab takes the slate in place of its file
          if (fileDocRef.current) leaveFile();
          // The same slate again (this runs again when the session check
          // comes back) keeps its object, so the writer does not load it twice
          setCurrentSlate((prev) => (prev && prev.slate_number === n ? prev : { slate_number: n }));
          setView('writer');
        }
      } else if (path === '/slates') {
        if (!token) {
          // Redirect to home and show login modal if not authenticated
          setView('writer');
          setShowAuthModal(true);
          window.history.pushState({}, '', '/');
        } else {
          setView('slates');
        }
      } else if (path.startsWith('/shared/')) {
        const sharedId = parseInt(path.split('/shared/')[1]);
        if (!token) {
          setView('writer');
          setShowAuthModal(true);
          window.history.pushState({}, '', '/');
        } else if (sharedId) {
          setSharedSlateId(sharedId);
          setView('shared');
        } else {
          setView('notfound');
        }
      } else if (path === '/account') {
        if (!token) {
          // Redirect to home and show login modal if not authenticated
          setView('writer');
          setShowAuthModal(true);
          window.history.pushState({}, '', '/');
        } else {
          setView('account');
        }
      } else if (path === '/manage-subscription') {
        setView('manage-subscription');
      } else if (path === '/authorize/share') {
        setView('authorize-share');
      } else if (path === '/login') {
        // OAuth login gate: a logged-out user was sent here from /oauth/authorize
        // to sign in / sign up through the familiar justtype modal, then returns
        // to the consent screen. The signed `gate` carries the return target.
        const params = new URLSearchParams(window.location.search);
        const gate = params.get('gate');
        setView('writer');
        if (gate) {
          setOauthGate(gate);
          setOauthAppName(params.get('app') || '');
          setShowAuthModal(true);
        }
      } else if (path === '/dev') {
        setView('dev');
      } else if (path === '/feedback') {
        setView('feedback');
      } else if (path === '/verify') {
        setView('verify');
      } else if (path === '/status') {
        setView('status');
      } else if (path === '/mac') {
        setView('mac');
      } else if (path === '/whats-new') {
        setView('whats-new');
      } else if (path.startsWith('/join/')) {
        setView('collab-join');
      } else if (path === '/') {
        setCurrentSlate(null);
        setView('writer');
      } else {
        // Unknown route - show 404
        setView('notfound');
      }
    };

    handleRoute();

    // Listen for browser back/forward
    window.addEventListener('popstate', handleRoute);
    return () => window.removeEventListener('popstate', handleRoute);
  }, [token]);

  // Restore blank slate content and scroll position when returning to writer view
  useEffect(() => {
    if (view === 'writer') {
      // Restore blank slate content
      if (!currentSlate && !fileDocRef.current && blankSlateContentRef.current && writerRef.current) {
        setTimeout(() => {
          if (writerRef.current && blankSlateContentRef.current) {
            writerRef.current.setContent(blankSlateContentRef.current);
          }
        }, 50);
      }
      // Restore scroll position
      if (writerScrollRef.current > 0) {
        setTimeout(() => {
          const textarea = document.querySelector('textarea');
          if (textarea) {
            textarea.scrollTop = writerScrollRef.current;
          }
        }, 100);
      }
    }
  }, [view, currentSlate]);

  // ESC key to close overlay views (slates, account) and return to writer
  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        if (showNotifications) {
          e.preventDefault();
          setShowNotifications(false);
          return;
        }
        if (showAuthModal) {
          e.preventDefault();
          setShowAuthModal(false);
          return;
        }
        if (view === 'slates' || view === 'account') {
          e.preventDefault();
          // Navigate back to writer
          if (lastSlateRef.current) {
            setCurrentSlate(lastSlateRef.current);
            window.history.pushState({}, '', `/slate/${lastSlateRef.current.slate_number}`);
          } else {
            window.history.pushState({}, '', '/');
          }
          setView('writer');
        }
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [view, showAuthModal, showNotifications]);

  // Cmd+K to open command palette
  useEffect(() => {
    const handleCmdK = (e) => {
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      if (cmdOrCtrl && e.key === 'k') {
        e.preventDefault();
        setShowCommandPalette(prev => !prev);
      }
    };

    window.addEventListener('keydown', handleCmdK);
    return () => window.removeEventListener('keydown', handleCmdK);
  }, []);

  // Handle Google OAuth callback and payment status
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const googleAuth = urlParams.get('googleAuth');
    const tokenFromOAuth = urlParams.get('token');
    const usernameFromOAuth = urlParams.get('username');
    const emailFromOAuth = urlParams.get('email');
    const emailVerifiedFromOAuth = urlParams.get('emailVerified');
    const isNewUser = urlParams.get('isNewUser');
    const payment = urlParams.get('payment');

    // Handle payment success/cancelled
    if (payment === 'success') {
      setShowPaymentSuccessModal(true);

      // Clean URL first
      window.history.replaceState({}, '', '/');

      // The payment's webhook upgrades the account; the writer asks for the
      // plan again once it is back (see its supporter tier). The tier a
      // checkout once left here for a test upgrade is no longer used.
      localStorage.removeItem('justtype-pending-tier');
    } else if (payment === 'cancelled') {
      // Just clean URL, no modal needed
      localStorage.removeItem('justtype-pending-tier');
      window.history.replaceState({}, '', '/');
    }

    if (googleAuth === 'success') {
      const authCode = urlParams.get('code');
      // The code is one-time; a second effect invocation (StrictMode) would
      // burn it on a 401 and silently drop the login.
      if (authCode && !googleExchangeStartedRef.current) {
        googleExchangeStartedRef.current = true;
        // Exchange one-time code for session (cookie set by server)
        fetch(`${API_URL}/auth/exchange-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ code: authCode })
        })
          .then(response => response.json())
          .then(async (data) => {
            if (data.user) {
              setToken('authenticated');
              setUsername(data.user.username);
              setUserId(data.user.id);
              setEmail(data.user.email);
              setEmailVerified(data.user.email_verified);
              setShowAuthModal(false);
              localStorage.setItem('justtype-user-id', data.user.id);

              // Handle E2E migration for Google users
              if (data.migrationSlateKey) {
                const keyBytes = Uint8Array.from(atob(data.migrationSlateKey), c => c.charCodeAt(0));
                await saveSlateKey(data.user.id, keyBytes);
                // Google users need to set a PIN to wrap their key
                setPendingMigrationKey(keyBytes);
                setShowPinSetup(true);
              }

              if (data.isNewUser && !data.migrationSlateKey) {
                // New Google user: generate slate key, prompt for PIN
                const { generateSlateKey } = await import('./crypto');
                const newSlateKey = await generateSlateKey();
                await saveSlateKey(data.user.id, newSlateKey);
                setPendingMigrationKey(newSlateKey);
                setShowPinSetup(true);
              }

              return fetch(`${API_URL}/auth/me`, { credentials: 'include' });
            }
          })
          .then(response => response && response.json())
          .then(async (userData) => {
            if (userData && userData.username) {
              setAuthProvider(userData.auth_provider || 'local');
              localStorage.setItem('justtype-auth-provider', userData.auth_provider || 'local');
              localStorage.setItem('justtype-username', userData.username);
              localStorage.setItem('justtype-user-id', userData.id);
              localStorage.setItem('justtype-email', userData.email);
              localStorage.setItem('justtype-email-verified', userData.email_verified);

              if (userData.recoveryKeyPending) {
                setView('account');
                setRecoveryKeyPending(true);
              }

              // Check if E2E user needs to unlock with PIN (missing IndexedDB key after storage clear)
              if (userData.e2eMigrated && userData.id) {
                const existingKey = await getSlateKey(userData.id);
                if (!existingKey) {
                  setShowPinSetup(true);
                }
              }

              // Fetch and merge theme preferences from server
              const prefs = await fetchAndMergePreferences();
              if (prefs.success && prefs.theme) {
                applyThemeVariables(prefs.theme);
              }
            }
          })
          .catch(err => {
            console.error('Code exchange failed:', err);
            setGoogleErrorType('generic');
            setShowGoogleErrorModal(true);
          });
      }
      // Clean URL parameters
      window.history.replaceState({}, '', '/');
    } else if (googleAuth === 'account_exists') {
      console.error('Google OAuth failed: account exists with password');
      setGoogleErrorType('account_exists');
      setShowGoogleErrorModal(true);
      window.history.replaceState({}, '', '/');
    } else if (googleAuth === 'error') {
      console.error('Google OAuth authentication failed');
      setGoogleErrorType('generic');
      setShowGoogleErrorModal(true);
      window.history.replaceState({}, '', '/');
    }
  }, []); // Run once on mount, will detect URL params

  const handleAuth = async (authData) => {
    // Token is now in HttpOnly cookie, we just track auth state
    setToken('authenticated');
    setUsername(authData.user.username);
    setUserId(authData.user.id);
    setEmail(authData.user.email);
    setEmailVerified(authData.user.email_verified);
    // Only store non-sensitive user info in localStorage for display
    localStorage.setItem('justtype-username', authData.user.username);
    localStorage.setItem('justtype-user-id', authData.user.id);
    localStorage.setItem('justtype-email', authData.user.email);
    localStorage.setItem('justtype-email-verified', authData.user.email_verified);
    setShowAuthModal(false);

    // Fetch and merge theme preferences from server
    const prefs = await fetchAndMergePreferences();
    if (prefs.success && prefs.theme) {
      applyThemeVariables(prefs.theme);
    }

    // Show recovery key modal if provided (new signup or migration)
    if (authData.recoveryPhrase) {
      // A fresh signup has no "before" to compare against, so the v4
      // announcement would be meaningless noise on their very first slate.
      if (authData.isNewUser) {
        markWhatsNewSeen(authData.user.id);
      }
      setPendingRecoveryPhrase(authData.recoveryPhrase);
    } else {
      // Check if recovery key was never shown (previous migration)
      try {
        const response = await fetch(`${API_URL}/auth/me`, { credentials: 'include' });
        if (response.ok) {
          const userData = await response.json();
          setAuthProvider(userData.auth_provider || 'local');
          localStorage.setItem('justtype-auth-provider', userData.auth_provider || 'local');
          if (userData.recoveryKeyPending) {
            setView('account');
            setRecoveryKeyPending(true);
          } else {
            setRecoveryKeyPending(false);
          }
        }
      } catch (e) { /* ignore */ }
    }
  };

  const confirmLogout = () => {
    setShowLogoutConfirm(true);
  };

  const handleLogout = async () => {
    setShowLogoutConfirm(false);

    // Tear down drop-box real-time delivery and forget the recovered private key.
    stopDropRealtime();
    clearUserPrivateKey(userId);

    // Clear slate key from IndexedDB
    if (userId) {
      try {
        await deleteSlateKey(userId);
      } catch (err) {
        console.error('Failed to clear slate key:', err);
      }
    }

    // Delete session from database (cookie sent automatically)
    if (token) {
      try {
        await fetch(`${API_URL}/auth/logout`, {
          method: 'POST',
          credentials: 'include'
        });
      } catch (err) {
        console.error('Logout error:', err);
        // Continue with local logout even if API call fails
      }
    }

    relock();

    // Clear local state and storage
    setToken(null);
    setUsername(null);
    setUserId(null);
    setEmail(null);
    setEmailVerified(false);
    localStorage.removeItem('justtype-username');
    localStorage.removeItem('justtype-user-id');
    localStorage.removeItem('justtype-email');
    localStorage.removeItem('justtype-email-verified');
    localStorage.removeItem('justtype-auth-provider');
    setCurrentSlate(null);
    setView('writer');
    window.history.pushState({}, '', '/');
  };
  const logoutTexts = strings.account.sessions.logoutConfirm;
  useMacConfirm(showLogoutConfirm, () => setShowLogoutConfirm(false), {
    title: logoutTexts.title,
    message: authProvider === 'google' || authProvider === 'both' ? `${logoutTexts.message} ${logoutTexts.pinWarning}` : logoutTexts.message,
    confirm: logoutTexts.confirm,
    cancel: logoutTexts.cancel,
  }, handleLogout);

  const handleSelectSlate = async (slate) => {
    await leaveFile();
    // Check if current slate needs republish
    if (writerRef.current && writerRef.current.needsRepublish()) {
      setPendingNavigation({ type: 'selectSlate', data: slate });
      setShowRepublishModal(true);
      return;
    }

    // Save current slate if it has unsaved changes
    if (writerRef.current) {
      await writerRef.current.saveBeforeNavigate();
    }
    setCurrentSlate(slate);
    setView('writer');
    setZenMode(false); // Reset zen mode when switching slates
    window.history.pushState({}, '', `/slate/${slate.slate_number}`);
  };

  const handleOpenAsNewSlate = async (text) => {
    // If the current slate would prompt a republish, let the normal flow own
    // that decision rather than silently seeding content into the wrong slate.
    if (writerRef.current?.needsRepublish?.()) {
      handleNewSlate();
      return;
    }
    await handleNewSlate({ after: () => setTimeout(() => writerRef.current?.setContent?.(text), 0) });
  };

  // A new slate over one that is not saved yet and holds words: asked first
  // (save it, discard it, or keep writing). `after` runs once the new slate
  // is there, whichever way it got there.
  const [newSlateAsk, setNewSlateAsk] = useState(null);
  // Off the file: its words go into it first, then the app lets it go and
  // the tab is an ordinary one. True when there was a file.
  const leaveFile = async () => {
    const f = fileDocRef.current;
    if (!f) return false;
    await writerRef.current?.saveBeforeNavigate?.();
    writerRef.current?.letFileGo?.();
    fileClose(f.handle);
    fileDocRef.current = null;
    setFileDoc(null);
    return true;
  };
  const handleNewSlate = async ({ asked = false, after = null } = {}) => {
    const leftFile = await leaveFile();
    // Check if current slate needs republish
    if (writerRef.current && writerRef.current.needsRepublish()) {
      setPendingNavigation({ type: 'newSlate' });
      setShowRepublishModal(true);
      return false;
    }
    if (asked !== true && !leftFile && view === 'writer' && !currentSlate && writerRef.current?.getContent?.()?.trim()) {
      setNewSlateAsk({ after: typeof after === 'function' ? after : null });
      return false;
    }

    // Save current slate if there are unsaved changes
    if (writerRef.current && currentSlate && token) {
      await writerRef.current.saveBeforeNavigate();
    }

    // Clear content
    if (writerRef.current && writerRef.current.clearContent) {
      writerRef.current.clearContent();
    }

    // Create new slate and reset nudge states
    setCurrentSlate(null);
    blankSlateContentRef.current = '';
    setShowLoginNudge(false);
    setLoginNudgeDismissed(false);
    setView('writer');
    window.history.pushState({}, '', '/');
    if (typeof after === 'function') after();
    return true;
  };
  const answerNewSlate = async (choice) => {
    const ask = newSlateAsk;
    setNewSlateAsk(null);
    if (!ask || choice === 'keep') return;
    if (choice === 'save') {
      try { await writerRef.current?.saveSlate?.(); } catch { return; }
    }
    await handleNewSlate({ asked: true, after: ask.after });
  };
  useEffect(() => {
    if (!newSlateAsk || !inMac) return undefined;
    let live = true;
    const t = strings.newSlateAsk;
    nativeHost.nativePromise('ShellAlert', 'confirm', token
      ? { title: t.title, message: t.message, confirm: t.save, cancel: t.keep, other: t.discard }
      : { title: t.titleOut, message: t.messageOut, confirm: t.discard, cancel: t.keep, danger: true })
      .catch(() => null)
      .then((answer) => {
        if (!live) return;
        if (answer?.confirmed) answerNewSlate(token ? 'save' : 'discard');
        else if (answer?.other) answerNewSlate('discard');
        else answerNewSlate('keep');
      });
    return () => { live = false; };
  }, [newSlateAsk]);

  const handleToggleView = async () => {
    // Check if current slate needs republish
    if (view === 'writer' && writerRef.current && writerRef.current.needsRepublish()) {
      setPendingNavigation({ type: 'toggleView' });
      setShowRepublishModal(true);
      return;
    }

    if (view === 'writer') {
      // Save scroll position before switching
      const textarea = document.querySelector('textarea');
      if (textarea) {
        writerScrollRef.current = textarea.scrollTop;
      }

      // Only save if there's a currentSlate (existing slate)
      // Don't save blank slates - just preserve content locally
      if (writerRef.current) {
        if (currentSlate || fileDocRef.current) {
          await writerRef.current.saveBeforeNavigate();
        } else {
          // Preserve blank slate content without saving to server
          const content = writerRef.current.getContent();
          if (content) {
            blankSlateContentRef.current = content;
          }
        }
      }

      // Switching from writer to slates
      lastSlateRef.current = currentSlate;
      setView('slates');
      setZenMode(false);
      window.history.pushState({}, '', '/slates');
    } else if (view === 'shared') {
      // Shared slates live-sync through the relay — nothing to save here.
      setView('slates');
      setZenMode(false);
      window.history.pushState({}, '', '/slates');
    } else if (view === 'slates' || view === 'account' || view === 'manage-subscription') {
      // Switching from slates/account/manage-subscription to writer - restore last slate
      if (lastSlateRef.current) {
        setCurrentSlate(lastSlateRef.current);
        window.history.pushState({}, '', `/slate/${lastSlateRef.current.slate_number}`);
      } else {
        window.history.pushState({}, '', '/');
      }
      setView('writer');
      setZenMode(false);
    }
  };

  const handleRepublishModalContinue = async () => {
    setShowRepublishModal(false);

    // Execute the pending navigation
    if (pendingNavigation) {
      const { type, data } = pendingNavigation;
      setPendingNavigation(null);

      if (type === 'selectSlate') {
        // Save current slate if it has unsaved changes
        if (writerRef.current) {
          await writerRef.current.saveBeforeNavigate();
        }
        setCurrentSlate(data);
        setView('writer');
        setZenMode(false);
        window.history.pushState({}, '', `/slate/${data.slate_number}`);
      } else if (type === 'newSlate') {
        if (writerRef.current) {
          await writerRef.current.saveBeforeNavigate();
        }
        setCurrentSlate(null);
        setView('writer');
        window.history.pushState({}, '', '/');
      } else if (type === 'toggleView') {
        if (writerRef.current) {
          if (currentSlate || fileDocRef.current) {
            await writerRef.current.saveBeforeNavigate();
          } else {
            const content = writerRef.current.getContent();
            if (content) {
              blankSlateContentRef.current = content;
            }
          }
        }
        if (view === 'writer') {
          lastSlateRef.current = currentSlate;
          setView('slates');
          setZenMode(false);
          window.history.pushState({}, '', '/slates');
        }
      }
    }
  };

  const handleRepublishModalCancel = () => {
    setShowRepublishModal(false);
    setPendingNavigation(null);
  };

  // Command palette execute handler
  const handleCommandExecute = async (cmd) => {
    switch (cmd.action) {
      case 'IMPORT':
        importInputRef.current?.click();
        break;

      case 'TODAY': {
        // Today's slate, opened at its end, or a new one that starts with the date
        let found = null;
        try { found = await findTodaySlate(userId); } catch { found = null; }
        if (found) {
          writerRef.current?.requestCaretEnd?.();
          await handleSelectSlate(found);
        } else {
          await handleNewSlate({ after: () => setTimeout(() => {
            writerRef.current?.setPendingTags?.([DAILY_TAG]);
            writerRef.current?.setContent?.(`${todayLine()}\n\n`);
          }, 0) });
        }
        break;
      }

      case 'NEW_SLATE':
        handleNewSlate();
        break;

      case 'GLASS_SETTINGS':
        if (inMac) nativeHost.nativePromise('ShellGlass', 'tuning', {}).catch(() => {});
        break;

      case 'NEW_TAB':
        if (inMac) window.open('/', '_blank');
        break;

      case 'NAVIGATE_WHATS_NEW':
        if (view === 'writer') lastSlateRef.current = currentSlate;
        setView('whats-new');
        window.history.pushState({}, '', '/whats-new');
        break;

      case 'NAVIGATE_FEEDBACK':
        if (view === 'writer') lastSlateRef.current = currentSlate;
        setView('feedback');
        window.history.pushState({}, '', '/feedback');
        break;

      // Quick capture on the Mac (a shortcut from any app, or text another
      // app sends): the writer with the caret in a blank slate, the text in
      // it. A new slate that already holds unsaved words is never wiped:
      // it is where the writing goes, the text after it.
      case 'QUICK_SLATE': {
        const text = cmd.payload || '';
        const draft = view === 'writer' && !currentSlate && !fileDocRef.current ? (writerRef.current?.getContent?.() ?? '') : null;
        if (draft === null) {
          await handleNewSlate({ after: text ? () => setTimeout(() => writerRef.current?.setContent?.(text), 0) : null });
        } else if (text) {
          writerRef.current?.setContent?.(draft.trim() ? `${draft.replace(/\s+$/, '')}\n\n${text}` : text);
        }
        setTimeout(() => writerRef.current?.focusEnd?.(), 50);
        break;
      }

      // The file this tab has open changed on disk: another app wrote it,
      // moved it, or it went (mac/Sources/Justtype/Files.swift)
      case 'FILE_CHANGED': {
        let change = null;
        try { change = JSON.parse(cmd.payload || 'null'); } catch { change = null; }
        if (change && fileDocRef.current) writerRef.current?.fileChanged?.(change);
        break;
      }

      case 'NAVIGATE_SLATES':
        if (view === 'writer') {
          lastSlateRef.current = currentSlate;
          if (fileDocRef.current) await writerRef.current?.saveBeforeNavigate?.();
        }
        setView('slates');
        setZenMode(false);
        window.history.pushState({}, '', '/slates');
        break;

      case 'EXPORT_MENU':
        writerRef.current?.openExportMenu?.();
        break;

      case 'PALETTE':
        setShowCommandPalette(true);
        break;

      case 'SELECT_SLATES':
        if (view === 'writer') {
          lastSlateRef.current = currentSlate;
          if (fileDocRef.current) await writerRef.current?.saveBeforeNavigate?.();
        }
        setView('slates');
        setZenMode(false);
        window.history.pushState({}, '', '/slates');
        setSelectRequest(n => n + 1);
        break;

      case 'NAVIGATE_ACCOUNT':
        if (view === 'writer') {
          lastSlateRef.current = currentSlate;
        }
        setView('account');
        setZenMode(false);
        window.history.pushState({}, '', '/account');
        break;

      case 'SAVE':
        if (writerRef.current) {
          writerRef.current.saveSlate?.();
        }
        break;

      case 'SHARE':
        if (writerRef.current) {
          writerRef.current.openPublishMenu?.();
        }
        break;

      case 'COLLAB':
        if (writerRef.current) {
          writerRef.current.openCollab?.();
        }
        break;

      case 'HISTORY':
        if (writerRef.current) {
          writerRef.current.openHistory?.();
        }
        break;

      case 'EXPORT':
        if (writerRef.current) {
          writerRef.current.exportAs?.(cmd.payload);
        }
        break;

      case 'SET_THEME':
        if (writerRef.current) {
          writerRef.current.setTheme?.(cmd.payload);
        }
        break;

      case 'TOGGLE_EDITOR':
        if (writerRef.current) {
          writerRef.current.toggleEditorMode?.();
        }
        break;

      case 'TOGGLE_ZEN':
        if (view === 'writer') {
          setZenMode(prev => !prev);
        }
        break;

      case 'SET_FOCUS':
        if (writerRef.current) {
          writerRef.current.setFocusMode?.(cmd.payload);
        }
        break;

      default:
        console.log('Unknown command action:', cmd.action);
    }
  };
  commandRef.current = handleCommandExecute;
  openLinkedRef.current = ({ n, tab }) => {
    if (tab && !inShell) { window.open(`/slate/${n}`, '_blank'); return; }
    if (currentSlate?.slate_number === n) return;
    handleSelectSlate({ slate_number: n });
  };

  // Public viewer
  if (view === 'public') {
    return <PublicViewer />;
  }


  // 404 Not Found
  if (view === 'notfound') {
    return <NotFound />;
  }

  // Consent-time share-all wrapping handoff (from /oauth/authorize/decide)
  if (view === 'authorize-share') {
    return <AuthorizeShare />;
  }

  if (view === 'dev') {
    return (
      <>
        <DevPortal token={token} username={username} onLogin={() => setShowAuthModal(true)} />
        {showAuthModal && (
          <AuthModal
            onClose={() => setShowAuthModal(false)}
            onAuth={handleAuth}
          />
        )}
      </>
    );
  }

  // Feedback
  if (view === 'feedback') {
    return <Feedback token={token} username={username} email={email} />;
  }

  if (view === 'verify') {
    return <Verify />;
  }

  if (view === 'status') {
    return <Status />;
  }

  if (view === 'mac') {
    return <Suspense fallback={null}><MacPage /></Suspense>;
  }

  if (view === 'whats-new') {
    return <WhatsNew />;
  }

  // Collab invite link landing (the key rides the URL fragment, parsed there)
  if (view === 'collab-join') {
    return (
      <>
        <CollabJoin token={token} userId={userId} onLogin={() => setShowAuthModal(true)} />
        {showAuthModal && (
          <AuthModal
            onClose={() => setShowAuthModal(false)}
            onAuth={handleAuth}
          />
        )}
      </>
    );
  }

  // Account: open it, or from it go back to the writer
  const handleAccountToggle = async () => {
    // Toggle: if already on account, go back to writer
    if (view === 'account') {
      if (lastSlateRef.current) {
        setCurrentSlate(lastSlateRef.current);
        window.history.pushState({}, '', `/slate/${lastSlateRef.current.slate_number}`);
      } else {
        window.history.pushState({}, '', '/');
      }
      setView('writer');
      return;
    }

    // Save scroll position before switching
    if (view === 'writer') {
      const textarea = document.querySelector('textarea');
      if (textarea) {
        writerScrollRef.current = textarea.scrollTop;
      }
    }

    if (writerRef.current) {
      if (currentSlate || fileDocRef.current) {
        await writerRef.current.saveBeforeNavigate();
      } else {
        // Preserve blank slate content
        const content = writerRef.current.getContent();
        if (content) {
          blankSlateContentRef.current = content;
        }
      }
    }

    // Remember current slate for returning
    if (view === 'writer') {
      lastSlateRef.current = currentSlate;
    }

    setView('account');
    setZenMode(false);
    window.history.pushState({}, '', '/account');
  };

  // The words that move between the views: writer/slates (one word that
  // flips) and account, or login. The header carries them in a browser; in
  // the iOS shell the header steps aside and they sit in the bar at the
  // bottom, so both render this one piece.
  const navWords = (
    <>
      {/* Toggle button for writer/slates */}
      <button
        onClick={handleToggleView}
        className={`relative h-5 w-[calc(9ch+0.5rem)] ${icons === 'on' ? 'md:w-28' : 'md:w-24'} overflow-hidden hover:text-white transition-colors flex-shrink-0`}
      >
        <div
          className={`absolute inset-0 flex flex-col transition-transform duration-150 ease-out ${
            view === 'writer' || view === 'shared' ? '-translate-y-5' : 'translate-y-0'
          }`}
        >
          <span className="h-5 flex items-center justify-center gap-1.5 whitespace-nowrap px-1 leading-5"><Ico of={PenIcon} className="w-3.5 h-3.5 hidden md:block" />{strings.app.tabs.writer}</span>
          <span className="h-5 flex items-center justify-center gap-1.5 whitespace-nowrap px-1 leading-5"><Ico of={SlatesIcon} className="w-3.5 h-3.5 hidden md:block" />{strings.app.tabs.slates}</span>
        </div>
      </button>
      <button
        onClick={handleAccountToggle}
        className={`hover:text-white transition-colors ${view === 'account' ? 'text-white' : ''}`}
      >
        <Ico of={UserIcon} className="w-3.5 h-3.5 hidden md:inline-block mr-1.5 align-[-2px]" />{strings.app.tabs.account}
      </button>
    </>
  );
  const loginWord = (
    <button
      onClick={() => setShowAuthModal(true)}
      className="hover:text-white transition-colors duration-200"
    >
      {strings.app.tabs.login}
    </button>
  );

  return (
    <div
      className="app-root h-screen bg-[var(--theme-bg)] text-[var(--theme-text-muted)] font-mono selection:bg-[var(--theme-border)] selection:text-white flex flex-col overflow-hidden"
      onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
    >
      <input ref={importInputRef} type="file" multiple accept=".txt,.md,.markdown,.text,.zip,text/plain,text/markdown,application/zip" className="hidden" onChange={(e) => { runImport([...e.target.files]); e.target.value = ''; }} />
      {dropping && (
        <div className="fixed inset-0 z-[80] bg-black/30 backdrop-blur-md flex items-center justify-center pointer-events-none animate-modal-overlay">
          <div className="text-sm text-[var(--theme-text)]">{strings.slates.importer.drop}</div>
        </div>
      )}
      {toastNode}

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:ital,wght@0,300;0,400;0,500;1,300;1,400;1,500&display=swap');
        html, body, #root {
          height: 100%;
          overflow: hidden;
        }
        body {
          font-family: 'IBM Plex Mono', monospace;
          background-color: #111111;
          margin: 0;
          padding: 0;
        }
        textarea:focus { outline: none; }
        ::-webkit-scrollbar { width: 8px; }
        ::-webkit-scrollbar-track { background: #111111; }
        ::-webkit-scrollbar-thumb { background: #333; border-radius: 4px; }
        ::-webkit-scrollbar-thumb:hover { background: #555; }
        @keyframes fade-in {
          from { opacity: 0; transform: translateX(-10px); }
          to { opacity: 1; transform: translateX(0); }
        }
        .animate-fade-in {
          animation: fade-in 0.5s ease-out;
        }
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-slide-down {
          animation: slideDown 0.2s ease-out;
        }
        @keyframes modalOverlayIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes modalContentIn {
          from { opacity: 0; transform: scale(0.95) translateY(10px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
        .animate-modal-overlay {
          animation: modalOverlayIn 0.2s ease-out;
        }
        .animate-modal-content {
          animation: modalContentIn 0.2s ease-out;
        }
      `}</style>

      {/* HEADER */}
      <header className={`app-header p-4 md:p-8 flex justify-between items-center border-b border-[var(--theme-border-light)] transition-opacity duration-500 ${zenMode ? 'opacity-0 hover:opacity-100' : 'opacity-100'}`}>
        <div className="flex items-center select-none">
          <button type="button" onClick={handleNewSlate} className="text-lg md:text-xl font-medium text-[var(--theme-text-muted)] hover:text-white transition-colors">
            {strings.app.logo}
          </button>
        </div>

        <div className="flex gap-3 md:gap-6 text-xs md:text-sm items-center">
          {token ? (
            <>
              <div className="relative hidden sm:inline-flex items-center" ref={notificationRef}>
                <button
                  onClick={handleOpenNotifications}
                  className="relative text-[var(--theme-text-muted)] hover:text-white transition-colors p-1"
                  aria-label={strings.notifications.title}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 13.5h3.86a2.25 2.25 0 0 1 2.012 1.244l.256.512a2.25 2.25 0 0 0 2.013 1.244h3.218a2.25 2.25 0 0 0 2.013-1.244l.256-.512a2.25 2.25 0 0 1 2.013-1.244h3.859m-19.5.338V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 0 0-2.15-1.588H6.911a2.25 2.25 0 0 0-2.15 1.588L2.35 13.177a2.25 2.25 0 0 0-.1.661Z" />
                  </svg>
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-red-500 rounded-full" />
                  )}
                </button>
                {showNotifications && (
                  <div ref={notificationPanelRef} className={`absolute top-full right-0 mt-2 w-80 bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] notice-panel rounded overflow-hidden shadow-2xl z-50 animate-modal-content`}>
                    <div className="p-3 border-b border-[var(--theme-border)]">
                      <span className="text-sm text-white">{strings.notifications.title}</span>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="text-sm text-[var(--theme-text-dim)] p-4 text-center">{strings.notifications.empty}</p>
                      ) : (
                        notifications.map(n => (
                          <div
                            key={n.id}
                            className={`notice-row p-3 border-b border-[var(--theme-border-light)] last:border-b-0 hover:bg-[var(--theme-bg-tertiary)] transition-colors ${n.link ? 'cursor-pointer' : ''}`}
                            onClick={() => {
                              if (n.link) {
                                openNotificationLink(n.link);
                                setShowNotifications(false);
                              }
                            }}
                          >
                            <p className="text-sm text-white font-medium">{n.title}</p>
                            <p className="text-xs text-[var(--theme-text-muted)] mt-1">{n.message}</p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-xs text-[var(--theme-text-dim)]">{new Date(n.created_at).toLocaleDateString()}</span>
                              {n.link && <span className="text-xs text-[var(--theme-text-dim)]">→</span>}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
              <span className="text-[var(--theme-text-muted)] hidden sm:inline">{strings.app.welcome(username)}</span>
              <span className="text-[var(--theme-border)] hidden sm:inline">|</span>
              {navWords}
            </>
          ) : (
            <div className="flex items-center gap-3 md:gap-4">
              {showLoginNudge && (
                <span className="text-xs md:text-sm text-[var(--theme-text-dim)] animate-fade-in flex items-center gap-2">
                  <button
                    onClick={() => {
                      setShowLoginNudge(false);
                      setLoginNudgeDismissed(true);
                    }}
                    className="text-[var(--theme-text-dim)] hover:text-[var(--theme-text-dim)] transition-colors"
                    aria-label="Dismiss"
                  >
                    ✕
                  </button>
                  {strings.nudges.loginHeader}
                </span>
              )}
              {loginWord}
            </div>
          )}
        </div>
      </header>

      {/* In the iOS shell the header's words live down here, at the thumb,
          in the same capsule as the writer's pill; the pill sits to its right */}
      {inShell && (
        <div className="shell-bar fixed left-4 z-40 flex items-center gap-4 h-11 px-4 rounded-full bg-[var(--theme-bg-secondary)]/90 backdrop-blur border border-[var(--theme-border)] text-sm text-[var(--theme-text-muted)] shadow-lg">
          {/* While the keyboard is up the capsule is the way to put it away */}
          {keyboardUp ? (
            <button onClick={() => document.activeElement?.blur?.()} className="hover:text-white transition-colors">
              {strings.app.keyboardDone}
            </button>
          ) : (token ? navWords : loginWord)}
        </div>
      )}

      {/* MAIN CONTENT */}
      <main className="app-main flex-grow overflow-hidden">
        {view === 'writer' && (
          <WriterEnter>
          <Writer
            ref={writerRef}
            token={token}
            userId={userId}
            currentSlate={currentSlate}
            onSlateChange={setCurrentSlate}
            onLogin={() => setShowAuthModal(true)}
            onZenModeChange={setZenMode}
            onOpenAuthModal={() => setShowAuthModal(true)}
            onOpenAsNewSlate={handleOpenAsNewSlate}
            onUnsavedDraft={setUnsavedDraft}
            fileDoc={fileDoc}
          />
          </WriterEnter>
        )}
        {view === 'slates' && (
          <div className="h-full animate-slide-down">
            <SlateManager
              key={dropRefreshKey}
              token={token}
              userId={userId}
              onSelectSlate={handleSelectSlate}
              onNewSlate={handleNewSlate}
              onImport={() => importInputRef.current?.click()}
              selectRequest={selectRequest}
              // The slate open in the writer went to the trash: the writer
              // is a blank page when we come back to it
              onTrashed={(n) => {
                if (lastSlateRef.current?.slate_number === n) lastSlateRef.current = null;
                if (currentSlate?.slate_number === n) {
                  writerRef.current?.clearContent?.();
                  setCurrentSlate(null);
                }
              }}
              // Marks the row being written, and the list opens on it
              currentSlateNumber={currentSlate?.slate_number ?? lastSlateRef.current?.slate_number ?? null}
              onOpenShared={(slateId) => {
                setSharedSlateId(slateId);
                setView('shared');
                window.history.pushState({}, '', `/shared/${slateId}`);
              }}
            />
          </div>
        )}
        {view === 'shared' && sharedSlateId && (
          <WriterEnter>
          <Writer
            key={`shared-${sharedSlateId}`}
            token={token}
            userId={userId}
            currentSlate={null}
            onSlateChange={() => {}}
            onLogin={() => setShowAuthModal(true)}
            onZenModeChange={setZenMode}
            onOpenAuthModal={() => setShowAuthModal(true)}
            sharedSlateId={sharedSlateId}
            onOpenAsNewSlate={handleOpenAsNewSlate}
          />
          </WriterEnter>
        )}
        {view === 'account' && (
          <div className="h-full animate-slide-down">
            <Account
              token={token}
              username={username}
              userId={userId}
              email={email}
              emailVerified={emailVerified}
              authProvider={authProvider}
              onLogout={confirmLogout}
              onForceLogout={handleLogout}
              recoveryKeyPending={recoveryKeyPending}
              onRecoveryKeyShown={(phrase) => {
                setPendingRecoveryPhrase(phrase);
              }}
              onRecoveryKeyAcknowledged={() => setRecoveryKeyPending(false)}
              onUsernameUpdate={(newUsername) => {
                setUsername(newUsername);
                localStorage.setItem('justtype-username', newUsername);
              }}
              onEmailUpdate={(newEmail, verified) => {
                setEmail(newEmail);
                setEmailVerified(verified);
                localStorage.setItem('justtype-email', newEmail);
                localStorage.setItem('justtype-email-verified', verified);
              }}
            />
          </div>
        )}
        {view === 'manage-subscription' && (
          <ManageSubscription
            token={token}
            onBack={() => {
              setView('account');
              window.history.pushState({}, '', '/account');
            }}
          />
        )}
      </main>

      {/* AUTH MODAL */}
      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onAuth={handleAuth}
          oauthGate={oauthGate}
          oauthAppName={oauthAppName}
          resumeVerificationEmail={resumeVerifyEmail}
          onVerified={() => {
            setResumeVerifyEmail(null);
            setShowAuthModal(false);
            localStorage.setItem('justtype-email-verified', 'true');
            // Reload so all post-auth checks (recovery key pending, prefs) re-run cleanly
            window.location.reload();
          }}
        />
      )}

      {/* REPUBLISH WARNING MODAL */}
      {/* A new slate over unsaved words (the Mac asks with its own sheet) */}
      {newSlateAsk && !inMac && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-md animate-modal-overlay flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded animate-modal-content p-6 md:p-8 max-w-md w-full">
            <h2 className="text-lg md:text-xl text-white mb-4">{token ? strings.newSlateAsk.title : strings.newSlateAsk.titleOut}</h2>
            <p className="text-sm text-[var(--theme-text-dim)] mb-6">{token ? strings.newSlateAsk.message : strings.newSlateAsk.messageOut}</p>
            <div className="flex gap-3">
              {token && (
                <button onClick={() => answerNewSlate('save')} className="flex-1 bg-[var(--theme-bg-tertiary)] text-white px-6 py-3 rounded hover:bg-[var(--theme-border)] transition-colors text-sm">
                  {strings.newSlateAsk.save}
                </button>
              )}
              <button onClick={() => answerNewSlate('discard')} className="flex-1 border border-[var(--theme-border)] text-[var(--theme-red)] px-6 py-3 rounded hover:bg-[var(--theme-bg-tertiary)] transition-colors text-sm">
                {strings.newSlateAsk.discard}
              </button>
              <button onClick={() => answerNewSlate('keep')} className="flex-1 border border-[var(--theme-border)] text-white px-6 py-3 rounded hover:bg-[var(--theme-bg-tertiary)] transition-colors text-sm">
                {strings.newSlateAsk.keep}
              </button>
            </div>
          </div>
        </div>
      )}

      {showRepublishModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-md animate-modal-overlay flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded animate-modal-content p-6 md:p-8 max-w-md w-full">
            <h2 className="text-lg md:text-xl text-white mb-4">unpublished changes</h2>
            <p className="text-sm text-[var(--theme-text-dim)] mb-6">
              your edits won't be visible to others until you republish.
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleRepublishModalContinue}
                className="flex-1 bg-[var(--theme-bg-tertiary)] text-white px-6 py-3 rounded hover:bg-[var(--theme-border)] transition-colors text-sm"
              >
                keep as draft
              </button>
              <button
                onClick={handleRepublishModalCancel}
                className="flex-1 border border-[var(--theme-border)] text-white px-6 py-3 rounded hover:bg-[var(--theme-bg-tertiary)] transition-colors text-sm"
              >
                go back
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GOOGLE OAUTH SUCCESS MODAL */}
      {showGoogleSuccessModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-md animate-modal-overlay flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded animate-modal-content p-6 md:p-8 max-w-md w-full">
            <h2 className="text-lg md:text-xl text-white mb-4">welcome to justtype!</h2>
            <p className="text-sm text-[var(--theme-text-dim)] mb-4">
              you've successfully signed in with google as <span className="text-white">{username}</span>.
            </p>
            <p className="text-sm text-[var(--theme-text-dim)] mb-6">
              your slates are encrypted and saved automatically. happy writing!
            </p>
            <button
              onClick={() => withViewTransition(() => setShowGoogleSuccessModal(false))}
              className="w-full bg-white text-black px-6 py-3 rounded hover:bg-[#e5e5e5] transition-colors text-sm"
            >
              get started
            </button>
          </div>
        </div>
      )}

      {/* PAYMENT SUCCESS MODAL */}
      {showPaymentSuccessModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-md animate-modal-overlay flex items-center justify-center z-50 p-4">
          <style>{`
            @keyframes confetti-fall {
              0% { transform: translateY(-100vh) rotate(0deg); opacity: 1; }
              100% { transform: translateY(100vh) rotate(720deg); opacity: 0; }
            }
            @keyframes celebration-bounce {
              0%, 100% { transform: scale(1); }
              50% { transform: scale(1.05); }
            }
            .confetti {
              position: fixed;
              width: 10px;
              height: 10px;
              animation: confetti-fall 3s linear forwards;
              pointer-events: none;
            }
            .celebration-modal {
              animation: celebration-bounce 0.5s ease-out;
            }
          `}</style>

          {/* Confetti elements */}
          {[...Array(50)].map((_, i) => (
            <div
              key={i}
              className="confetti"
              style={{
                left: `${Math.random() * 100}%`,
                top: `-20px`,
                backgroundColor: ['#ff6b6b', '#4ecdc4', '#45b7d1', '#96ceb4', '#ffeaa7', '#dfe6e9'][Math.floor(Math.random() * 6)],
                animationDelay: `${Math.random() * 0.5}s`,
                animationDuration: `${2 + Math.random() * 2}s`
              }}
            />
          ))}

          <div className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded animate-modal-content p-6 md:p-8 max-w-md w-full celebration-modal">
            <div className="text-center">
              <div className="text-6xl mb-4">🎉</div>
              <h2 className="text-2xl md:text-3xl text-white mb-4">thank you!</h2>
              <p className="text-sm text-[var(--theme-text-muted)] mb-4">
                your support means the world to us. your payment was successful!
              </p>
              {token && (
                <p className="text-sm text-[var(--theme-text-dim)] mb-6">
                  your storage benefits have been updated. check the account tab to see your new plan.
                </p>
              )}
              {!token && (
                <p className="text-sm text-[var(--theme-text-dim)] mb-6">
                  to receive storage benefits, please sign up and we'll link your donation automatically.
                </p>
              )}
              <button
                onClick={() => {
                  setShowPaymentSuccessModal(false);
                  if (token) {
                    setView('account');
                  }
                }}
                className="w-full bg-white text-black px-6 py-3 rounded hover:bg-[#e5e5e5] transition-colors text-sm font-medium"
              >
                {token ? 'view my account' : 'continue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GOOGLE OAUTH ERROR MODAL */}
      {showGoogleErrorModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-md animate-modal-overlay flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded animate-modal-content p-6 md:p-8 max-w-md w-full">
            <h2 className="text-lg md:text-xl text-white mb-4">
              {googleErrorType === 'account_exists' ? 'account already exists' : 'sign in failed'}
            </h2>
            <p className="text-sm text-[var(--theme-text-dim)] mb-6">
              {googleErrorType === 'account_exists'
                ? 'an account with this email already exists with a password. please sign in using your username and password instead.'
                : 'google authentication failed. please try again or use email/password to sign in.'}
            </p>
            <button
              onClick={() => {
                setShowGoogleErrorModal(false);
                if (googleErrorType === 'account_exists') {
                  setShowAuthModal(true);
                }
              }}
              className="w-full bg-white text-black px-6 py-3 rounded hover:bg-[#e5e5e5] transition-colors text-sm"
            >
              {googleErrorType === 'account_exists' ? 'sign in with password' : 'ok'}
            </button>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      {showLogoutConfirm && !macAlerts && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4 animate-[modalOverlayIn_0.15s_ease-out]" onClick={() => withViewTransition(() => setShowLogoutConfirm(false))}>
          <div className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded animate-modal-content p-6 max-w-sm w-full animate-[modalContentIn_0.15s_ease-out]" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg text-white mb-2">{strings.account.sessions.logoutConfirm.title}</h2>
            <p className="text-[var(--theme-text-muted)] text-sm mb-2">{strings.account.sessions.logoutConfirm.message}</p>
            {(authProvider === 'google' || authProvider === 'both') && (
              <p className="text-yellow-400/80 text-sm mb-4">{strings.account.sessions.logoutConfirm.pinWarning}</p>
            )}
            <div className="flex gap-3 mt-4">
              <button
                onClick={() => withViewTransition(() => setShowLogoutConfirm(false))}
                className="flex-1 px-4 py-2 border border-[var(--theme-border)] rounded hover:bg-[var(--theme-bg-tertiary)] transition-colors text-sm"
              >
                {strings.account.sessions.logoutConfirm.cancel}
              </button>
              <button
                onClick={handleLogout}
                className="flex-1 px-4 py-2 bg-white text-black rounded hover:bg-[#e5e5e5] transition-colors text-sm"
              >
                {strings.account.sessions.logoutConfirm.confirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recovery Key Modal */}
      {pendingRecoveryPhrase && (
        <RecoveryKeyModal
          recoveryPhrase={pendingRecoveryPhrase}
          onAcknowledge={() => {
            setPendingRecoveryPhrase(null);
            setRecoveryKeyPending(false);
            // Tell server user has seen their recovery key
            fetch(`${API_URL}/account/acknowledge-recovery-key`, {
              method: 'POST',
              credentials: 'include'
            }).catch(() => {});
          }}
        />
      )}

      {/* Google user stuck mid-E2E-migration with no local key: only a fresh
          Google sign-in can re-release the legacy key for PIN setup */}
      {needsGoogleReauth && !showPinSetup && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-md animate-modal-overlay flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border)] rounded animate-modal-content p-6 md:p-8 max-w-md w-full">
            <h2 className="text-lg md:text-xl text-white mb-4">{strings.pin.googleReauth.title}</h2>
            <p className="text-sm text-[var(--theme-text-muted)] mb-6">{strings.pin.googleReauth.message}</p>
            <div className="flex gap-3">
              <button
                onClick={startGoogleSignIn}
                className="flex-1 bg-white text-black py-2 md:py-3 rounded hover:bg-[#e5e5e5] transition-all text-sm font-medium"
              >
                {strings.pin.googleReauth.button}
              </button>
              <button
                onClick={() => withViewTransition(() => setNeedsGoogleReauth(false))}
                className="flex-1 border border-[var(--theme-border)] py-2 md:py-3 rounded hover:bg-[var(--theme-bg-tertiary)] hover:text-white transition-all text-sm"
              >
                {strings.pin.googleReauth.later}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PIN setup for Google users (a page of its own: PinPage) */}
      {showPinSetup && pendingMigrationKey && (
        <PinPage
          isSetup={true}
          onSubmit={async (pin, { settle } = {}) => {
            const encryptionSalt = generateSalt();
            const pinDerivedKey = await deriveKey(pin, encryptionSalt, { pin: true });
            const wrappedKey = await wrapKey(pendingMigrationKey, pinDerivedKey);
            const recoveryPhrase = generateRecoveryPhrase(wordlist);
            const recoverySalt = generateSalt();
            const recoveryDerivedKey = await deriveKey(recoveryPhrase, recoverySalt);
            const recoveryWrappedKey = await wrapKey(pendingMigrationKey, recoveryDerivedKey);
            const response = await fetch(`${API_URL}/account/finalize-e2e-migration`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ wrappedKey, encryptionSalt, recoveryWrappedKey, recoverySalt }),
            });
            if (!response.ok) throw new Error('failed to save pin');
            ensureLockRecovery({ login: { kind: 'pin', secret: pin }, phrase: recoveryPhrase }).catch(() => {});
            await settle?.();
            setShowPinSetup(false);
            setPendingMigrationKey(null);
            setPendingRecoveryPhrase(recoveryPhrase);
          }}
        />
      )}

      {/* PIN unlock for returning Google users */}
      {showPinSetup && !pendingMigrationKey && userId && (
        <PinPage
          isSetup={false}
          onSubmit={async (pin, { settle } = {}) => {
            const keyResponse = await fetch(`${API_URL}/account/wrapped-key`, { credentials: 'include' });
            if (!keyResponse.ok) throw new Error('failed to get key data');
            const keyData = await keyResponse.json();
            const pinDerivedKey = await deriveKey(pin, keyData.encryptionSalt, { pin: true });
            const slateKey = await unwrapKey(keyData.wrappedKey, pinDerivedKey);
            await saveSlateKey(userId, slateKey);
            // A lock-recovery keypair the pin opens, made once
            ensureLockRecovery({ login: { kind: 'pin', secret: pin } }).catch(() => {});
            await settle?.();
            setShowPinSetup(false);
          }}
          onRecover={async (recoveryPhrase, newPin, { settle } = {}) => {
            // Fetch recovery-wrapped key from server
            const keyResponse = await fetch(`${API_URL}/account/wrapped-key`, { credentials: 'include' });
            if (!keyResponse.ok) throw new Error('failed to get key data');
            const keyData = await keyResponse.json();

            // Fetch recovery key data
            const recoveryResponse = await fetch(`${API_URL}/account/recovery-data`, { credentials: 'include' });
            if (!recoveryResponse.ok) throw new Error('failed to get recovery data');
            const recoveryData = await recoveryResponse.json();

            // Unwrap slate key with recovery phrase
            const recoveryDerivedKey = await deriveKey(recoveryPhrase, recoveryData.recoverySalt);
            let slateKey;
            try {
              slateKey = await unwrapKey(recoveryData.recoveryWrappedKey, recoveryDerivedKey);
            } catch (err) {
              throw new Error(strings.pin.recovery.errors.invalid);
            }

            // Re-wrap with new PIN
            const newPinSalt = generateSalt();
            const newPinDerivedKey = await deriveKey(newPin, newPinSalt, { pin: true });
            const newPinWrappedKey = await wrapKey(slateKey, newPinDerivedKey);

            // Generate new recovery key
            const newRecoveryPhrase = generateRecoveryPhrase(wordlist);
            const newRecoverySalt = generateSalt();
            const newRecoveryDerivedKey = await deriveKey(newRecoveryPhrase, newRecoverySalt);
            const newRecoveryWrappedKey = await wrapKey(slateKey, newRecoveryDerivedKey);

            // Save to server
            const resetResponse = await fetch(`${API_URL}/account/reset-pin`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ newPinWrappedKey, newPinSalt, newRecoveryWrappedKey, newRecoverySalt })
            });
            if (!resetResponse.ok) throw new Error('failed to save new pin');
            // Lock-recovery keypairs the old phrase opens get the new pin
            // and the new phrase
            rewrapLockRecovery({
              via: { kind: 'phrase', secret: recoveryPhrase },
              add: [
                { kind: 'pin', secret: newPin },
                { kind: 'phrase', secret: newRecoveryPhrase, check: { recoverySalt: newRecoverySalt, recoveryWrappedKey: newRecoveryWrappedKey } },
              ],
            }).catch(() => {});

            // Save slate key locally
            await saveSlateKey(userId, slateKey);
            await settle?.();
            setShowPinSetup(false);

            // Show new recovery key
            setPendingRecoveryPhrase(newRecoveryPhrase);
          }}
        />
      )}

      {showWhatsNewModal && (
        <WhatsNewModal
          onClose={dismissWhatsNew}
          onConfirm={() => {
            dismissWhatsNew();
            // Land the user on the two things the card just advertised rather
            // than leaving them to go find them.
            setTimeout(() => writerRef.current?.revealNewFeatures?.(), 260);
          }}
          onTakeTour={() => {
            dismissWhatsNew();
            window.history.pushState({}, '', '/whats-new');
            window.dispatchEvent(new PopStateEvent('popstate'));
          }}
        />
      )}

      {/* Command Palette */}
      <CommandPalette
        isOpen={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        context={{
          view,
          token,
          userId,
          currentSlate,
          rich: showCommandPalette && view === 'writer' && Boolean(writerRef.current?.isRich?.()),
          mac: inMac,
          isCollab: !!(currentSlate?.is_collab || sharedSlateId)
        }}
        onExecute={handleCommandExecute}
        onOpenSlate={(row, place) => {
          if (place?.at >= 0) writerRef.current?.requestCaretAt?.(place.at, place.length);
          handleSelectSlate({ slate_number: row.slate_number });
        }}
        onLinkSlate={(row) => writerRef.current?.insertText?.(`${slateLink(row.title, row.slate_number)} `)}
        onInsert={(text) => writerRef.current?.insertText?.(text)}
      />

    </div>
  );
}
