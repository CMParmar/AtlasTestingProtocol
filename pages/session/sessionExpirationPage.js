// Page object for Session Expiration (use case 62360): the idle warning (MF-1), the max-lifetime warning (MF-7)
// and the Sign In page the user lands on after termination (MF-8).
// Locators were taken from the live sandbox (session-timeout.js + _Layout modals). No assertions here -- methods act or
// return values; the spec asserts.
//
// The sandbox limits are 1440 min, so the timers are simulated (see testData/sessionExpirationData.js): simulate()
// overrides window.sessionConfig before the page scripts run (idle limits become seconds) and mocks the session
// start time returned by GET /api/session/settings (the lifetime clock). The idle clock cannot be back-dated: the app
// takes max(now, stored last activity), so idle cases wait for the real (short) idle time.

const { BasePage } = require('../basePage');
const { ROUTE, STORAGE, API } = require('../../testData/sessionExpirationData');

class SessionExpirationPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Idle warning (MF-1) ----------------------------------------
    this.idleWarning = page.locator('#sessionTimeoutWarningModal');
    this.idleWarningTitle = this.idleWarning.locator('.modal-title');
    this.idleCountdown = page.locator('#sessionTimeoutCountdown');
    this.idleMessage = this.idleWarning.locator('.modal-body p');
    this.extendSessionButton = page.locator('#sessionStaySignedIn');
    this.signOutNowButton = page.locator('#sessionSignOut');
    this.idleCloseButton = this.idleWarning.locator('.btn-close');

    // ---- Max-lifetime warning (MF-7) --------------------------------
    this.lifetimeWarning = page.locator('#sessionMaxLifetimeWarningModal');
    this.lifetimeWarningTitle = this.lifetimeWarning.locator('.modal-title');
    this.lifetimeCountdown = page.locator('#sessionMaxLifetimeCountdown');
    this.lifetimeMessage = this.lifetimeWarning.locator('.modal-body p');
    this.lifetimeCloseButton = this.lifetimeWarning.locator('.btn-close');
    this.lifetimeButtons = this.lifetimeWarning.locator('.modal-footer button, .modal-body button');

    // ---- Any modal / backdrop (MF-8: no re-auth challenge) ----------
    this.anyBackdrop = page.locator('.modal-backdrop');
    this.stillThereModal = page.getByText(/Still there\?/i);

    // ---- Sign In page (termination target) --------------------------
    this.welcomeHeading = page.getByRole('heading', { name: 'Welcome to Xeo' });
    this.emailTextBox = page.locator('#Input_Email');
    this.passwordTextBox = page.locator('#password');
    this.loginButton = page.locator('#login-submit');
    // userMenuIcon (#userMenu) is inherited from BasePage.
    // -----------------------------------------------------------------
  }

  // ---- Simulation -----------------------------------------------------

  /**
   * Shortens the session timers for this page. Must be called before open().
   * @param {{idleTimeoutMinutes?:number, idleWarningMinutes?:number, maxLifetimeMinutes?:number,
   *          maxLifetimeWarningMinutes?:number, sessionAgeMs?:number}} sim
   */
  async simulate(sim = {}) {
    const { sessionAgeMs = 0, ...config } = sim;
    const storage = STORAGE;
    await this.page.addInitScript(({ config, storage }) => {
      // the layout assigns window.sessionConfig inline: merge our overrides into it
      let value;
      Object.defineProperty(window, 'sessionConfig', {
        configurable: true,
        get: () => value,
        set: v => { value = { ...v, ...config }; },
      });
      try {
        localStorage.removeItem(storage.FORCE_LOGIN);
      } catch (e) { /* ignore */ }
    }, { config, storage });

    await this.page.route(API.SETTINGS, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sessionStartTimeUtc: new Date(Date.now() - sessionAgeMs).toISOString() }),
    }));
  }

  /** Makes POST /api/session/extend answer with the given status (e.g. 440 = Login Time-out). */
  async mockExtendStatus(status) {
    await this.page.route(API.EXTEND, route => route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify({ expired: status === 440 }),
    }));
  }

  /** Counts the calls to POST /api/session/extend. */
  trackExtendCalls() {
    const calls = [];
    this.page.on('response', r => { if (/\/api\/session\/extend/i.test(r.url())) calls.push(r.status()); });
    return calls;
  }

  // ---- Navigation -----------------------------------------------------

  async openProtected(path = ROUTE.PROTECTED) {
    await this.open(path);
    await this.userMenuIcon.or(this.emailTextBox).first().waitFor({ state: 'visible' });
  }

  // ---- Reading values -------------------------------------------------

  async idleCountdownSeconds() { return this.toSeconds(await this.idleCountdown.textContent()); }
  async lifetimeCountdownSeconds() { return this.toSeconds(await this.lifetimeCountdown.textContent()); }

  toSeconds(text) {
    const [m, s] = String(text).trim().split(':').map(Number);
    return m * 60 + s;
  }

  async lastActivityAt() {
    return Number(await this.page.evaluate(key => localStorage.getItem(key), STORAGE.LAST_ACTIVITY));
  }

  async sessionConfig() {
    return this.page.evaluate(() => window.sessionConfig || null);
  }

  async isSignedIn() { return this.userMenuIcon.isVisible(); }

  // ---- Actions --------------------------------------------------------

  async extendSession() { await this.extendSessionButton.click(); }
  async signOutNow() { await this.signOutNowButton.click(); }
  async dismissLifetimeWarning() { await this.lifetimeCloseButton.click(); }

  async wait(ms) { await this.page.waitForTimeout(ms); }

  /** Sign in through the standard Sign In page (own session, no simulation). */
  async signIn(email, password) {
    await this.emailTextBox.fill(email);
    await this.passwordTextBox.fill(password);
    await this.loginButton.click();
    await this.userMenuIcon.waitFor({ state: 'visible' });
  }
}

module.exports = { SessionExpirationPage };
