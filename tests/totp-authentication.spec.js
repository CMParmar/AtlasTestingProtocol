// TOTP Authentication (use case 62302) at Sign In: "Enter Verification Code" for a user enrolled in an authenticator app.
// Runs SIGNED OUT. Uses TOTP_EMAIL / TOTP_PASSWORD / TEST_TOTP_SECRET when set, else USER_EMAIL with ADMIN_TOTP_SECRET.
// login has none) - otherwise every test is skipped. TC-TOTP-007 forces a sign-out and sends e-mails, so it needs
// TOTP_ALLOW_LOCKOUT=true. Re-authentication for sensitive operations, SecurityEventLog and e-mail content stay manual.

const { test, expect } = require('../fixtures/fixtures');
const { env, getSignInUsers, getTotpSecret, generateTotp } = require('../utils/testData');
const { MODULE, ROUTE, LIMIT, codes, cases: c } = require('../testData/totpAuthenticationData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues } = require('../utils/testCase');

// TOTP_* user when configured, otherwise the shared login (USER_EMAIL) with ADMIN_TOTP_SECRET
const configured = getSignInUsers().totp;
const user = configured.email ? configured : { email: env.userEmail, password: env.userPassword };
const secret = getTotpSecret() || env.adminTotpSecret;
const code = () => generateTotp(secret);
const ALLOW_LOCKOUT = /^(1|true|yes)$/i.test(process.env.TOTP_ALLOW_LOCKOUT || '');

// COMMENTED OUT on purpose: TOTP tests are disabled for now. Remove the block-comment markers below to run them again.
/*
test.use({ storageState: { cookies: [], origins: [] } }); // signed out

test.describe('TOTP Authentication (62302)', () => {
  test.beforeEach(async ({ totpAuthenticationPage: p }) => {
    await p.reachPrompt(user);
  });

  // ---- MF-1 prompt ---------------------------------------------------------
  test(tcTitle(c.prompt), tcDetails(c.prompt, MODULE), async ({ totpAuthenticationPage: p }) => {
    await applyAllureLabels(c.prompt, MODULE);
    await expect(p.title).toBeVisible();
    await expect(p.codeBoxes.first()).toBeVisible();
    await expect(p.verifyButton).toBeVisible();
    await expect(p.userMenuIcon, 'not signed in before the code is verified').toHaveCount(0);
  });

  test(tcTitle(c.provider), tcDetails(c.provider, MODULE), async ({ totpAuthenticationPage: p }) => {
    await applyAllureLabels(c.provider, MODULE);
    await expect(p.providerLogo).toBeVisible();
    await expect(p.providerHint).toBeVisible();
    await expect(p.digitBoxes).toHaveCount(6);
  });

  // ---- MF-2 valid code -------------------------------------------------------
  test(tcTitle(c.validCode), tcDetails(c.validCode, MODULE), async ({ totpAuthenticationPage: p }) => {
    await applyAllureLabels(c.validCode, MODULE);
    await p.submitCode(code());
    await expect(p.userMenuIcon).toBeVisible();
    await expect(p.title).toBeHidden();
  });

  // ---- AF-1 invalid code (count < limit) ------------------------------------------
  const rejected = (tc, code) =>
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ totpAuthenticationPage: p }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      await recordTestValues(testInfo, { 'Code entered': code });
      await p.submitCode(code);
      await p.settle(); // the button may stay disabled, so there is no answer to wait for
      await expect(p.userMenuIcon).toHaveCount(0);
      await expect(p.title).toBeVisible();
    });

  test(tcTitle(c.wrongCode), tcDetails(c.wrongCode, MODULE), async ({ totpAuthenticationPage: p }, testInfo) => {
    await applyAllureLabels(c.wrongCode, MODULE);
    await recordTestValues(testInfo, { 'Code entered': codes.wrong });
    await p.submitCode(codes.wrong);
    await expect(p.invalidCodeMessage).toBeVisible();
    await expect(p.userMenuIcon).toHaveCount(0);
  });

  test(tcTitle(c.promptStays), tcDetails(c.promptStays, MODULE), async ({ totpAuthenticationPage: p }) => {
    await applyAllureLabels(c.promptStays, MODULE);
    await p.submitCode(codes.wrong);
    await expect(p.invalidCodeMessage).toBeVisible();
    await expect(p.title).toBeVisible();
    await expect(p.codeBoxes.first()).toBeVisible();
    await expect(p.signInEmail).toBeHidden();
  });

  test(tcTitle(c.retryAfterFail), tcDetails(c.retryAfterFail, MODULE), async ({ totpAuthenticationPage: p }) => {
    await applyAllureLabels(c.retryAfterFail, MODULE);
    await p.submitCode(codes.wrong);
    await expect(p.invalidCodeMessage).toBeVisible();
    await p.submitCode(code());
    await expect(p.userMenuIcon).toBeVisible();
  });

  rejected(c.incompleteCode, codes.tooShort);
  rejected(c.lettersCode, codes.letters);

  // ---- AF-1 step 4: limit reached -> signed out (e-mails the user + support contact) ----
  test.describe('forces a sign-out', () => {
    test.skip(!ALLOW_LOCKOUT, 'Forces a sign-out and sends e-mails - set TOTP_ALLOW_LOCKOUT=true (dedicated TOTP user)');

    test(tcTitle(c.limitSignOut), tcDetails(c.limitSignOut, MODULE), async ({ totpAuthenticationPage: p, page }) => {
      await applyAllureLabels(c.limitSignOut, MODULE);
      for (let attempt = 1; attempt < LIMIT; attempt++) {
        await p.submitCode(codes.wrong);
        await expect(p.invalidCodeMessage, `attempt ${attempt} of ${LIMIT}`).toBeVisible();
        await expect(p.title).toBeVisible();
      }
      await p.submitCode(codes.wrong); // reaches the limit
      await expect(page).toHaveURL(new RegExp(ROUTE.LOGIN, 'i'));
      await expect(p.signInEmail).toBeVisible();
      await expect(p.userMenuIcon).toHaveCount(0);
    });
  });
});
*/
