const { test, expect } = require('../fixtures/fixtures');
const { MODULE, MISSING_PATHS, HANDLED_PATH, HANDLED_LANDING, PROTECTED_PATH, unhandledCases: c, notAutomated: na } = require('../testData/processUnhandledExceptionData');
const { SIGN_IN, ROUTES } = require('../utils/constants');
const { tcDetails, tcTitle, applyAllureLabels } = require('../utils/testCase');

/**
 * Use case 62396 - Process Unhandled Exception (module CORE). The use case has no screen or endpoint: an exception nobody caught
 * ends the session and sends a UI caller to Sign In with reason=UnhandledException (API caller: HTTP 500).
 *
 * 7 automated cases (TC_UEX_001 - TC_UEX_007): the Sign In page for reason=UnhandledException (messages, usable form, no technical
 * detail, signing in again), a signed-out user is sent to Sign In, a handled error keeps the session, and the routes do not exist.
 * Not automated (9 cases, TC_UEX_008 - TC_UEX_016, reasons in testData/processUnhandledExceptionData.js): payload, Xselera trigger,
 * throttle, real session termination, API 500, trigger failure, no CorrelationID, no user context and background processes.
 *
 * Nothing is created: no cleanup needed. Runs in parallel (every case only reads / signs in).
 */

const signedOut = { cookies: [], origins: [] };

test.describe('Core - Process Unhandled Exception (62396)', () => {
  // ================================================================== MF-1 step 5: UI context (signed out)
  test.describe('Sign In after an unhandled exception', () => {
    test.use({ storageState: signedOut });

    test(tcTitle(c.signInMessage), tcDetails(c.signInMessage, MODULE), async ({ processUnhandledExceptionPage: pue }) => {
      await applyAllureLabels(c.signInMessage, MODULE);
      await pue.openUnhandledSignIn();
      await test.step('"Something went wrong, and we signed you out" is shown', async () => {
        await expect(pue.unhandledMessage).toBeVisible();
      });
      await test.step('The tech team was alerted note is shown', async () => {
        await expect(pue.unhandledNote).toBeVisible();
      });
    });

    test(tcTitle(c.signInUsable), tcDetails(c.signInUsable, MODULE), async ({ processUnhandledExceptionPage: pue }) => {
      await applyAllureLabels(c.signInUsable, MODULE);
      await pue.openUnhandledSignIn();
      await expect(pue.emailTextBox, 'email').toBeEditable();
      await expect(pue.passwordTextBox, 'password').toBeEditable();
      await expect(pue.loginButton, 'Sign In button').toBeEnabled();
    });

    test(tcTitle(c.noTechnicalDetail), tcDetails(c.noTechnicalDetail, MODULE), async ({ processUnhandledExceptionPage: pue }) => {
      await applyAllureLabels(c.noTechnicalDetail, MODULE);
      await pue.openUnhandledSignIn();
      await expect(pue.unhandledMessage).toBeVisible();
      const text = await pue.bodyText();
      expect(text, 'page text').not.toMatch(SIGN_IN.SERVER_ERROR_LEAK_PATTERN);
    });

    test(tcTitle(c.signInAgain), tcDetails(c.signInAgain, MODULE), async ({ processUnhandledExceptionPage: pue }) => {
      await applyAllureLabels(c.signInAgain, MODULE);
      await pue.openUnhandledSignIn();
      await pue.signIn(process.env.LOGIN_EMAIL, process.env.LOGIN_PASSWORD);
      await expect(pue.userMenu, 'user menu after signing in').toBeVisible({ timeout: 60_000 });
    });

    test(tcTitle(c.signedOut), tcDetails(c.signedOut, MODULE), async ({ processUnhandledExceptionPage: pue }) => {
      await applyAllureLabels(c.signedOut, MODULE);
      const landed = await pue.openAndGetPath(PROTECTED_PATH);
      expect(landed, 'landing page').toContain(ROUTES.LOGIN);
      await expect(pue.welcomeHeading).toBeVisible();
    });
  });

  // ================================================================== handled exception is out of scope
  test(tcTitle(c.handledErrorKeepsSession), tcDetails(c.handledErrorKeepsSession, MODULE), async ({ processUnhandledExceptionPage: pue }) => {
    await applyAllureLabels(c.handledErrorKeepsSession, MODULE);
    const landed = await pue.openAndGetPath(HANDLED_PATH);
    await test.step('The handled Record Not Found page is shown', async () => {
      expect(landed, 'landing page').toContain(HANDLED_LANDING);
      await expect(pue.recordNotFoundHeading).toBeVisible();
    });
    await test.step('The user is not sent to Sign In and stays signed in', async () => {
      expect(landed, 'landing page').not.toContain(ROUTES.LOGIN);
      await expect(pue.userMenu).toBeVisible();
    });
  });

  // ================================================================== out of scope today
  test(tcTitle(c.noScreens), tcDetails(c.noScreens, MODULE), async ({ processUnhandledExceptionPage: pue }) => {
    await applyAllureLabels(c.noScreens, MODULE);
    for (const path of MISSING_PATHS) {
      await test.step(`${path} does not exist`, async () => {
        expect(await pue.statusOf(path), `${path} status`).toBe(404);
      });
    }
  });

  // ================================================================== not automated
  for (const tc of Object.values(na)) {
    test.skip(tcTitle(tc), tcDetails(tc, MODULE), async () => { /* see the case description */ });
  }
});
