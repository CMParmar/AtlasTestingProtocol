// Reset Password via Email Token (use case 62286): Sign In -> "Need help Signing In?" -> Reset your password.
// Runs SIGNED OUT (the functional project's saved session is cleared below). Covers the request step (MF-1, MF-2, AF-1,
// AF-2, AF-3). The token / TOTP / new-password steps (MF-3 .. MF-5, AF-4 .. AF-8) start from the e-mailed link and stay
// manual. Requests for a real account send an e-mail, so TC-RP-010 / 011 need RESET_PASSWORD_ALLOW_SEND=true and a
// dedicated RESET_TARGET_EMAIL.

const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, ROUTE, TEXT, emails, cases: c } = require('../testData/resetPasswordData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues, knownDefectFor } = require('../utils/testCase');

const ALLOW_SEND = /^(1|true|yes)$/i.test(process.env.RESET_PASSWORD_ALLOW_SEND || '');

test.use({ storageState: { cookies: [], origins: [] } }); // signed out

test.describe('Reset Password via Email Token (62286)', () => {

  test.beforeEach(async ({ resetPasswordPage }, testInfo) => {
    knownDefectFor(testInfo, c);
    await resetPasswordPage.openResetPage();
  });

  // ---- MF-1 entry ---------------------------------------------------------
  test(tcTitle(c.entryLink), tcDetails(c.entryLink, MODULE), async ({ resetPasswordPage: p, page }) => {
    await applyAllureLabels(c.entryLink, MODULE);
    await p.openSignInPage();
    await expect(p.needHelpLink).toBeVisible();
    await p.click(p.needHelpLink);
    await expect(page).toHaveURL(new RegExp(ROUTE.RESET_PASSWORD, 'i'));
    await expect(p.heading).toBeVisible();
    await expect(p.emailTextBox).toBeVisible();
    await expect(p.sendResetLinkButton).toBeVisible();
    await expect(p.backToSignInLink).toBeVisible();
  });

  test(tcTitle(c.emailPreserved), tcDetails(c.emailPreserved, MODULE), async ({ resetPasswordPage: p }, testInfo) => {
    await applyAllureLabels(c.emailPreserved, MODULE);
    await recordTestValues(testInfo, { 'E-mail typed on Sign In': emails.typedOnSignIn });
    await p.openFromSignIn(emails.typedOnSignIn);
    await expect(p.heading).toBeVisible();
    await expect(p.emailTextBox).toHaveValue(emails.typedOnSignIn);
  });

  test(tcTitle(c.pageControls), tcDetails(c.pageControls, MODULE), async ({ resetPasswordPage: p }) => {
    await applyAllureLabels(c.pageControls, MODULE);
    await expect(p.heading).toBeVisible();
    await expect(p.emailLabel).toHaveText('Email');
    await expect(p.emailTextBox).toHaveAttribute('placeholder', 'name@example.com');
    await expect(p.emailTextBox).toHaveValue('');
    await expect(p.sendResetLinkButton).toBeVisible();
    await expect(p.sendResetLinkButton).toBeDisabled(); // nothing to send yet
    await expect(p.backToSignInLink).toBeVisible();
    await expect(p.logo).toBeVisible();
    await expect(p.serverErrorAlert).toHaveCount(0);
  });

  test(tcTitle(c.backToSignIn), tcDetails(c.backToSignIn, MODULE), async ({ resetPasswordPage: p, page }) => {
    await applyAllureLabels(c.backToSignIn, MODULE);
    await p.clickBackToSignIn();
    await expect(page).toHaveURL(new RegExp(ROUTE.LOGIN, 'i'));
    await expect(p.signInEmail).toBeVisible();
  });

  // ---- AF-1 invalid format -------------------------------------------------
  const invalidCase = (tc, email) =>
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ resetPasswordPage: p, page }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      await recordTestValues(testInfo, { 'E-mail entered': email });
      await p.requestReset(email);
      await expect(p.serverErrorAlert, `messages shown: ${await p.messageText()}`).toContainText(TEXT.INVALID_FORMAT);
      await expect(p.successAlert).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(ROUTE.RESET_PASSWORD, 'i'));
    });

  invalidCase(c.invalidFormat, emails.invalid);
  invalidCase(c.invalidFormatNoAt, emails.noAtSign);
  invalidCase(c.invalidFormatSpace, emails.withSpace);

  test(tcTitle(c.emptyEmail), tcDetails(c.emptyEmail, MODULE), async ({ resetPasswordPage: p, page }) => {
    await applyAllureLabels(c.emptyEmail, MODULE);
    await expect(p.sendResetLinkButton).toBeDisabled(); // an empty Email box cannot be submitted
    await p.enterEmail(emails.typedOnSignIn);
    await expect(p.sendResetLinkButton).toBeEnabled();
    await p.enterEmail(''); // cleared again
    await expect(p.sendResetLinkButton).toBeDisabled();
    await expect(p.successAlert).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(ROUTE.RESET_PASSWORD, 'i'));
  });

  // ---- AF-3 unknown e-mail (no e-mail is sent, nothing is stored) ---------------
  test(tcTitle(c.unknownEmail), tcDetails(c.unknownEmail, MODULE), async ({ resetPasswordPage: p }, testInfo) => {
    await applyAllureLabels(c.unknownEmail, MODULE);
    const email = emails.unknown();
    await recordTestValues(testInfo, { 'E-mail entered': email });
    await p.requestReset(email);
    await p.waitForAnswer();
    const shown = await p.messageText();
    expect(shown, 'the message must not reveal that the account does not exist').not.toMatch(TEXT.LEAK);
    expect(shown).toMatch(TEXT.GENERIC_SENT);
  });

  // ---- MF-2 / AF-2 real account (sends an e-mail, starts the throttle window) ----
  test.describe('sends a reset e-mail', () => {
    test.skip(!ALLOW_SEND || !env.resetTargetEmail,
      'Sends a real reset e-mail - set RESET_PASSWORD_ALLOW_SEND=true and RESET_TARGET_EMAIL (dedicated sandbox user)');
    test.describe.configure({ mode: 'serial' }); // the throttle test needs the request of the previous test

    test(tcTitle(c.requestSent), tcDetails(c.requestSent, MODULE), async ({ resetPasswordPage: p }, testInfo) => {
      await applyAllureLabels(c.requestSent, MODULE);
      await recordTestValues(testInfo, { 'E-mail entered': env.resetTargetEmail });
      await p.requestReset(env.resetTargetEmail);
      await p.waitForAnswer();
      // the generic message is the same for existing and unknown accounts (ASVS V2.1.12)
      expect(await p.messageText()).toMatch(TEXT.GENERIC_SENT);
    });

    test(tcTitle(c.throttled), tcDetails(c.throttled, MODULE), async ({ resetPasswordPage: p }, testInfo) => {
      await applyAllureLabels(c.throttled, MODULE);
      await recordTestValues(testInfo, { 'E-mail entered': env.resetTargetEmail });
      await p.requestReset(env.resetTargetEmail); // inside the window opened by TC-RP-010 (or by this request)
      await p.waitForAnswer();
      if (!TEXT.THROTTLE.test(await p.messageText())) {
        await p.openResetPage();
        await p.requestReset(env.resetTargetEmail);
        await p.waitForAnswer();
      }
      expect(await p.messageText()).toMatch(TEXT.THROTTLE);
    });
  });
});
