/**
 * Validate Session (module AUTH, use case 62319). Every application request passes session validation first:
 * valid session -> request proceeds (MF-1, MF-2); no/invalid session -> redirect to Sign In (AF-3).
 * Observed on the sandbox: the signed-in state is carried by the ".AspNetCore.Identity.Application" cookie
 * (".AspNetCore.Session" is the server-side session id cookie).
 * Idle timeout (AF-1) and absolute lifetime (AF-2) need the real wait, so they run only when the sandbox values are
 * mirrored in .env: SESSION_IDLE_TIMEOUT_MINUTES / SESSION_MAX_LIFETIME_MINUTES (keep them small, e.g. 1-3, on the sandbox).
 * Not automated: SecurityEventLog rows (IdleTimeout / MaxLifetimeExceeded / InvalidSessionID), server-side session store,
 * scenario numbers ("to be assigned") -- no UI exposes them.
 */
const MODULE = 'Validate Session';

const ROUTE = Object.freeze({
  LOGIN: '/Identity/Account/Login',
  PROTECTED: '/RecentlyViewed', // any page that needs a signed-in user
  PROTECTED_ALT: '/Person',
});

const COOKIE = Object.freeze({
  SESSION: '.AspNetCore.Session',
  IDENTITY: '.AspNetCore.Identity.Application',
});

const SIGN_IN_URL = /\/Identity\/Account\/Login/i;

// minutes mirrored from the sandbox settings (empty = the timeout tests are skipped)
const num = v => (v && Number(v) > 0 ? Number(v) : 0);
const SETTINGS = Object.freeze({
  IDLE_MINUTES: num(process.env.SESSION_IDLE_TIMEOUT_MINUTES),
  MAX_LIFETIME_MINUTES: num(process.env.SESSION_MAX_LIFETIME_MINUTES),
});

const cases = {
  validSession: { id: 'TC-VS-001', name: 'Request with a valid session proceeds', description: 'MF-1 / MF-2: signed in, open a protected page.', condition: 'Signed in; session within idle and lifetime limits.', expected: 'The page opens (no redirect); the user menu is visible.', severity: 'blocker' },
  navigateWithin: { id: 'TC-VS-002', name: 'Consecutive requests keep the session active', description: 'MF-2: open several protected pages one after another.', condition: 'Signed in.', expected: 'Every page opens; the user stays signed in and is never sent to Sign In.', severity: 'critical' },
  reload: { id: 'TC-VS-003', name: 'Reloading a protected page keeps the user signed in', description: 'MF-1 / MF-2: reload the current page.', condition: 'Signed in.', expected: 'The same page reloads; no redirect to Sign In.', severity: 'normal' },
  noCookies: { id: 'TC-VS-004', name: 'No session cookies redirects to Sign In', description: 'AF-3: clear all cookies, open a protected page.', condition: 'Signed in, then all cookies removed.', expected: 'The Sign In page opens (ReturnUrl = requested page); the protected page is not shown.', type: 'Negative', severity: 'blocker' },
  deepLinkReturnUrl: { id: 'TC-VS-005', name: 'Redirect to Sign In keeps the requested page as ReturnUrl', description: 'AF-3: open a protected deep link without a session.', condition: 'No cookies.', expected: 'Sign In opens with ReturnUrl pointing at the requested page.', type: 'Negative', severity: 'normal' },
  signInShown: { id: 'TC-VS-006', name: 'Sign In page shows its form after the redirect', description: 'AF-3: inspect the page the user is redirected to.', condition: 'No cookies.', expected: 'Email, Password and Sign In controls are visible; the user menu is absent.', type: 'Negative', severity: 'normal' },
  tamperedIdentity: { id: 'TC-VS-007', name: 'Tampered authentication cookie redirects to Sign In', description: 'AF-3: replace the authentication cookie value with garbage.', condition: 'Signed in.', expected: 'The Sign In page opens; no protected data is shown.', type: 'Negative', severity: 'critical' },
  missingSessionId: { defect: '62319 AF-3: with the ".AspNetCore.Session" cookie removed the sandbox still serves the protected page instead of redirecting to Sign In.', id: 'TC-VS-008', name: 'Missing Session ID cookie redirects to Sign In', description: 'AF-3: remove only the Session ID cookie, open a protected page.', condition: 'Signed in; other cookies kept.', expected: 'The Sign In page opens.', type: 'Negative', severity: 'critical' },
  invalidSessionId: { defect: '62319 AF-3: a malformed Session ID cookie is ignored by the sandbox (page still served, no redirect).', id: 'TC-VS-009', name: 'Malformed Session ID cookie redirects to Sign In', description: 'AF-3: set the Session ID cookie to an unknown value, open a protected page.', condition: 'Signed in.', expected: 'The Sign In page opens.', type: 'Negative', severity: 'critical' },
  signInAfterRedirect: { id: 'TC-VS-010', name: 'User can sign in again after the redirect', description: 'AF-3 postcondition: sign in on the page the user was redirected to.', condition: 'Redirected to Sign In without a session.', expected: 'Valid credentials open the application; a new session is active.', severity: 'normal' },
  idleActive: { id: 'TC-VS-011', name: 'Activity inside the idle window keeps the session alive past the idle limit', description: 'MF-2: make a request every half idle-window until the total time exceeds the idle limit.', condition: 'SESSION_IDLE_TIMEOUT_MINUTES set (AUTH.SessionIdleTimeoutMinutes); fresh sign-in; max lifetime longer.', expected: 'The user is still signed in after more than the idle limit in total, because the last-activity timestamp was refreshed.', severity: 'critical' },
  idleExpired: { id: 'TC-VS-012', name: 'Idle timeout expired redirects to Sign In', description: 'AF-1: stay idle for AUTH.SessionIdleTimeoutMinutes, then request a page.', condition: 'SESSION_IDLE_TIMEOUT_MINUTES set; fresh sign-in.', expected: 'The session is ended and the Sign In page opens.', type: 'Negative', severity: 'blocker' },
  idleSessionCleared: { id: 'TC-VS-013', name: 'After an idle timeout the old session cannot be reused', description: 'AF-1: after the redirect open a protected page again.', condition: 'Idle timeout has just expired.', expected: 'Sign In opens again; the user is not signed in.', type: 'Negative', severity: 'critical' },
  maxLifetime: { id: 'TC-VS-014', name: 'Absolute lifetime exceeded redirects to Sign In despite activity', description: 'AF-2: keep making requests until AUTH.SessionMaxLifetimeMinutes passes.', condition: 'SESSION_MAX_LIFETIME_MINUTES set (idle limit longer than the polling interval); fresh sign-in.', expected: 'Once the lifetime limit is reached the session ends and the Sign In page opens although the user was active.', type: 'Negative', severity: 'blocker' },
};

module.exports = { MODULE, ROUTE, COOKIE, SIGN_IN_URL, SETTINGS, cases };
