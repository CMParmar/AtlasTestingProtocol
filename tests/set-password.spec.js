// Set Password (module AUTH, use case 62318), exercised through the signed-in Change password form
// (/Identity/Account/Manage/ChangePassword). Uses the storageState of the setup project (functional project, no retries).
//
// The app verifies the CURRENT password first, so every policy check submits the real current password from .env
// (a rejected new password changes nothing). TC-SP-014 / 015 really change the password and restore it in a finally
// block; they run only with SET_PASSWORD_ALLOW_CHANGE=true because the signed-in user is shared by the whole suite.
// Not automated: Security Event log row, confirmation e-mail, key-vault pepper / ProhibitedPassword table, per-role minimum.

const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, TEXT, USER_NAME, PAD, passwords, cases: c } = require('../testData/setPasswordData');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues, knownDefectFor } = require('../utils/testCase');

const ALLOW_CHANGE = /^(1|true|yes)$/i.test(process.env.SET_PASSWORD_ALLOW_CHANGE || '');

test.describe('Set Password (62318)', () => {

  test.beforeEach(async ({ setPasswordPage }, testInfo) => {
    knownDefectFor(testInfo, c);
    await setPasswordPage.openFromAccountMenu();
  });

  /** Submits `next` with the correct current password and expects a rejection that matches `message`. */
  async function expectRejected(p, next, message, confirm = next) {
    await p.submitPassword(env.userPassword, next, confirm);
    // either the rejection or (defect) the app's "password changed" message appears
    await p.errors.or(p.successMessage).first().waitFor({ state: 'visible' });
    if (await p.successMessage.first().isVisible()) {
      // SAFETY: the shared user's password really changed -> put the original back before failing
      await p.openPasswordPage();
      await p.submitPassword(next, env.userPassword);
      await expect(p.successMessage.first(), 'original password could NOT be restored - fix it by hand').toBeVisible();
      throw new Error(`Defect: the app accepted a password that must be rejected (${message}). The original password was restored.`);
    }
    await expect(p.errors.filter({ hasText: message }).first(), `errors shown: ${await p.errorText()}`).toBeVisible();
  }

  const rejectCase = (tc, next, message, values = () => ({})) =>
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ setPasswordPage: p }, testInfo) => {
      await applyAllureLabels(tc, MODULE);
      await recordTestValues(testInfo, { 'New password length': String(next.length), ...values() });
      await expectRejected(p, next, message);
    });

  // ---- MF-2 length -------------------------------------------------------
  rejectCase(c.tooShort, passwords.short, TEXT.TOO_SHORT);
  rejectCase(c.tooLong, passwords.tooLong, TEXT.TOO_LONG);

  // ---- MF-3 personal information ------------------------------------------
  rejectCase(c.containsEmail, `${env.userEmail}${PAD}`, TEXT.DISALLOWED_INFO);
  rejectCase(c.containsFirst, `${PAD}${USER_NAME.first}9`, TEXT.DISALLOWED_INFO);
  rejectCase(c.containsLast, `${PAD}${USER_NAME.last}9`, TEXT.DISALLOWED_INFO);
  rejectCase(c.containsDisplay, `${PAD}${USER_NAME.display}9`, TEXT.DISALLOWED_INFO);
  rejectCase(c.nameCaseInsensitive, `${PAD}${USER_NAME.first.toUpperCase()}9`, TEXT.DISALLOWED_INFO);

  // ---- MF-4 blocklist -----------------------------------------------------
  rejectCase(c.common, passwords.common, TEXT.TOO_COMMON);

  // ---- Form validation ----------------------------------------------------
  test(tcTitle(c.mismatch), tcDetails(c.mismatch, MODULE), async ({ setPasswordPage: p }) => {
    await applyAllureLabels(c.mismatch, MODULE);
    await p.submitPassword(env.userPassword, passwords.strong(), `${passwords.strong()}x`);
    await expect(p.confirmPasswordError).toContainText(TEXT.MISMATCH);
  });

  test(tcTitle(c.newRequired), tcDetails(c.newRequired, MODULE), async ({ setPasswordPage: p }) => {
    await applyAllureLabels(c.newRequired, MODULE);
    await p.submitPassword(env.userPassword, '', '');
    await expect(p.newPasswordError).toContainText(TEXT.NEW_REQUIRED);
  });

  test(tcTitle(c.wrongCurrent), tcDetails(c.wrongCurrent, MODULE), async ({ setPasswordPage: p }) => {
    await applyAllureLabels(c.wrongCurrent, MODULE);
    await p.submitPassword(`${env.userPassword}-wrong`, passwords.strong());
    await expect(p.errors.filter({ hasText: TEXT.INCORRECT_CURRENT }).first()).toBeVisible();
    await expect(p.successMessage).toHaveCount(0);
  });

  test(tcTitle(c.currentRequired), tcDetails(c.currentRequired, MODULE), async ({ setPasswordPage: p }) => {
    await applyAllureLabels(c.currentRequired, MODULE);
    await p.submitPassword('', passwords.strong());
    await expect(p.currentPasswordError).toContainText(TEXT.CURRENT_REQUIRED);
  });

  test(tcTitle(c.fieldsMasked), tcDetails(c.fieldsMasked, MODULE), async ({ setPasswordPage: p }) => {
    await applyAllureLabels(c.fieldsMasked, MODULE);
    const pasted = passwords.atMaxLength;
    await p.newPassword.fill(pasted); // fill() sets the value in one go, like a paste
    await p.confirmPassword.fill(pasted);
    for (const field of [p.currentPassword, p.newPassword, p.confirmPassword]) {
      await expect(field).toHaveAttribute('type', 'password');
    }
    expect(await p.fieldValues()).toMatchObject({ next: pasted, confirm: pasted });
  });

  // ---- MF-5 success (changes the shared user's password, then restores it) --
  test.describe('changes the password', () => {
    test.skip(!ALLOW_CHANGE, 'Changes the real password (and restores it) - set SET_PASSWORD_ALLOW_CHANGE=true to run');

    async function changeAndRestore(p, page, next) {
      await p.submitPassword(env.userPassword, next);
      let changed = false;
      try {
        await expect(p.successMessage.first()).toContainText(TEXT.SUCCESS);
        changed = true;
      } finally {
        // the form may have been reset or re-rendered: reopen and restore if the change went through
        if (changed || !(await p.errors.first().isVisible().catch(() => false))) {
          await p.openPasswordPage();
          await p.submitPassword(next, env.userPassword);
          await expect(p.successMessage.first()).toContainText(TEXT.SUCCESS);
        }
      }
    }

    test(tcTitle(c.success), tcDetails(c.success, MODULE), async ({ setPasswordPage: p, page }, testInfo) => {
      await applyAllureLabels(c.success, MODULE);
      const next = passwords.strong();
      await recordTestValues(testInfo, { 'New password length': String(next.length) });
      await changeAndRestore(p, page, next);
    });

    test(tcTitle(c.maxLengthAccepted), tcDetails(c.maxLengthAccepted, MODULE), async ({ setPasswordPage: p, page }, testInfo) => {
      await applyAllureLabels(c.maxLengthAccepted, MODULE);
      await recordTestValues(testInfo, { 'New password length': String(passwords.atMaxLength.length) });
      await changeAndRestore(p, page, passwords.atMaxLength);
    });
  });
});
