/**
 * Session Expiration (module AUTH, use case 62360): idle warning (MF-1), max-lifetime warning (MF-7) and session
 * termination (MF-8). The sandbox limits are 1440 min, so the specs never wait for real: the page's inline
 * `window.sessionConfig` is shortened before load, the last-activity timestamp is back-dated in localStorage and the
 * session start time (GET /api/session/settings) is mocked. Observed UI: /js/common/session-timeout.js.
 * Termination redirects to /Identity/Account/Login?sessionExpired=true (idle) or ?maxLifetimeExceeded=true (lifetime).
 * Not automated: SecurityEventLog rows (SessionIdleLimit / SessionExpiredLifetime), token clearing on the server,
 * scenario numbers ("to be assigned"), the 1-minute re-show of a dismissed lifetime warning (needs a real minute).
 */
const MODULE = 'Session Expiration';

const ROUTE = Object.freeze({
  LOGIN: '/Identity/Account/Login',
  PROTECTED: '/RecentlyViewed',
});

const SIGN_IN_URL = /\/Identity\/Account\/Login/i;
// the Sign In page consumes the ?sessionExpired=true / ?maxLifetimeExceeded=true reason and shows the plain Login URL
const IDLE_EXPIRED_URL = SIGN_IN_URL;
const LIFETIME_EXPIRED_URL = SIGN_IN_URL;

const STORAGE = Object.freeze({
  LAST_ACTIVITY: 'stratym.session.lastActivityAt',
  FORCE_LOGIN: 'stratym.session.forceLoginRedirect',
});

const API = Object.freeze({
  SETTINGS: '**/api/session/settings',
  EXTEND: '**/api/session/extend',
});

const MIN = 60_000;

// Simulated session settings (minutes) -- the real sandbox values are 1440 / 2 / 1440 / 5.
const SIM = Object.freeze({
  // idle timers can't be back-dated (the app uses max(now, stored activity)), so the limits are shortened to seconds
  // (fractional minutes) and the spec waits for the real idle time: 60 s limit, warning for the last 54 s -> opens after ~6 s
  IDLE_WARNING: { idleTimeoutMinutes: 1, idleWarningMinutes: 0.9 },
  // idle, still before the warning threshold: 3 min limit, warning for the last 2 min -> opens after 1 min
  IDLE_BEFORE_WARNING: { idleTimeoutMinutes: 3, idleWarningMinutes: 2 },
  // idle limit reached after ~6 s of inactivity (warning for the last 3 s)
  IDLE_EXPIRED: { idleTimeoutMinutes: 0.1, idleWarningMinutes: 0.05 },
  // idle countdown that runs out: 12 s limit, warning for the last 9 s
  IDLE_COUNTDOWN_ZERO: { idleTimeoutMinutes: 0.2, idleWarningMinutes: 0.15 },
  // lifetime warning: 10 min lifetime, 5 min threshold, session is 6 min old -> ~4:00 left
  LIFETIME_WARNING: { maxLifetimeMinutes: 10, maxLifetimeWarningMinutes: 5, sessionAgeMs: 6 * MIN },
  // lifetime, still before the warning threshold: session is 2 min old
  LIFETIME_BEFORE_WARNING: { maxLifetimeMinutes: 10, maxLifetimeWarningMinutes: 5, sessionAgeMs: 2 * MIN },
  // lifetime limit already reached: session is 11 min old
  LIFETIME_EXPIRED: { maxLifetimeMinutes: 10, maxLifetimeWarningMinutes: 5, sessionAgeMs: 11 * MIN },
});

const TEXT = Object.freeze({
  WARNING_TITLE: /Your session expires soon/i,
  IDLE_MESSAGE: /Please, extend your session if you would like to continue working\?/i,
  LIFETIME_MESSAGE: /Your session will expire soon\. Please save your work\. You will need to sign in again to continue\./i,
});

const COUNTDOWN_PATTERN = /^\d{1,2}:\d{2}$/; // mm:ss

const cases = {
  idleWarningShown: { id: 'TC-SE-001', name: 'Idle warning appears when remaining idle time reaches the warning threshold', description: 'MF-1: be inactive until remaining idle time <= AUTH.SessionIdleWarningMinutes.', condition: 'Signed in; idle limit 60 s, warning for the last 54 s (simulated); page left idle.', expected: 'A non-blocking "Your session expires soon." warning opens with an mm:ss countdown.', severity: 'blocker' },
  idleWarningMessage: { id: 'TC-SE-002', name: 'Idle warning shows the extend-session message and both actions', description: 'MF-1: read the warning text and buttons.', condition: 'Idle warning is open.', expected: 'Message "Please, extend your session if you would like to continue working?" with "Extend session" and "Sign Out Now" buttons.', severity: 'critical' },
  idleCountdownFormat: { id: 'TC-SE-003', name: 'Idle warning countdown is in mm:ss format', description: 'MF-1: inspect the countdown value.', condition: 'Idle warning is open.', expected: 'The countdown reads m:ss / mm:ss and does not exceed the warning threshold.', severity: 'normal' },
  idleCountdownUpdates: { id: 'TC-SE-004', name: 'Idle warning countdown updates every second', description: 'MF-1: watch the countdown for a few seconds.', condition: 'Idle warning is open.', expected: 'The countdown value decreases while the page stays idle.', severity: 'critical' },
  idleWarningNotBlocking: { id: 'TC-SE-005', name: 'Idle warning does not block the page', description: 'MF-1: use the page behind the warning (no backdrop).', condition: 'Idle warning is open.', expected: 'The warning has no blocking backdrop; the page content stays visible.', severity: 'normal' },
  idleNoWarningEarly: { id: 'TC-SE-006', name: 'No idle warning before the warning threshold', description: 'MF-1 precondition: remaining idle time is above the warning threshold.', condition: 'Idle limit 3 min, warning 2 min (simulated); page idle for a few seconds.', expected: 'The warning is not shown.', type: 'Negative', severity: 'critical' },
  extendSession: { id: 'TC-SE-007', name: 'Extend session closes the idle warning and keeps the user signed in', description: 'MF-1: click "Extend session".', condition: 'Idle warning is open.', expected: 'POST /api/session/extend succeeds, the warning closes, the user stays signed in.', severity: 'blocker' },
  extendResetsIdle: { id: 'TC-SE-008', name: 'Extend session resets the idle timer (warning does not come back)', description: 'MF-1: after extending, wait a few seconds.', condition: 'Idle warning was just closed with "Extend session".', expected: 'The warning stays closed; the last-activity timestamp is refreshed.', severity: 'critical' },
  signOutNow: { id: 'TC-SE-009', name: 'Sign Out Now ends the session immediately', description: 'MF-1: click "Sign Out Now".', condition: 'Idle warning is open.', expected: 'The user is signed out and sent to the Sign In page; protected pages no longer open.', severity: 'blocker' },
  idleCountdownZero: { id: 'TC-SE-010', name: 'Idle countdown reaching 00:00 terminates the session', description: 'MF-1 -> MF-8: let the countdown run out.', condition: 'Idle limit 12 s, warning for the last 9 s (simulated); page left idle.', expected: 'The session is terminated and the user is redirected to the Sign In page (reason sessionExpired).', type: 'Negative', severity: 'blocker' },
  extendFailsExpired: { id: 'TC-SE-011', name: 'Extend session on an already expired session redirects to Sign In', description: 'MF-1 / MF-8: "Extend session" answered with HTTP 440 (Login Time-out).', condition: 'Idle warning is open; extend endpoint returns 440 (mocked).', expected: 'The user is sent to the Sign In page instead of staying on the page.', type: 'Negative', severity: 'critical' },
  lifetimeWarningShown: { id: 'TC-SE-012', name: 'Lifetime warning appears when remaining lifetime reaches the warning threshold', description: 'MF-7: session age reaches AUTH.SessionMaxLifetimeMinutes - AUTH.SessionMaxLifetimeWarningMinutes.', condition: 'Signed in; lifetime 10 min, warning 5 min (simulated); session is 6 min old.', expected: 'A non-blocking "Your session expires soon." warning opens with an mm:ss countdown.', severity: 'blocker' },
  lifetimeWarningMessage: { id: 'TC-SE-013', name: 'Lifetime warning shows the save-your-work message and no authentication options', description: 'MF-7: read the warning text and buttons.', condition: 'Lifetime warning is open.', expected: 'Message "Your session will expire soon. Please save your work. You will need to sign in again to continue."; no Extend / Sign Out buttons; no authentication is asked.', severity: 'critical' },
  lifetimeCountdown: { id: 'TC-SE-014', name: 'Lifetime warning countdown is mm:ss and updates every second', description: 'MF-7: watch the countdown for a few seconds.', condition: 'Lifetime warning is open.', expected: 'The countdown is m:ss, does not exceed the warning threshold and decreases.', severity: 'critical' },
  lifetimeDismiss: { id: 'TC-SE-015', name: 'Lifetime warning can be dismissed', description: 'MF-7: close the warning with the close (X) button.', condition: 'Lifetime warning is open.', expected: 'The warning closes; the user stays signed in on the same page.', severity: 'critical' },
  lifetimeNoWarningEarly: { id: 'TC-SE-016', name: 'No lifetime warning before the warning threshold', description: 'MF-7 precondition: remaining lifetime is above the warning threshold.', condition: 'Lifetime 10 min, warning 5 min (simulated); session is 2 min old.', expected: 'The lifetime warning is not shown.', type: 'Negative', severity: 'critical' },
  lifetimeActivityNoReset: { id: 'TC-SE-017', name: 'Activity does not reset the maximum lifetime', description: 'MF-7: interact with the page / extend the idle timer while the lifetime warning is due.', condition: 'Session is 6 min old (lifetime 10 min, simulated), user active.', expected: 'The lifetime warning is still shown; activity does not move the lifetime limit.', type: 'Negative', severity: 'critical' },
  lifetimeTermination: { id: 'TC-SE-018', name: 'Reaching the maximum lifetime terminates the session', description: 'MF-8: session age reaches AUTH.SessionMaxLifetimeMinutes.', condition: 'Lifetime 10 min (simulated); session is 11 min old.', expected: 'The session ends immediately and the user is redirected to the Sign In page (maxLifetimeExceeded).', type: 'Negative', severity: 'blocker' },
  idleTermination: { id: 'TC-SE-019', name: 'Reaching the idle timeout terminates the session', description: 'MF-8: idle time reaches AUTH.SessionIdleTimeoutMinutes.', condition: 'Idle limit 6 s (simulated); page left idle.', expected: 'The session ends immediately and the user is redirected to the Sign In page (reason sessionExpired).', type: 'Negative', severity: 'blocker' },
  noReauthModal: { id: 'TC-SE-020', name: 'No re-authentication modal or in-place challenge after termination', description: 'MF-8: inspect the page after an expiry.', condition: 'Session terminated by idle timeout.', expected: 'Only the standard Sign In page is shown: no "Still there?" modal, no overlay, no password prompt over protected content.', type: 'Negative', severity: 'critical' },
  signInFormAfterExpiry: { id: 'TC-SE-021', name: 'Sign In page shows its form after expiry', description: 'MF-8: inspect the Sign In page the user lands on.', condition: 'Session terminated.', expected: 'Email, Password and sign-in controls are visible; the user menu is absent.', type: 'Negative', severity: 'normal' },
  protectedAfterExpiry: { id: 'TC-SE-022', name: 'Protected pages are not available after the session is terminated', description: 'MF-8: open a protected page after the redirect.', condition: 'Session terminated.', expected: 'The user is sent to the Sign In page again; the session cannot be reused.', type: 'Negative', severity: 'critical' },
  signInAfterExpiry: { id: 'TC-SE-023', name: 'User can sign in again after the session expired', description: 'MF-8: sign in through the standard Sign-In flow.', condition: 'Session terminated; Sign In page shown.', expected: 'Valid credentials open the application; a new session starts without the warnings.', severity: 'critical' },
  warningsHiddenOnSignIn: { id: 'TC-SE-024', name: 'Session warnings are not active on the Sign In page', description: 'MF-1 / MF-7: open the Sign In page.', condition: 'Not signed in.', expected: 'No session warning modal is shown; the page has no session timeout configuration.', type: 'Negative', severity: 'normal' },
  settingsDefaults: { id: 'TC-SE-025', name: 'Session settings reach the page with the configured values', description: 'Settings: AUTH.SessionIdleTimeoutMinutes / SessionIdleWarningMinutes / SessionMaxLifetimeMinutes / SessionMaxLifetimeWarningMinutes.', condition: 'Signed in, unmodified page.', expected: 'The page is configured with idle limit > idle warning > 0 and lifetime limit > lifetime warning > 0 (defaults 15 / 2 / 480 / 5 unless overridden).', severity: 'normal' },
};

module.exports = {
  MODULE, ROUTE, SIGN_IN_URL, IDLE_EXPIRED_URL, LIFETIME_EXPIRED_URL, STORAGE, API, MIN, SIM, TEXT,
  COUNTDOWN_PATTERN, cases,
};
