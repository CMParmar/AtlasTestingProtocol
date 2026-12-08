// Override Business Rule (use case 62529, module CORE): the interrupt an invoking use case raises when a user with the elevated
// permission bypasses a Business Rule (explanation + justification, then a CORE.BusinessRuleOverride record).
// Rules from BasePage apply: locators in the constructor, no assertions here.
//
// Sandbox (observed with the sandbox user, see docs/62529 Override Business Rule.md):
//   - this use case has NO page of its own: /BusinessRule, /BusinessRuleOverride and /Core/BusinessRule answer 404; the interrupt can only
//     be raised by an invoking use case (e.g. Reopen a terminal project, Assign a Service to a terminal project)
//   - a Completed / Canceled project is opened with Project Status read-only (#ProjectStatusIDF is not editable) and the page holds no
//     override markup at all: the override interface is NOT reachable in the sandbox yet (62529 is a future requirement of 61967)
//   - the override dialog locators below are therefore ASSUMPTIONS (a Bootstrap modal that mentions "override"): they are only used to
//     prove the dialog is absent today, and must be replaced with the real ids once the dialog ships.

const { BasePage } = require('../basePage');

class OverrideBusinessRulePage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Override interface (assumed, see the header) ------------------------------------
    this.dialog = page.locator('.modal.show, [role="dialog"]').filter({ hasText: /override/i }).filter({ visible: true });
    this.explanation = this.dialog.locator('.modal-body');
    this.justification = this.dialog.locator('textarea');
    this.confirmButton = this.dialog.getByRole('button', { name: /override|confirm|save|ok/i }).first();
    this.cancelButton = this.dialog.getByRole('button', { name: /cancel|close/i }).first();
    this.requiredMessage = this.dialog.locator('.field-validation-error, .text-error-500, .invalid-feedback').filter({ hasText: /\S/ });

    // ---- Entry point of an invoking use case (observed on /Project/Edit/{id}) ---------------
    this.projectStatus = page.locator('#ProjectStatusIDF');
  }

  /** True when an override dialog is on screen now. */
  async dialogShown() {
    return this.dialog.first().isVisible();
  }

  /** Waits briefly for the dialog; returns whether it appeared. */
  async dialogAppears(timeout = 3_000) {
    return this.dialog.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  }

  /** True when Project Status can be changed (the entry point of "Reopen a terminal project"). */
  async statusEditable() {
    return this.projectStatus.isEditable();
  }

  /** Number of "override" words in the page markup (0 = the page offers no override). */
  async overrideMarkupCount() {
    return this.page.evaluate(() => (document.documentElement.innerHTML.match(/override/gi) || []).length);
  }

  /** HTTP status of a path (used to prove the Business Rule screens do not exist). */
  async statusOf(path) {
    const response = await this.page.goto(path, { waitUntil: 'domcontentloaded' });
    return response ? response.status() : 0;
  }
}

module.exports = { OverrideBusinessRulePage };
