// Framework-level base class that every Page Object (pages/<feature>/*) and
// shared component (pages/components/*) extends. Navigation, generic element
// actions, value getters used for validation, and waits live here once.
//
// Rules (apply to every subclass too):
//   - Locators are declared at the top of the constructor; methods only use them.
//   - No expect()/assertions -- methods perform actions or return values that
//     specs assert on.

const { expect } = require('@playwright/test');
const { waitForVisible, waitForHidden, isVisibleWithin } = require('../utils/waitHelpers');
const { TIMEOUTS } = require('../utils/constants');
const { installSafeClick } = require('../utils/safeClick');

class BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    // also covers pages opened in beforeAll / seed helpers, which never pass through the page fixture
    installSafeClick(page);

    // ---- Common locators (shared across the whole app) ---------------
    // TODO: signed-in indicator, e.g. a user-menu icon.
    this.userMenuIcon = page.locator('#userMenu');

    // ---- Added for the Person / Company / Account / Project / Admin Reset pages ----
    this.userMenu = page.locator('#userMenu');
    this.quickSearchInput = page.locator('#quickSearchInput');
    this.quickSearchButton = page.locator('#quickSearchButton');
    this.sandboxBanner = page.getByText('This is the sandbox.');
    this.recordAddedMessage = page.getByText('Your new record has been added.').or(page.locator('.alert-success, .toast-success, .toast.show'));   // the text is localized per user
    // slide-out drawers (phone / address): the panel carries "is-open" while shown.
    // (a closed drawer only slides off-screen, so visibility alone can't be trusted)
    this.openDrawer = page.locator('.is-open').filter({ has: page.locator('.right-drawer__close') });
    // record (edit) pages: CORE-2 "Record saved successfully." - must not match the sandbox banner ("...will not be saved long-term")
    // the UI is localized per user (sandbox user may be on Gujarati), so the success alert (.alert-success) counts as well as the English text
    this.savedMessage = page.getByText(/record saved successfully|(has|have) been (saved|updated)|(saved|updated) successfully/i)
      .or(page.locator('.alert-success'))
      .filter({ visible: true }).first();
    this.dirtyModal = page.locator('#dirtyRecordWarningModal');
    // any sidebar link that is not marked jqBypassDirtyCheck triggers the dirty-record check
    this.leaveLink = page.locator('a.side-link[href="/RecentlyViewed"]');
    // -----------------------------------------------------------------
  }

  /**
   * Waits until the shared confirm dialog has finished fading in. The app closes it from the button's handler, and
   * Bootstrap ignores that while the fade is still running: an early click leaves the dialog stuck open for good.
   */
  async waitForModalShown() {
    await this.page.waitForFunction(() => {
      const el = document.getElementById('confirmModal');
      const modal = el && window.bootstrap?.Modal.getInstance(el);
      return !!modal && el.classList.contains('show') && !modal._isTransitioning;
    }, null, { timeout: 30_000 });
  }

  // ---- Added for the Person / Company / Account / Project / Admin Reset pages ----

  async open(path, options = {}) {
    await this.page.goto(path, { waitUntil: 'domcontentloaded', ...options });
  }

  /** Opens a record page. A leftover "leave page?" browser prompt from a dirty form is accepted. `options` go to page.goto (e.g. { timeout }). */
  async openRecord(path, options = {}) {
    const acceptLeave = d => (d.type() === 'beforeunload' ? d.accept() : d.dismiss());
    this.page.on('dialog', acceptLeave);
    try {
      await this.open(path, options);
    } finally {
      this.page.off('dialog', acceptLeave);
    }
  }

  /**
   * openRecord for a record that was just created: on the slow sandbox it can answer "RecordNotFound" for a moment, or
   * the navigation can be aborted, so retry a few times.
   */
  async openCreatedRecord(path) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await this.openRecord(path);
      } catch (e) {
        if (attempt === 3 || !/ERR_ABORTED|Timeout/i.test(e.message)) throw e;
      }
      if (!/RecordNotFound/i.test(this.page.url())) return;
      await this.page.waitForTimeout(3_000);
    }
  }

  /** Record tab (Details, People, Accounts, Documents, Tasks, Audit). */
  tab(name) {
    // Person / Company pages: #tab-<name>-btn (captions are localized per user); otherwise by caption
    const key = name.toLowerCase();
    const personPane = { accounts: 'newacct', documents: 'docs' }[key] || key;   // Person page: data-bs-target="#pane-..."
    return this.page.locator(`main #tab-${key}-btn, main button.nav-link[data-bs-target="#pane-${personPane}"]`)
      .or(this.page.locator('main').getByText(name, { exact: true }))
      .filter({ visible: true }).first();
  }

  async openTab(name) {
    await this.tab(name).click();
  }

  /** Clicks a record page's Save button and waits for the post-back and the confirmation message. */
  async saveRecord(button, entity) {
    await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && new RegExp(entity, 'i').test(r.url()), { timeout: 30_000 }),
      button.click(),
    ]);
    await this.page.waitForLoadState('domcontentloaded');
    await expect(this.savedMessage, 'Expected a "Record saved successfully." confirmation after Save').toBeVisible();
  }

  /**
   * Clicks a sidebar link while the form has unsaved changes and answers the warning.
   * Handles both the app's "Unsaved Changes" modal and a native browser prompt.
   * @param {'cancel'|'continue'} choice
   * @returns {Promise<string>} the warning text that was shown
   */
  async leaveWithUnsavedChanges(choice) {
    let dialogText = '';
    const onDialog = async d => {
      dialogText = d.message() || `(${d.type()} prompt)`;
      await (choice === 'continue' ? d.accept() : d.dismiss());
    };
    this.page.on('dialog', onDialog);
    try {
      await this.leaveLink.click();
      await expect.poll(async () => dialogText || ((await this.dirtyModal.isVisible()) ? 'modal' : ''),
        { message: 'DEFECT: no unsaved-changes warning was shown when leaving the page', timeout: 10_000 }).not.toBe('');
      if (dialogText) return dialogText;
      const text = (await this.dirtyModal.locator('.modal-body').innerText()).trim();
      const button = this.dirtyModal.locator(`.modal-footer [data-action="${choice}"]`);
      if (choice === 'cancel') {
        // the modal can still be fading in when the button is clicked: click again until it closes
        await expect(async () => {
          if (await this.dirtyModal.isVisible()) await button.click({ timeout: 3_000 });
          await expect(this.dirtyModal).toBeHidden({ timeout: 3_000 });
        }).toPass({ timeout: 20_000 });
      } else {
        await button.click();
      }
      return text;
    } finally {
      this.page.off('dialog', onDialog);
    }
  }

  async expectLoggedIn() {
    await expect(this.userMenu).toBeVisible();
    await expect(this.page).not.toHaveURL(/\/Identity\/Account\/Login/);
  }

  /** Drawers normally slide closed after "Continue"; close one manually only if it stays open. */
  async closeDrawerIfOpen() {
    try {
      await expect(this.openDrawer).toHaveCount(0, { timeout: 5_000 });
    } catch {
      await this.openDrawer.locator('.right-drawer__close').first().click();
      await expect(this.openDrawer).toHaveCount(0);
    }
  }

  /** A visible validation message with the given text (jQuery unobtrusive validation). */
  validationMessage(text) {
    return this.page.getByText(text).filter({ visible: true }).first();
  }

  /** Any visible validation message on the page (letters required, so "*" required-markers don't count). */
  anyValidationError() {
    return this.page.locator('.field-validation-error, .text-danger, .invalid-feedback')
      .filter({ visible: true, hasText: /[A-Za-z]{3}/ }).first();
  }

  /** Matches a phone number however the app formats it: "+1 2025550143", "(202) 555-0143", ... */
  phoneText(number) {
    return this.page.locator('main').getByText(new RegExp(number.replace(/\D/g, '').split('').join('\\D*'))).first();
  }

  /** Numeric record id at the end of the current URL, e.g. /Person/Edit/123 -> "123". */
  recordIdFromUrl() {
    const m = this.page.url().match(/\/(\d+)(?:[/?#].*)?$/);
    return m ? m[1] : '';
  }

  // ---- (end of added section) ----

  // ---- Navigation --------------------------------------------------

  async goto(path) {
    await this.page.goto(path);
  }

  async reload() {
    await this.page.reload();
  }

  async goBack() {
    await this.page.goBack();
  }

  async waitForUrl(urlOrPattern) {
    await this.page.waitForURL(urlOrPattern);
  }

  /** @param {'load'|'domcontentloaded'|'networkidle'} [state] */
  async waitForPageLoad(state = 'load') {
    await this.page.waitForLoadState(state);
  }

  getCurrentUrl() {
    return this.page.url();
  }

  async getTitle() {
    return this.page.title();
  }

  // ---- Generic element actions --------------------------------------

  /** @param {import('@playwright/test').Locator} locator */
  async click(locator) {
    try {
      await locator.click({ timeout: 8_000 });
    } catch (e) {
      // On CI the fixed sidebar can end up over the target (a horizontally scrolled container), so Playwright's
      // actionability check keeps reporting "<a class=side-link> intercepts pointer events". Fire the click natively.
      if (!/intercepts pointer events|outside of the viewport/.test(String(e && e.message))) throw e;
      await locator.dispatchEvent('click');
    }
  }

  /**
   * Clicks the sidebar link away from a form with unsaved changes. The app may or may not show its "Unsaved Changes"
   * modal (it differs between runs of the sandbox): when it does, Continue Without Saving is chosen.
   * @returns {Promise<string>} the modal text, or '' when the page was left without a warning
   */
  async leaveDiscardingChanges() {
    await this.leaveLink.click();
    const shown = await this.dirtyModal.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false);
    if (!shown) return '';
    const text = (await this.dirtyModal.locator('.modal-body').innerText()).trim();
    await this.dirtyModal.locator('.modal-footer [data-action="continue"]').click();
    return text;
  }

  async doubleClick(locator) {
    await locator.dblclick();
  }

  async fill(locator, value) {
    await locator.fill(value);
  }

  async clear(locator) {
    await locator.clear();
  }

  /** Types one keystroke at a time so native constraints such as maxlength apply. */
  async type(locator, value) {
    await locator.fill('');
    await locator.pressSequentially(value);
  }

  async pressKey(locator, key) {
    await locator.press(key);
  }

  async selectOption(locator, value) {
    await locator.selectOption(value);
  }

  async check(locator) {
    await locator.check();
  }

  async uncheck(locator) {
    await locator.uncheck();
  }

  async hover(locator) {
    await locator.hover();
  }

  async scrollIntoView(locator) {
    await locator.scrollIntoViewIfNeeded();
  }

  async uploadFile(locator, filePath) {
    await locator.setInputFiles(filePath);
  }

  // ---- Value getters / validation support (no assertions) -----------

  async getText(locator) {
    return locator.textContent();
  }

  async getInnerText(locator) {
    return locator.innerText();
  }

  async getAllTexts(locator) {
    return locator.allTextContents();
  }

  async getCount(locator) {
    return locator.count();
  }

  async isVisible(locator) {
    return locator.isVisible();
  }

  async isHidden(locator) {
    return locator.isHidden();
  }

  async isEnabled(locator) {
    return locator.isEnabled();
  }

  async isDisabled(locator) {
    return locator.isDisabled();
  }

  async isChecked(locator) {
    return locator.isChecked();
  }

  async getAttribute(locator, name) {
    return locator.getAttribute(name);
  }

  async hasClass(locator, className) {
    const classes = (await this.getAttribute(locator, 'class')) || '';
    return classes.split(/\s+/).includes(className);
  }

  async getValue(locator) {
    return locator.inputValue();
  }

  /** Native HTML5 constraint-validation message. */
  async getValidationMessage(locator) {
    return locator.evaluate((el) => el.validationMessage);
  }

  /** All <option> values under a <select> locator. */
  async getOptionValues(locator) {
    return locator.locator('option').evaluateAll((opts) => opts.map((o) => o.value));
  }

  // ---- Waits ---------------------------------------------------------

  async waitForVisible(locator, options = {}) {
    await waitForVisible(locator, options);
  }

  async waitForHidden(locator, options = {}) {
    await waitForHidden(locator, options);
  }

  /** Resolves true/false instead of throwing -- for optional UI. */
  async isVisibleWithin(locator, timeout = TIMEOUTS.SHORT) {
    return isVisibleWithin(locator, timeout);
  }

  // ---- Common app-level actions -------------------------------------

  async isUserMenuIconDisplayed() {
    return this.isVisible(this.userMenuIcon);
  }

  async waitUntilUserMenuIconDisplayed(timeout = TIMEOUTS.LOGIN) {
    await this.waitForVisible(this.userMenuIcon, { timeout });
  }
}

module.exports = { BasePage };
