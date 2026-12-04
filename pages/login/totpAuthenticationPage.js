// Page object for TOTP Authentication (use case 62302) at Sign In: "Enter Verification Code" screen.
// Extends VerificationPage (code boxes, Verify button) with the inline AUTH-001 error and the sign-in / signed-in markers.
// Code boxes / Verify button locators come from VerificationPage; the AUTH-001 text comes from the use case.
// No assertions here -- methods act or return values; the spec asserts.

const { VerificationPage } = require('./verificationPage');
const { TEXT, ROUTE } = require('../../testData/totpAuthenticationData');

class TotpAuthenticationPage extends VerificationPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Locators -------------------------------------------------
    this.form = page.locator('#verifyForm');
    this.digitBoxes = page.locator('#verifyForm .verification-digit'); // 6 boxes, maxlength 1
    this.verifyBtn = page.locator('#verifyBtn');
    this.providerLogo = page.getByRole('img', { name: TEXT.PROVIDER_NAME });
    this.providerHint = page.getByText(TEXT.PROVIDER_HINT);
    this.backToSignInButton = page.getByRole('button', { name: 'Back to Sign In' }).or(page.getByRole('link', { name: 'Back to Sign In' }));
    this.invalidCodeMessage = page.getByText(TEXT.AUTH_005); // inline at the challenge (admin user: AUTH-005)
    this.signInEmail = page.locator('#Input_Email');          // Sign In page (shown again after a forced sign-out)
    this.signInPassword = page.locator('#password');
    this.signInButton = page.locator('#login-submit');
    // userMenuIcon (#userMenu) is inherited from BasePage: only present once signed in.
    // -----------------------------------------------------------------
  }

  /** Credentials step: opens Sign In, submits e-mail + password and waits for the verification prompt. */
  async reachPrompt({ email, password }) {
    await this.goto(ROUTE.LOGIN);
    await this.waitForPageLoad('networkidle');
    await this.fill(this.signInEmail, email);
    await this.fill(this.signInPassword, password);
    await this.click(this.signInButton);
    await this.title.waitFor({ state: 'visible' });
  }

  /** Waits for the outcome of a submitted code: the inline error, the signed-in app or the Sign In page. */
  async waitForOutcome() {
    await this.invalidCodeMessage.or(this.userMenuIcon).or(this.signInEmail).first().waitFor({ state: 'visible' });
  }

  /** Gives the page a moment to react to the last action. */
  async settle(ms = 1500) {
    await this.page.waitForTimeout(ms);
  }

  async isPromptOpen() {
    return this.title.isVisible();
  }
}

module.exports = { TotpAuthenticationPage };
