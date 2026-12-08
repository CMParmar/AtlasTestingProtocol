// Session Expiration (use case 62360): idle warning (MF-1), maximum-lifetime warning (MF-7) and session termination
// (MF-8). Uses the saved login (.auth/user.json). The sandbox limits are 1440 min, so every case simulates the timers in
// the browser (shortened window.sessionConfig, mocked session start) instead of waiting;
// the termination cases that sign out use a fresh context so the shared login stays valid for the other specs.

const { test, expect } = require('../fixtures/fixtures');
const { SessionExpirationPage } = require('../pages/session/sessionExpirationPage');
const { env } = require('../utils/testData');
const {
  MODULE, SIGN_IN_URL, IDLE_EXPIRED_URL, LIFETIME_EXPIRED_URL, SIM, TEXT, COUNTDOWN_PATTERN, cases: c,
} = require('../testData/sessionExpirationData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues } = require('../utils/testCase');

const WARNING_WAIT = 20_000; // idle warning opens ~6 s after load with the simulated limits
const FRESH = { cookies: [], origins: [] };

/** Opens the app with the simulated timers and waits for the signed-in page. */
async function openSimulated(p, sim) {
  await p.simulate(sim);
  await p.openProtected();
}

test.describe('Session Expiration (62360)', () => {
  // ---- MF-1 idle warning ---------------------------------------------------------
  test.describe('idle warning', () => {
    test(tcTitle(c.idleWarningShown), tcDetails(c.idleWarningShown, MODULE), async ({ sessionExpirationPage: p }, testInfo) => {
      await applyAllureLabels(c.idleWarningShown, MODULE);
      await recordTestValues(testInfo, { 'Idle limit (min)': SIM.IDLE_WARNING.idleTimeoutMinutes, 'Warning (min)': SIM.IDLE_WARNING.idleWarningMinutes });
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      await expect(p.idleWarningTitle).toHaveText(TEXT.WARNING_TITLE);
      await expect(p.idleCountdown).toHaveText(COUNTDOWN_PATTERN);
    });

    test(tcTitle(c.idleWarningMessage), tcDetails(c.idleWarningMessage, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.idleWarningMessage, MODULE);
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      await expect(p.idleMessage).toHaveText(TEXT.IDLE_MESSAGE);
      await expect(p.extendSessionButton).toBeVisible();
      await expect(p.extendSessionButton).toHaveText(/Extend session/i);
      await expect(p.signOutNowButton).toBeVisible();
      await expect(p.signOutNowButton).toHaveText(/Sign Out Now/i);
    });

    test(tcTitle(c.idleCountdownFormat), tcDetails(c.idleCountdownFormat, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.idleCountdownFormat, MODULE);
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      await expect(p.idleCountdown).toHaveText(COUNTDOWN_PATTERN);
      expect(await p.idleCountdownSeconds()).toBeLessThanOrEqual(SIM.IDLE_WARNING.idleWarningMinutes * 60);
    });

    test(tcTitle(c.idleCountdownUpdates), tcDetails(c.idleCountdownUpdates, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.idleCountdownUpdates, MODULE);
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleCountdown).toHaveText(COUNTDOWN_PATTERN);
      const before = await p.idleCountdownSeconds();
      await p.wait(3_000);
      const after = await p.idleCountdownSeconds();
      expect(after).toBeLessThan(before);
      expect(before - after).toBeGreaterThanOrEqual(2);
    });

    test(tcTitle(c.idleWarningNotBlocking), tcDetails(c.idleWarningNotBlocking, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.idleWarningNotBlocking, MODULE);
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      await expect(p.anyBackdrop).toHaveCount(0);
      await expect(p.userMenuIcon).toBeVisible();
    });

    test(tcTitle(c.idleNoWarningEarly), tcDetails(c.idleNoWarningEarly, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.idleNoWarningEarly, MODULE);
      await openSimulated(p, SIM.IDLE_BEFORE_WARNING);
      await p.wait(2_500); // the check runs every second
      await expect(p.idleWarning).toBeHidden();
      await expect(p.userMenuIcon).toBeVisible();
    });

    test(tcTitle(c.extendSession), tcDetails(c.extendSession, MODULE), async ({ sessionExpirationPage: p, page }) => {
      await applyAllureLabels(c.extendSession, MODULE);
      const calls = p.trackExtendCalls();
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      await p.extendSession();
      await expect(p.idleWarning).toBeHidden();
      await expect(page).not.toHaveURL(SIGN_IN_URL);
      await expect(p.userMenuIcon).toBeVisible();
      expect(calls).toContain(200);
    });

    test(tcTitle(c.extendResetsIdle), tcDetails(c.extendResetsIdle, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.extendResetsIdle, MODULE);
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      const before = await p.lastActivityAt();
      await p.extendSession();
      await expect(p.idleWarning).toBeHidden();
      expect(await p.lastActivityAt()).toBeGreaterThan(before);
      await p.wait(2_500);
      await expect(p.idleWarning).toBeHidden();
    });

    test(tcTitle(c.extendFailsExpired), tcDetails(c.extendFailsExpired, MODULE), async ({ sessionExpirationPage: p, page }) => {
      await applyAllureLabels(c.extendFailsExpired, MODULE);
      await openSimulated(p, SIM.IDLE_WARNING);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      await p.mockExtendStatus(440);
      await p.extendSession();
      await expect(page).toHaveURL(IDLE_EXPIRED_URL, { timeout: 30_000 });
      await expect(p.userMenuIcon).toHaveCount(0);
    });

    test(tcTitle(c.idleCountdownZero), tcDetails(c.idleCountdownZero, MODULE), async ({ sessionExpirationPage: p, page }) => {
      await applyAllureLabels(c.idleCountdownZero, MODULE);
      await openSimulated(p, SIM.IDLE_COUNTDOWN_ZERO);
      await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
      await expect(page).toHaveURL(IDLE_EXPIRED_URL, { timeout: 30_000 });
      await expect(p.userMenuIcon).toHaveCount(0);
    });

    test.describe('sign out', () => {
      test.use({ storageState: FRESH });

      test(tcTitle(c.signOutNow), tcDetails(c.signOutNow, MODULE), async ({ page }) => {
        const p = new SessionExpirationPage(page);
        await applyAllureLabels(c.signOutNow, MODULE);
        await p.open('/Identity/Account/Login');
        await p.signIn(env.userEmail, env.userPassword);
        await p.simulate(SIM.IDLE_WARNING);
        await p.openProtected();
        await expect(p.idleWarning).toBeVisible({ timeout: WARNING_WAIT });
        await p.signOutNow();
        await expect(page).toHaveURL(SIGN_IN_URL);
        await p.openProtected();
        await expect(page).toHaveURL(SIGN_IN_URL);
        await expect(p.userMenuIcon).toHaveCount(0);
      });
    });
  });

  // ---- MF-7 maximum-lifetime warning ----------------------------------------------
  test.describe('lifetime warning', () => {
    test(tcTitle(c.lifetimeWarningShown), tcDetails(c.lifetimeWarningShown, MODULE), async ({ sessionExpirationPage: p }, testInfo) => {
      await applyAllureLabels(c.lifetimeWarningShown, MODULE);
      await recordTestValues(testInfo, { 'Lifetime (min)': SIM.LIFETIME_WARNING.maxLifetimeMinutes, 'Warning (min)': SIM.LIFETIME_WARNING.maxLifetimeWarningMinutes });
      await openSimulated(p, SIM.LIFETIME_WARNING);
      await expect(p.lifetimeWarning).toBeVisible();
      await expect(p.lifetimeWarningTitle).toHaveText(TEXT.WARNING_TITLE);
      await expect(p.lifetimeCountdown).toHaveText(COUNTDOWN_PATTERN);
    });

    test(tcTitle(c.lifetimeWarningMessage), tcDetails(c.lifetimeWarningMessage, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.lifetimeWarningMessage, MODULE);
      await openSimulated(p, SIM.LIFETIME_WARNING);
      await expect(p.lifetimeMessage).toHaveText(TEXT.LIFETIME_MESSAGE);
      await expect(p.lifetimeButtons).toHaveCount(0);
      await expect(p.passwordTextBox).toHaveCount(0);
      await expect(p.extendSessionButton).toBeHidden();
    });

    test(tcTitle(c.lifetimeCountdown), tcDetails(c.lifetimeCountdown, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.lifetimeCountdown, MODULE);
      await openSimulated(p, SIM.LIFETIME_WARNING);
      await expect(p.lifetimeCountdown).toHaveText(COUNTDOWN_PATTERN);
      const before = await p.lifetimeCountdownSeconds();
      expect(before).toBeLessThanOrEqual(SIM.LIFETIME_WARNING.maxLifetimeWarningMinutes * 60);
      await p.wait(3_000);
      const after = await p.lifetimeCountdownSeconds();
      expect(after).toBeLessThan(before);
      expect(before - after).toBeGreaterThanOrEqual(2);
    });

    test(tcTitle(c.lifetimeDismiss), tcDetails(c.lifetimeDismiss, MODULE), async ({ sessionExpirationPage: p, page }) => {
      await applyAllureLabels(c.lifetimeDismiss, MODULE);
      await openSimulated(p, SIM.LIFETIME_WARNING);
      await expect(p.lifetimeWarning).toBeVisible();
      await p.dismissLifetimeWarning();
      await expect(p.lifetimeWarning).toBeHidden();
      await expect(page).not.toHaveURL(SIGN_IN_URL);
      await expect(p.userMenuIcon).toBeVisible();
    });

    test(tcTitle(c.lifetimeNoWarningEarly), tcDetails(c.lifetimeNoWarningEarly, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.lifetimeNoWarningEarly, MODULE);
      await openSimulated(p, SIM.LIFETIME_BEFORE_WARNING);
      await p.wait(2_500);
      await expect(p.lifetimeWarning).toBeHidden();
      await expect(p.userMenuIcon).toBeVisible();
    });

    test(tcTitle(c.lifetimeActivityNoReset), tcDetails(c.lifetimeActivityNoReset, MODULE), async ({ sessionExpirationPage: p }) => {
      await applyAllureLabels(c.lifetimeActivityNoReset, MODULE);
      // idle limit stays long: only the lifetime clock is due
      await openSimulated(p, { ...SIM.LIFETIME_WARNING, idleTimeoutMinutes: 60, idleWarningMinutes: 2 });
      await expect(p.lifetimeWarning).toBeVisible();
      const before = await p.lifetimeCountdownSeconds();
      await p.quickSearchInput.click(); // user activity
      await p.wait(2_500);
      await expect(p.lifetimeWarning).toBeVisible();
      expect(await p.lifetimeCountdownSeconds()).toBeLessThan(before);
    });
  });

  // ---- MF-8 session termination ------------------------------------------------
  test.describe('termination', () => {
    test(tcTitle(c.idleTermination), tcDetails(c.idleTermination, MODULE), async ({ sessionExpirationPage: p, page }, testInfo) => {
      await applyAllureLabels(c.idleTermination, MODULE);
      await recordTestValues(testInfo, { 'Idle limit (s)': SIM.IDLE_EXPIRED.idleTimeoutMinutes * 60 });
      await p.simulate(SIM.IDLE_EXPIRED);
      await p.open('/RecentlyViewed');
      await expect(page).toHaveURL(IDLE_EXPIRED_URL, { timeout: 30_000 });
      await expect(p.emailTextBox).toBeVisible();
    });

    test(tcTitle(c.lifetimeTermination), tcDetails(c.lifetimeTermination, MODULE), async ({ sessionExpirationPage: p, page }, testInfo) => {
      await applyAllureLabels(c.lifetimeTermination, MODULE);
      await recordTestValues(testInfo, { 'Lifetime (min)': SIM.LIFETIME_EXPIRED.maxLifetimeMinutes, 'Session age (min)': SIM.LIFETIME_EXPIRED.sessionAgeMs / 60_000 });
      await p.simulate(SIM.LIFETIME_EXPIRED);
      await p.open('/RecentlyViewed');
      await expect(page).toHaveURL(LIFETIME_EXPIRED_URL);
      await expect(p.emailTextBox).toBeVisible();
    });

    test(tcTitle(c.noReauthModal), tcDetails(c.noReauthModal, MODULE), async ({ sessionExpirationPage: p, page }) => {
      await applyAllureLabels(c.noReauthModal, MODULE);
      await p.simulate(SIM.IDLE_EXPIRED);
      await p.open('/RecentlyViewed');
      await expect(page).toHaveURL(IDLE_EXPIRED_URL, { timeout: 30_000 });
      await expect(p.welcomeHeading).toBeVisible();
      await expect(p.stillThereModal).toHaveCount(0);
      await expect(p.anyBackdrop).toHaveCount(0);
      await expect(p.idleWarning).toBeHidden();
      await expect(p.lifetimeWarning).toBeHidden();
      await expect(p.passwordTextBox).toHaveCount(1); // only the standard Sign In form
    });

    test(tcTitle(c.signInFormAfterExpiry), tcDetails(c.signInFormAfterExpiry, MODULE), async ({ sessionExpirationPage: p, page }) => {
      await applyAllureLabels(c.signInFormAfterExpiry, MODULE);
      await p.simulate(SIM.LIFETIME_EXPIRED);
      await p.open('/RecentlyViewed');
      await expect(page).toHaveURL(LIFETIME_EXPIRED_URL);
      await expect(p.welcomeHeading).toBeVisible();
      await expect(p.emailTextBox).toBeVisible();
      await expect(p.passwordTextBox).toBeVisible();
      await expect(p.loginButton).toBeVisible();
      await expect(p.userMenuIcon).toHaveCount(0);
    });

    test(tcTitle(c.warningsHiddenOnSignIn), tcDetails(c.warningsHiddenOnSignIn, MODULE), async ({ browser }) => {
      const context = await browser.newContext({ storageState: FRESH });
      const page = await context.newPage();
      const p = new SessionExpirationPage(page);
      await applyAllureLabels(c.warningsHiddenOnSignIn, MODULE);
      try {
        await p.open('/Identity/Account/Login');
        await expect(p.emailTextBox).toBeVisible();
        await expect(p.idleWarning).toHaveCount(0);
        await expect(p.lifetimeWarning).toHaveCount(0);
        expect((await p.sessionConfig())?.isAuthenticated ?? false).toBeFalsy();
      } finally {
        await context.close();
      }
    });

    // ---- these cases really end the session on the server: own fresh login ------------
    test.describe('own session', () => {
      test.use({ storageState: FRESH });

      test(tcTitle(c.protectedAfterExpiry), tcDetails(c.protectedAfterExpiry, MODULE), async ({ page }) => {
        const p = new SessionExpirationPage(page);
        await applyAllureLabels(c.protectedAfterExpiry, MODULE);
        await p.open('/Identity/Account/Login');
        await p.signIn(env.userEmail, env.userPassword);
        await p.simulate(SIM.IDLE_EXPIRED);
        await p.open('/RecentlyViewed');
        await expect(page).toHaveURL(IDLE_EXPIRED_URL, { timeout: 30_000 });
        await page.context().clearCookies(); // the terminated session's tokens are gone
        await p.openProtected();
        await expect(page).toHaveURL(SIGN_IN_URL);
        await expect(p.userMenuIcon).toHaveCount(0);
      });

      test(tcTitle(c.signInAfterExpiry), tcDetails(c.signInAfterExpiry, MODULE), async ({ page, browser }, testInfo) => {
        const p = new SessionExpirationPage(page);
        await applyAllureLabels(c.signInAfterExpiry, MODULE);
        await recordTestValues(testInfo, { 'User': env.userEmail });
        await p.open('/Identity/Account/Login');
        await p.signIn(env.userEmail, env.userPassword);
        await p.simulate(SIM.LIFETIME_EXPIRED);
        await p.open('/RecentlyViewed');
        await expect(page).toHaveURL(LIFETIME_EXPIRED_URL);
        // the simulation stays in this page, so the new sign-in runs in a clean context
        const context = await browser.newContext({ storageState: FRESH });
        try {
          const next = new SessionExpirationPage(await context.newPage());
          await next.open('/Identity/Account/Login');
          await next.signIn(env.userEmail, env.userPassword);
          await expect(next.userMenuIcon).toBeVisible();
          await expect(next.idleWarning).toBeHidden();
          await expect(next.lifetimeWarning).toBeHidden();
        } finally {
          await context.close();
        }
      });
    });
  });

  // ---- Settings -------------------------------------------------------------------
  test(tcTitle(c.settingsDefaults), tcDetails(c.settingsDefaults, MODULE), async ({ sessionExpirationPage: p }) => {
    await applyAllureLabels(c.settingsDefaults, MODULE);
    await p.openProtected();
    const cfg = await p.sessionConfig();
    expect(cfg.isAuthenticated).toBe(true);
    expect(cfg.idleWarningMinutes).toBeGreaterThan(0);
    expect(cfg.idleTimeoutMinutes).toBeGreaterThan(cfg.idleWarningMinutes);
    expect(cfg.maxLifetimeWarningMinutes).toBeGreaterThan(0);
    expect(cfg.maxLifetimeMinutes).toBeGreaterThan(cfg.maxLifetimeWarningMinutes);
  });
});
