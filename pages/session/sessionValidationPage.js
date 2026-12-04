// Page object for Validate Session (use case 62319): what the user meets when a request is (in)valid --
// a protected page while the session is valid, the Sign In page after AF-1 / AF-2 / AF-3.
// Locators were taken from the live sandbox pages. No assertions here -- methods act or return values; the spec asserts.

const { BasePage } = require('../basePage');
const { ROUTE, COOKIE } = require('../../testData/validateSessionData');

class SessionValidationPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Sign In page (redirect target) ----------------------------
    this.welcomeHeading = page.getByRole('heading', { name: 'Welcome to Xeo' });
    this.emailTextBox = page.locator('#Input_Email');
    this.passwordTextBox = page.locator('#password');
    this.loginButton = page.locator('#login-submit');
    // ---- Signed-in marker: userMenuIcon (#userMenu) is inherited from BasePage ----
    // -----------------------------------------------------------------
  }

  /** Opens a protected page and waits until the app has decided: signed-in page or Sign In. */
  async openProtected(path = ROUTE.PROTECTED) {
    await this.open(path);
    await this.settleOutcome();
  }

  /** Waits for either the user menu (valid session) or the Sign In form (session refused). */
  async settleOutcome() {
    await this.userMenuIcon.or(this.emailTextBox).first().waitFor({ state: 'visible' });
  }

  async reload() {
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await this.settleOutcome();
  }

  async isSignedIn() {
    return this.userMenuIcon.isVisible();
  }

  async isOnSignIn() {
    return this.emailTextBox.isVisible();
  }

  // ---- Cookie manipulation (simulates a missing / invalid session) ----

  async clearAllCookies() {
    await this.page.context().clearCookies();
  }

  /** Removes one cookie by name, keeps the others. */
  async removeCookie(name) {
    const cookies = await this.page.context().cookies();
    await this.page.context().clearCookies();
    await this.page.context().addCookies(cookies.filter(c => c.name !== name));
  }

  /** Replaces the value of one cookie, keeps the others. */
  async setCookieValue(name, value) {
    const cookies = await this.page.context().cookies();
    await this.page.context().clearCookies();
    await this.page.context().addCookies(cookies.map(c => (c.name === name ? { ...c, value } : c)));
  }

  async dropSessionIdCookie() { await this.removeCookie(COOKIE.SESSION); }
  async corruptSessionIdCookie(value = 'invalid-session-id') { await this.setCookieValue(COOKIE.SESSION, value); }
  async corruptIdentityCookie(value = 'tampered-cookie-value') { await this.setCookieValue(COOKIE.IDENTITY, value); }

  // ---- Sign in (own session, for the timeout cases) ----

  async signIn(email, password) {
    await this.open(ROUTE.LOGIN);
    await this.emailTextBox.fill(email);
    await this.passwordTextBox.fill(password);
    await this.loginButton.click();
    await this.userMenuIcon.waitFor({ state: 'visible' });
  }

  async wait(ms) {
    await this.page.waitForTimeout(ms);
  }
}

module.exports = { SessionValidationPage };
