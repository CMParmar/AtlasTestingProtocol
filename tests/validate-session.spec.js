// Validate Session (use case 62319): every request is checked for a valid session (MF-1, MF-2); a missing / invalid /
// expired session ends at the Sign In page (AF-1, AF-2, AF-3). Uses the saved login (.auth/user.json); cookie cases
// change only this test's own browser context. The timeout cases (TC-VS-011 .. 014) sign in on a fresh context and really
// wait, so they run only when SESSION_IDLE_TIMEOUT_MINUTES / SESSION_MAX_LIFETIME_MINUTES (the sandbox settings) are set.

const { test, expect } = require('../fixtures/fixtures');
const { SessionValidationPage } = require('../pages/session/sessionValidationPage');
const { env } = require('../utils/testData');
const { MODULE, ROUTE, COOKIE, SIGN_IN_URL, SETTINGS, cases: c } = require('../testData/validateSessionData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues, knownDefectFor } = require('../utils/testCase');

const MIN = 60_000;

test.describe('Validate Session (62319)', () => {
  test.beforeEach(async ({}, testInfo) => {
    knownDefectFor(testInfo, c);
  });

  // ---- MF-1 / MF-2 valid session ---------------------------------------------
  test(tcTitle(c.validSession), tcDetails(c.validSession, MODULE), async ({ sessionValidationPage: p, page }) => {
    await applyAllureLabels(c.validSession, MODULE);
    await p.openProtected();
    await expect(page).not.toHaveURL(SIGN_IN_URL);
    await expect(p.userMenuIcon).toBeVisible();
  });

  test(tcTitle(c.navigateWithin), tcDetails(c.navigateWithin, MODULE), async ({ sessionValidationPage: p, page }) => {
    await applyAllureLabels(c.navigateWithin, MODULE);
    for (const path of [ROUTE.PROTECTED, ROUTE.PROTECTED_ALT, ROUTE.PROTECTED]) {
      await p.openProtected(path);
      await expect(page).not.toHaveURL(SIGN_IN_URL);
      await expect(p.userMenuIcon).toBeVisible();
    }
  });

  test(tcTitle(c.reload), tcDetails(c.reload, MODULE), async ({ sessionValidationPage: p, page }) => {
    await applyAllureLabels(c.reload, MODULE);
    await p.openProtected();
    await p.reload();
    await expect(page).not.toHaveURL(SIGN_IN_URL);
    await expect(p.userMenuIcon).toBeVisible();
  });

  // ---- AF-3 missing / invalid session ------------------------------------------
  test(tcTitle(c.noCookies), tcDetails(c.noCookies, MODULE), async ({ sessionValidationPage: p, page }) => {
    await applyAllureLabels(c.noCookies, MODULE);
    await p.clearAllCookies();
    await p.openProtected();
    await expect(page).toHaveURL(SIGN_IN_URL);
    await expect(p.emailTextBox).toBeVisible();
    await expect(p.userMenuIcon).toHaveCount(0);
  });

  test(tcTitle(c.deepLinkReturnUrl), tcDetails(c.deepLinkReturnUrl, MODULE), async ({ sessionValidationPage: p, page }) => {
    await applyAllureLabels(c.deepLinkReturnUrl, MODULE);
    await p.clearAllCookies();
    await p.openProtected(ROUTE.PROTECTED);
    await expect(page).toHaveURL(new RegExp(`ReturnUrl=${encodeURIComponent(ROUTE.PROTECTED)}`, 'i'));
  });

  test(tcTitle(c.signInShown), tcDetails(c.signInShown, MODULE), async ({ sessionValidationPage: p }) => {
    await applyAllureLabels(c.signInShown, MODULE);
    await p.clearAllCookies();
    await p.openProtected();
    await expect(p.welcomeHeading).toBeVisible();
    await expect(p.emailTextBox).toBeVisible();
    await expect(p.passwordTextBox).toBeVisible();
    await expect(p.loginButton).toBeVisible();
    await expect(p.userMenuIcon).toHaveCount(0);
  });

  test(tcTitle(c.tamperedIdentity), tcDetails(c.tamperedIdentity, MODULE), async ({ sessionValidationPage: p, page }, testInfo) => {
    await applyAllureLabels(c.tamperedIdentity, MODULE);
    await recordTestValues(testInfo, { 'Cookie changed': COOKIE.IDENTITY });
    await p.corruptIdentityCookie();
    await p.openProtected();
    await expect(page).toHaveURL(SIGN_IN_URL);
    await expect(p.userMenuIcon).toHaveCount(0);
  });

  test(tcTitle(c.missingSessionId), tcDetails(c.missingSessionId, MODULE), async ({ sessionValidationPage: p, page }, testInfo) => {
    await applyAllureLabels(c.missingSessionId, MODULE);
    await recordTestValues(testInfo, { 'Cookie removed': COOKIE.SESSION });
    await p.openProtected(); // establishes the server-side session cookie
    await p.dropSessionIdCookie();
    await p.openProtected(ROUTE.PROTECTED_ALT);
    await expect(page).toHaveURL(SIGN_IN_URL);
  });

  test(tcTitle(c.invalidSessionId), tcDetails(c.invalidSessionId, MODULE), async ({ sessionValidationPage: p, page }, testInfo) => {
    await applyAllureLabels(c.invalidSessionId, MODULE);
    await recordTestValues(testInfo, { 'Cookie changed': COOKIE.SESSION, 'Value set': 'invalid-session-id' });
    await p.openProtected();
    await p.corruptSessionIdCookie('invalid-session-id');
    await p.openProtected(ROUTE.PROTECTED_ALT);
    await expect(page).toHaveURL(SIGN_IN_URL);
  });

  test(tcTitle(c.signInAfterRedirect), tcDetails(c.signInAfterRedirect, MODULE), async ({ sessionValidationPage: p, page }, testInfo) => {
    await applyAllureLabels(c.signInAfterRedirect, MODULE);
    await recordTestValues(testInfo, { 'User': env.userEmail });
    await p.clearAllCookies();
    await p.openProtected();
    await expect(page).toHaveURL(SIGN_IN_URL);
    await p.signIn(env.userEmail, env.userPassword);
    await expect(p.userMenuIcon).toBeVisible();
    await expect(page).not.toHaveURL(/\/Identity\/Account\/Login$/i);
  });

  // ---- AF-1 / AF-2 timeouts (real waits, own fresh session) -------------------------
  test.describe('timeouts', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test(tcTitle(c.idleActive), tcDetails(c.idleActive, MODULE), async ({ page }, testInfo) => {
      test.skip(!SETTINGS.IDLE_MINUTES, 'Set SESSION_IDLE_TIMEOUT_MINUTES (sandbox AUTH.SessionIdleTimeoutMinutes)');
      test.skip(SETTINGS.MAX_LIFETIME_MINUTES && SETTINGS.MAX_LIFETIME_MINUTES <= SETTINGS.IDLE_MINUTES * 2, 'Max lifetime too short for this case');
      const p = new SessionValidationPage(page);
      await applyAllureLabels(c.idleActive, MODULE);
      await recordTestValues(testInfo, { 'Idle limit (min)': SETTINGS.IDLE_MINUTES });
      testInfo.setTimeout(SETTINGS.IDLE_MINUTES * 3 * MIN + 120_000);
      await p.signIn(env.userEmail, env.userPassword);
      const steps = 3; // 3 x half idle window = 1.5 x idle limit
      for (let i = 0; i < steps; i++) {
        await p.wait((SETTINGS.IDLE_MINUTES * MIN) / 2);
        await p.openProtected();
        await expect(p.userMenuIcon).toBeVisible();
      }
      await expect(page).not.toHaveURL(SIGN_IN_URL);
    });

    test(tcTitle(c.idleExpired), tcDetails(c.idleExpired, MODULE), async ({ page }, testInfo) => {
      test.skip(!SETTINGS.IDLE_MINUTES, 'Set SESSION_IDLE_TIMEOUT_MINUTES (sandbox AUTH.SessionIdleTimeoutMinutes)');
      const p = new SessionValidationPage(page);
      await applyAllureLabels(c.idleExpired, MODULE);
      await recordTestValues(testInfo, { 'Idle limit (min)': SETTINGS.IDLE_MINUTES });
      testInfo.setTimeout(SETTINGS.IDLE_MINUTES * 2 * MIN + 120_000);
      await p.signIn(env.userEmail, env.userPassword);
      await p.wait(SETTINGS.IDLE_MINUTES * MIN + 15_000);
      await p.openProtected();
      await expect(page).toHaveURL(SIGN_IN_URL);
      await expect(p.userMenuIcon).toHaveCount(0);
    });

    test(tcTitle(c.idleSessionCleared), tcDetails(c.idleSessionCleared, MODULE), async ({ page }, testInfo) => {
      test.skip(!SETTINGS.IDLE_MINUTES, 'Set SESSION_IDLE_TIMEOUT_MINUTES (sandbox AUTH.SessionIdleTimeoutMinutes)');
      const p = new SessionValidationPage(page);
      await applyAllureLabels(c.idleSessionCleared, MODULE);
      await recordTestValues(testInfo, { 'Idle limit (min)': SETTINGS.IDLE_MINUTES });
      testInfo.setTimeout(SETTINGS.IDLE_MINUTES * 2 * MIN + 120_000);
      await p.signIn(env.userEmail, env.userPassword);
      await p.wait(SETTINGS.IDLE_MINUTES * MIN + 15_000);
      await p.openProtected();
      await expect(page).toHaveURL(SIGN_IN_URL);
      await p.openProtected(ROUTE.PROTECTED_ALT);
      await expect(page).toHaveURL(SIGN_IN_URL);
      await expect(p.userMenuIcon).toHaveCount(0);
    });

    test(tcTitle(c.maxLifetime), tcDetails(c.maxLifetime, MODULE), async ({ page }, testInfo) => {
      test.skip(!SETTINGS.MAX_LIFETIME_MINUTES, 'Set SESSION_MAX_LIFETIME_MINUTES (sandbox AUTH.SessionMaxLifetimeMinutes)');
      test.skip(SETTINGS.IDLE_MINUTES && SETTINGS.IDLE_MINUTES >= SETTINGS.MAX_LIFETIME_MINUTES, 'Idle limit must be shorter than the max lifetime');
      const p = new SessionValidationPage(page);
      await applyAllureLabels(c.maxLifetime, MODULE);
      await recordTestValues(testInfo, { 'Max lifetime (min)': SETTINGS.MAX_LIFETIME_MINUTES });
      testInfo.setTimeout(SETTINGS.MAX_LIFETIME_MINUTES * MIN + 240_000);
      const poll = Math.min(30_000, ((SETTINGS.IDLE_MINUTES || SETTINGS.MAX_LIFETIME_MINUTES) * MIN) / 2);
      await p.signIn(env.userEmail, env.userPassword);
      const end = Date.now() + SETTINGS.MAX_LIFETIME_MINUTES * MIN + 30_000;
      while (Date.now() < end && !SIGN_IN_URL.test(page.url())) {
        await p.wait(poll); // stay active: each request refreshes the idle timer only
        await p.openProtected();
      }
      await expect(page).toHaveURL(SIGN_IN_URL);
      await expect(p.userMenuIcon).toHaveCount(0);
    });
  });
});
