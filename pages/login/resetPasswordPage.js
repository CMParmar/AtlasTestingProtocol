// Page object for "Reset your password" (use case 62286, Reset Password via Email Token):
// Sign In -> "Need help Signing In?" -> /Identity/Account/ResetPassword (email -> "Send reset link").
// Locators were taken from the live sandbox page. No assertions here -- methods act or return values; the spec asserts.

const { BasePage } = require('../basePage');
const { ROUTE } = require('../../testData/resetPasswordData');

class ResetPasswordPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Sign In page (entry point of the flow) ----------------------
    this.signInEmail = page.locator('#Input_Email');
    this.needHelpLink = page.locator('#need-help-link'); // "Need help Signing In?"

    // ---- Reset password form (form#resetPasswordForm) ----------------
    this.heading = page.getByRole('heading', { name: 'Reset your password' });
    this.form = page.locator('#resetPasswordForm');
    this.emailTextBox = page.locator('#resetPasswordForm #Input_Email'); // name="Input.Email", placeholder name@example.com
    this.emailLabel = page.locator('label[for="Input_Email"]');
    this.sendResetLinkButton = page.locator('#sendResetLinkBtn');
    this.backToSignInLink = page.getByRole('link', { name: 'Back to Sign In' });
    this.logo = page.getByRole('img', { name: 'Xeo Logo' });

    // ---- Messages -----------------------------------------------------
    this.serverErrorAlert = page.locator('#serverValidationErrorAlert'); // server answer (AF-1, and what AF-3 currently shows)
    this.throttleMessage = page.locator('#throttleDelayMessage'); // AF-2 (d-none until shown)
    this.throttleMessageText = page.locator('#throttleDelayMessage .error-message');
    this.successAlert = page.locator('.alert-success, .alert-info').filter({ hasText: /\S/ });
    this.anyAlert = page.locator('[role="alert"]').filter({ hasText: /\S/ });
    // -----------------------------------------------------------------
  }

  // ---- Navigation ---------------------------------------------------

  async openResetPage() {
    await this.goto(ROUTE.RESET_PASSWORD);
    await this.emailTextBox.waitFor({ state: 'visible' });
  }

  async openSignInPage() {
    await this.goto(ROUTE.LOGIN);
    await this.signInEmail.waitFor({ state: 'visible' });
  }

  /** The way a user gets here: types an optional email on Sign In, then clicks "Need help Signing In?". */
  async openFromSignIn(typedEmail = '') {
    await this.openSignInPage();
    if (typedEmail) await this.fill(this.signInEmail, typedEmail);
    await this.click(this.needHelpLink);
    await this.emailTextBox.waitFor({ state: 'visible' });
  }

  // ---- Actions ------------------------------------------------------

  async enterEmail(email) {
    await this.fill(this.emailTextBox, email);
  }

  async clickSendResetLink() {
    await this.click(this.sendResetLinkButton);
  }

  /** Types the email and submits the form. */
  async requestReset(email) {
    await this.enterEmail(email);
    await this.clickSendResetLink();
  }

  async clickBackToSignIn() {
    await this.click(this.backToSignInLink);
  }

  // ---- Waits --------------------------------------------------------

  /** Waits for any answer of the server to the request: error alert, throttle message or a success notice. */
  async waitForAnswer() {
    await this.anyAlert.or(this.successAlert).or(this.throttleMessageText.filter({ hasText: /\S/ })).first().waitFor({ state: 'visible' });
  }

  // ---- Getters (specs assert on these) --------------------------------

  /** Text of every visible message of the page, joined (used in assertion messages and the "no leak" check). */
  async messageText() {
    const texts = await this.anyAlert.or(this.successAlert).allInnerTexts();
    return texts.map(t => t.trim()).filter(Boolean).join(' | ');
  }

  async emailValue() {
    return this.emailTextBox.inputValue();
  }
}

module.exports = { ResetPasswordPage };
