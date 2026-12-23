// @ts-check
// Logs in once through the login page object and saves the session for signed-in specs.
// Credentials come from the single root .env file (loaded by playwright.config.js).

const { test: setup, expect } = require('../fixtures/pages.fixture');
const { getLoginCredentials } = require('../utils/testData');
const { TASK, ROUTES } = require('../utils/constants');

setup('login once and save session', async ({ page, loginPage, taskPage }) => {
  setup.setTimeout(600_000); // slow navigation attempts, plus the waits below when the sandbox signs the user out
  const { email, password } = getLoginCredentials();
  if (!email || !password) throw new Error('Set LOGIN_EMAIL and LOGIN_PASSWORD in the root .env file');

  // Not signed in yet, so this lands on the login page. The slow sandbox sometimes never fires `load` in time (or drops the
  // connection): wait for DOMContentLoaded only and retry the navigation. Opening a page is not a sign-in attempt, so no lockout risk.
  async function openSignInPage() {
    for (let attempt = 1; ; attempt++) {
      try {
        await page.goto(ROUTES.TASK, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        return;
      } catch (error) {
        if (attempt >= 3 || !/net::ERR_|Timeout/.test(String(error.message))) throw error;
        await page.waitForTimeout(3_000 * attempt);
      }
    }
  }

  // After an unhandled server error the app shows "we signed you out" and can keep the shared user out for a few minutes.
  // Only that page is retried, after a wait.
  const signedOutByServer = page.getByText(/something went wrong, and we signed you out/i);
  const signInError = loginPage.errorBanner.filter({ hasText: /\S/ });
  const WAITS = [60_000, 120_000];
  for (let attempt = 0; ; attempt++) {
    await openSignInPage();
    await loginPage.signInWith(email, password);
    await page.waitForURL(TASK.TASK_URL_PATTERN, { timeout: 30_000 }).catch(() => { /* reported below */ });
    if (!(await signedOutByServer.isVisible())) break;
    if (attempt >= WAITS.length) {
      throw new Error(`The sandbox answered sign-in with "Something went wrong, and we signed you out" ${attempt + 1} times. `
        + 'This is a server error in the application, not a test failure: try signing in by hand and report it to the app team.');
    }
    await page.waitForTimeout(WAITS[attempt]);
  }

  // Stop at once on a sign-in error (wrong password, lockout, disabled account): waiting or retrying would only
  // add failed attempts and lock the shared sandbox user. Show the app's own message instead of a URL timeout.
  if (!TASK.TASK_URL_PATTERN.test(page.url())) {
    const message = (await signInError.innerText().catch(() => '')).trim();
    throw new Error(`Sign-in failed for ${email}: ${message || 'still on the Sign In page'}\n`
      + 'Check LOGIN_EMAIL / LOGIN_PASSWORD in .env (quote values that contain #). After a lockout, wait it out or ask an admin to unlock the user.');
  }
  await expect(page).toHaveURL(TASK.TASK_URL_PATTERN);
  await expect(taskPage.addTaskButton).toBeVisible();
  await page.context().storageState({ path: '.auth/user.json' });
});
