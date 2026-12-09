// Process Unhandled Exception (use case 62396, module CORE): an exception nobody caught stops the request, raises the Xselera trigger,
// ends the session and sends a UI caller to Sign In with reason=UnhandledException (an API caller gets HTTP 500).
// Rules from BasePage apply: locators in the constructor, no assertions here.
//
// Sandbox (observed with the sandbox user, see docs/62396 Process Unhandled Exception.md):
//   - this use case has NO screen and NO endpoint of its own: /Home/Error, /Identity/Account/Error, /Exception, /UnhandledException,
//     /Core/UnhandledException, /api/exception and /api/test/error all answer 404; there is no way to raise an unhandled exception on purpose
//   - the only visible result is the Sign In page opened with ?reason=UnhandledException (Sign In use case 62290):
//       "Something went wrong, and we signed you out. Please sign in again."
//       "Our tech team was alerted and will look into it."
//   - a HANDLED error (unknown record id) is NOT an unhandled exception: /Project/Edit/not-a-number lands on /Error/RecordNotFound
//     ("Record Not Found") and the session stays signed in

const { BasePage } = require('../basePage');
const { ROUTES, SIGN_IN } = require('../../utils/constants');

class ProcessUnhandledExceptionPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Sign In page opened after an unhandled exception ---------------------------------
    this.welcomeHeading = page.getByRole('heading', { name: 'Welcome to Xeo' });
    this.unhandledMessage = page.getByText(SIGN_IN.UNHANDLED_PATTERN);
    this.unhandledNote = page.getByText(SIGN_IN.UNHANDLED_NOTE_PATTERN);
    this.emailTextBox = page.locator('#Input_Email');
    this.passwordTextBox = page.locator('#password');
    this.loginButton = page.locator('#login-submit');

    // ---- Handled error page (record not found) --------------------------------------------
    this.recordNotFoundHeading = page.getByText('Record Not Found').first();

    // userMenu (signed-in indicator) is inherited from BasePage.
  }

  /** Opens Sign In the way the application does after an unhandled exception. */
  async openUnhandledSignIn() {
    await this.open(`${ROUTES.LOGIN}?reason=${SIGN_IN.UNHANDLED_EXCEPTION_REASON}`);
    await this.welcomeHeading.waitFor({ state: 'visible', timeout: 30_000 });
  }

  /** Opens a path and returns the resulting path + query once the page has loaded. */
  async openAndGetPath(path) {
    await this.open(path);
    const url = new URL(this.page.url());
    return url.pathname + url.search;
  }

  /** HTTP status of a GET to a path (used to prove the use case has no screen / endpoint). */
  async statusOf(path) {
    const response = await this.page.goto(path, { waitUntil: 'domcontentloaded' });
    return response ? response.status() : 0;
  }

  /** Fills the Sign In form and submits it (no assertions). */
  async signIn(email, password) {
    await this.emailTextBox.fill(email);
    await this.passwordTextBox.fill(password);
    await this.loginButton.click();
  }

  /** Visible text of the page body (used to check no technical detail is shown). */
  async bodyText() {
    return this.page.locator('body').innerText();
  }
}

module.exports = { ProcessUnhandledExceptionPage };
