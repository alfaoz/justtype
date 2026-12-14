import { flushSync } from 'react-dom';
import { motionOff } from './motion';
import { macGlass } from './macGlass';

// Smooth dismissal for modals and overlays: where the View Transitions API
// exists the state change crossfades (the closing modal fades out instead of
// popping); elsewhere it applies instantly. flushSync makes React commit the
// DOM change inside the transition's snapshot window. Motion off skips it,
// and so does the Mac app's glass: the snapshot covers the page, so the
// glass drawn by the app would drop out for the length of the fade.

export function withViewTransition(apply) {
  if (typeof document !== 'undefined' && document.startViewTransition && !motionOff() && !macGlass) {
    document.startViewTransition(() => {
      flushSync(() => apply());
    });
  } else {
    apply();
  }
}
