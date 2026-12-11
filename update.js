// When a new version, already in control of the page, reloads it by itself (swSetup in app.js).
// FRESH_MS: a version found this soon after the app opened or came back on screen, before any tap, key or typing,
// reloads at once with no pill (Nhat, 2026-12-11); found later it waits for the next return to the screen.
export const FRESH_MS = 30000;
// version: the one now in control ('' when unknown); doneFor: the version this tab already reloaded for;
// touched: a tap, key or typing since the page loaded or last came on screen; sinceShown: ms since then;
// resumed: the app has just come back on screen; busy: a text field has focus, a dialog is open or moments are being added.
// One reload per version, never while busy.
export const reloadNow = ({ version, doneFor, touched, sinceShown, resumed, busy }) =>
  !!version && version !== doneFor && !busy && (!!resumed || (!touched && sinceShown <= FRESH_MS));
