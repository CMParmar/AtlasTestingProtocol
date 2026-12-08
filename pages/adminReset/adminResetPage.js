const { expect } = require('@playwright/test');
const { BasePage } = require('../basePage');
const { TEXT } = require('../../testData/adminResetData');
const { totp } = require('../../utils/totp');

/**
 * Admin Resets a User Account (use case 62294), started from the target Person's Manage Access page
 * (/Person/ManageAccess/{id}: "Manage Access: <name>" with Update Email & Roles / Reset Access / Revoke Access),
 * reached directly, via Person Actions -> "Manage Access", or via a quick search by email.
 * The screens after "Reset Access" have not been captured from the app yet, so they are located by the texts the
 * use case defines (prompts, checkbox labels, button names). Adjust here if the app's wording differs.
 */
class AdminResetPage extends BasePage {
  constructor(page) {
    super(page);
    this.actionsButton = page.locator('#actionsDropdown');
    // the Person Actions menu entry is labelled "Access & Roles" (links to /Person/ManageAccess/{id})
    this.manageAccessAction = page.locator('.dropdown-menu.show a[href*="/Person/ManageAccess/"]');
    this.searchScopeButton = page.getByRole('button', { name: 'Scope' });
    this.manageAccessHeading = page.locator('main').getByText(/^Manage Access:/).first();
    // popups after Reset Access: Bootstrap modal, SweetAlert / bootbox, ARIA dialog; main = a full-page step
    this.popups = page.locator('main, .modal.show, .swal2-popup, .bootbox, [role="dialog"], [role="alertdialog"]').filter({ visible: true });
    // the use case calls it "Reset Account"; the app labels it "Reset Access"
    this.resetAccountAction = page.locator('main').getByRole('button', { name: /^Reset (Access|Account|User Account)$/i })
      .filter({ visible: true }).first();
    const visibleButton = name => page.getByRole('button', { name }).filter({ visible: true }).first();
    // The reset is a Bootstrap modal wizard (Step n/5) opened from Manage Access -> Reset Access; ids captured from the live app.
    this.modal = page.locator('.modal.show');
    this.stepPill = this.modal.locator('.step-pill');
    // MF-1 email confirmation: read-only email + Confirm / Cancel / Change Email
    this.confirmPrompt = page.getByText(TEXT.confirmPrompt).first();
    this.emailInput = page.locator('#txtEmail');
    this.confirmButton = page.locator('#confirmResetAccessBtn');
    this.cancelEmailButton = page.locator('#cancelResetAccessBtn');
    this.changeEmailButton = page.locator('#changeEmailLink');
    // MF-1.5 re-authentication (62302): the use case requires it; the app currently shows none (see reauthChallenge)
    this.reauthPassword = page.locator('.modal.show input[type="password"]').first();
    this.reauthCode = page.locator('.modal.show input[autocomplete="one-time-code"], .modal.show input[inputmode="numeric"]').first();
    // MF-2 Step 1/5: "How did you receive this reset request?"
    this.channelQuestion = page.getByText(TEXT.channelQuestion).first();
    this.channelOptions = page.locator('input[name="resetMethod"]');
    this.channelConfirm = page.locator('#confirmIdentityCheckBtn');
    // MF-3 A (Email / Text / Other): warning + gate
    this.warningText = page.getByText(TEXT.socialEngineeringWarning).first();
    this.warningContinue = page.locator('#confirmMF3ABtn');
    // MF-3 B (Phone / Zoom): guidance + gate
    this.liveGuidance = page.getByText(TEXT.liveGuidance).first();
    this.liveContinue = page.locator('#confirmMF3BBtn');
    // MF-3 C (Face-to-face): confirmation + gate
    this.faceToFacePrompt = page.getByText(TEXT.faceToFacePrompt).first();
    this.faceToFaceContinue = page.locator('#confirmMF3CBtn');
    // MF-4 Step 3/5 (non-live channels): pick the live method + gate
    this.liveVerificationPrompt = page.getByText(TEXT.liveVerificationPrompt).first();
    this.liveVerificationConfirm = page.locator('#confirmMF4Btn');
    // MF-5 Step 4/5: evidence entry
    this.evidenceDate = page.locator('#mf5Date');
    this.evidenceTime = page.locator('#mf5Time');
    this.evidenceChannel = page.locator('#mf5Channel');
    this.evidenceChannelId = page.locator('#mf5ChannelId');
    this.evidenceQuestion = page.locator('#mf5VerificationQuestion');
    this.evidenceConfirm = page.locator('#confirmMF5Btn');
    this.evidenceError = page.locator('#mf5GeneralError .evidence-entry-validation-text');
    // MF-6 Step 5/5: attestation + execution
    this.attestation = page.locator('#mf6AcknowledgeCheckbox');
    this.resetButton = page.locator('#confirmMF6Btn');
    // completion / cancellation results
    this.completedMessage = page.getByText(TEXT.completed).first();
    this.canceledTitle = this.modal.locator('.cancel-modal-title');
    this.canceledMessage = this.modal.locator('.cancel-modal-message');
    this.canceledOk = this.modal.getByRole('button', { name: 'Ok', exact: true });
  }

  /** Footer Cancel of the current wizard step (every step has its own id: cancel*Btn). */
  get cancelButton() {
    return this.modal.locator('button[id^="cancel"]').first();
  }

  /** Ticks a custom checkbox / radio through its label (the native input is visually hidden). */
  async tick(inputId) {
    await this.page.locator(`label[for="${inputId}"]`).click();
    await expect(this.page.locator(`#${inputId}`)).toBeChecked();
  }

  /** Radio of a request channel (value attribute of resetMethod*). */
  channelRadio(name) {
    return this.page.locator(`input[name="resetMethod"][value="${name}"]`);
  }

  /** Primary email on the target's Person page (/Person/Edit/{id}). */
  async personEmail(personId) {
    await this.openRecord(`/Person/Edit/${personId}`);
    await expect(this.page).toHaveURL(new RegExp(`/Person/Edit/${personId}(?:[/?#]|$)`));
    return (await this.page.locator('#PrimaryEmail').inputValue().catch(() => '')).trim();
  }

  /**
   * Clicks `trigger`, then answers the popups that follow, in order - an in-page modal / alert, or a native browser
   * dialog (accepted or dismissed per answer). Returns the text each popup showed.
   * @param {{ label: string, name: RegExp, accept: boolean }[]} answers
   */
  async clickThroughPopups(trigger, answers, timeout = 15_000) {
    const shown = [];
    let native = null;
    let current = 0;   // which answer a native dialog arriving now belongs to
    const onDialog = async d => {
      native = d.message() || `(${d.type()} dialog)`;
      await (answers[Math.min(current, answers.length - 1)].accept ? d.accept() : d.dismiss());
    };
    this.page.on('dialog', onDialog);
    try {
      await trigger.click();
      for (let step = 0; step < answers.length; step++) {
        const { label, name } = answers[step];
        // the popup offering this button (main is the fallback when the step is a page, not a popup)
        const popup = this.popups.filter({ has: this.page.getByRole('button', { name }).filter({ visible: true }) }).last();
        const button = popup.getByRole('button', { name }).filter({ visible: true }).first();
        await expect.poll(async () => native !== null || await button.isVisible().catch(() => false),
          { message: `Popup with "${label}"`, timeout }).toBe(true);
        current = step + 1;
        if (native !== null) {
          shown.push(native);
          native = null;
          continue;
        }
        shown.push((await popup.innerText()).replace(/\s+/g, ' ').trim().slice(0, 300));
        await button.click();
      }
    } finally {
      this.page.off('dialog', onDialog);
    }
    return shown;
  }

  /** Quick search (scope Person) by name or email; opens the matching Person (personId when known) and returns its id. */
  async searchPerson(text, personId = '') {
    // the header search exists on every app page, but not on a blank tab
    if (!(await this.quickSearchInput.isVisible())) await this.openRecord('/RecentlyViewed');
    await expect(this.quickSearchInput, 'Header quick search').toBeVisible();
    // scope = Person (custom dropdown over a hidden <select>)
    if (!/Person/.test(await this.searchScopeButton.innerText())) {
      await this.searchScopeButton.click();
      await this.page.getByRole('option', { name: 'Person', exact: true }).filter({ visible: true }).first().click();
    }
    await this.quickSearchInput.fill(text);
    await this.quickSearchButton.click();
    const onPerson = () => /\/Person\/Edit\/\d+/.test(this.page.url());
    // result: the known person's link, else a person link in an entry showing the text (or the only person link)
    const results = this.page.locator('main a[href*="/Person/Edit/"]').filter({ visible: true });
    const hit = (personId
      ? this.page.locator(`main a[href$="/Person/Edit/${personId}"], main a[href*="/Person/Edit/${personId}?"]`)
      : this.page.locator('main').locator('tr, .card, .list-group-item, li, [class*="result"]')
        .filter({ hasText: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).locator('a[href*="/Person/Edit/"]'))
      .filter({ visible: true }).first();
    await expect.poll(async () => onPerson() || await hit.isVisible() || (await results.count()) === 1,
      { message: `Search result for "${text}"`, timeout: 30_000 }).toBe(true);
    if (!onPerson()) await ((await hit.isVisible()) ? hit : results.first()).click();
    await expect(this.page).toHaveURL(/\/Person\/Edit\/\d+/);
    return this.recordIdFromUrl();
  }

  /** Person page -> Actions -> Manage Access. */
  async manageAccessFromActions(personId) {
    if (!new RegExp(`/Person/Edit/${personId}(?:[/?#]|$)`).test(this.page.url())) await this.openRecord(`/Person/Edit/${personId}`);
    await this.actionsButton.click();
    await this.manageAccessAction.click();
    await expect(this.page).toHaveURL(new RegExp(`/Person/ManageAccess/${personId}(?:[/?#]|$)`), { timeout: 30_000 });
    await expect(this.manageAccessHeading, 'Manage Access page').toBeVisible();
  }

  /** Manage Access page opened by its URL. */
  async openManageAccess(personId) {
    await this.openRecord(`/Person/ManageAccess/${personId}`);
    await expect(this.page).toHaveURL(new RegExp(`/Person/ManageAccess/${personId}(?:[/?#]|$)`));
    await expect(this.manageAccessHeading, 'Manage Access page').toBeVisible();
  }

  /**
   * Opens the target's Manage Access page the chosen way and returns the target's email.
   * @param {'url'|'actions'|'search'} entry
   */
  async openTarget({ personId, email, searchText, entry = 'url' }) {
    let id = personId;
    if (entry === 'search') {
      const text = searchText || email;
      id = await this.searchPerson(text, personId);
      if (personId) expect(id, `Search for "${text}" opened person ${personId}`).toBe(String(personId));
    }
    const shown = await this.personEmail(id);
    if (entry === 'url') await this.openManageAccess(id);
    else await this.manageAccessFromActions(id);
    return { id, email: shown || email };
  }

  /** MF-1: Manage Access -> Reset Access -> email confirmation screen. */
  async startReset() {
    await this.resetAccountAction.click();
    await expect(this.confirmPrompt, 'MF-1 confirmation prompt').toBeVisible({ timeout: 30_000 });
  }

  /** Manage Access offers Reset Access (next to Update Email & Roles and Revoke Access); nothing is clicked. */
  async expectResetOffered() {
    await expect(this.resetAccountAction, 'Reset Access offered on Manage Access').toBeVisible();
    await expect(this.resetAccountAction).toBeEnabled();
  }

  /** True when a re-authentication challenge (password / TOTP code) is shown within `timeout` ms. */
  async reauthChallenge(timeout = 4_000) {
    return this.reauthPassword.or(this.reauthCode).first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  }

  /** MF-1 Confirm -> Step 1/5 (channel question). The app shows no re-authentication in between. */
  async confirmEmail() {
    await this.confirmButton.click();
    await expect(this.channelQuestion, 'MF-2 channel question').toBeVisible({ timeout: 30_000 });
  }

  /** MF-2: picks a channel on Step 1/5 and confirms -> Step 2/5. */
  async chooseChannel(name) {
    await this.tick(await this.channelRadio(name).getAttribute('id'));
    await this.channelConfirm.click();
    await expect(this.stepPill).toHaveText('Step 2/5');
  }

  /** Ticks a gate checkbox, asserting the gate button is disabled before and enabled after, then continues. */
  async passGate(checkboxId, button) {
    await expect(button, 'Continue disabled until the box is ticked').toBeDisabled();
    await this.tick(checkboxId);
    await expect(button).toBeEnabled();
    await button.click();
  }

  /** MF-3 + MF-4 for a channel; ends on the evidence form (phone / zoom / non-live) or the attestation (face-to-face). */
  async verifyChannel(channel, liveMethod = 'Phone Call') {
    await this.chooseChannel(channel);
    if (['Email', 'Text / SMS', 'Other'].includes(channel)) {
      await expect(this.warningText, 'MF-3 A warning').toBeVisible();
      await this.passGate('mf3aAcknowledgeCheckbox', this.warningContinue);
      await expect(this.liveVerificationPrompt, 'MF-4 prompt').toBeVisible();
      await this.page.locator(`label:has(input[name="mf4VerificationMethod"][value="${liveMethod}"])`).click();
      await this.passGate('mf4AcknowledgeCheckbox', this.liveVerificationConfirm);
    } else if (channel === 'Face-to-Face') {
      await expect(this.faceToFacePrompt, 'MF-3 C prompt').toBeVisible();
      await this.passGate('mf3cAcknowledgeCheckbox', this.faceToFaceContinue);
    } else {
      await expect(this.liveGuidance, 'MF-3 B guidance').toBeVisible();
      await this.passGate('mf3bAcknowledgeCheckbox', this.liveContinue);
    }
  }

  /** MF-5: fills the evidence template ('' leaves a field empty) and clicks Confirm. */
  async fillEvidence({ channelId, question }) {
    await expect(this.evidenceQuestion, 'MF-5 evidence template').toBeVisible();
    await this.evidenceChannelId.fill(channelId);
    await this.evidenceQuestion.fill(question);
    await this.evidenceConfirm.click();
  }

  /** AF-1: Cancel on the current step, then "Account Reset Cancelled ..." and Ok. */
  async cancel() {
    await this.cancelButton.click();
    await expect(this.canceledTitle, 'AF-1 cancel title').toBeVisible();
    await expect(this.canceledMessage, 'AF-1 cancel message').toContainText('No verification or system changes were performed.');
    await this.canceledOk.click();
    await expect(this.modal).toHaveCount(0);
  }
}

module.exports = { AdminResetPage };
