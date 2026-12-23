// Publish Report Version (use case 62909, module CORE - Reporting): publish / unpublish on the report page /Report/Edit/{id}[?versionId=].
// Builds on ReportEditPage (create / open / versions / query builder helpers) and adds what is specific to publishing.
// Rules from BasePage apply: locators in the constructor, no assertions here (waits for the application's answer are fine).
//
// Sandbox (observed with the Super Admin sandbox user):
//   Publish     header .btn-publish-version ("Publish Report", draft or Unpublished version shown) or the "Publish" button of a
//               version card (All Versions tab, .report-version-card .btn-publish-version[data-version-id])
//               pop-ups: #modal-publish-draft "Publish version?" | #modal-publish-superseded "Publish previous version?"
//               (form posts /Report/Publish/{id} with reportVersionId; the answer is a redirect + alert "Report version published.")
//   Unpublish   header .btn-unpublish-report (published version shown) or the "Unpublish" button of the published version card
//               pop-up: #modal-unpublish-report "Unpublish report?" (form posts /Report/Unpublish/{id}; alert "Report unpublished.")
//   Parameters  tab #pane-parameters: .report-param-row[data-parameter-id] (name "ScopeProjectID" + "@ScopeProjectID", Required check box);
//               a click on a row opens the drawer #slideOutPanel.is-open: #paramIsRequired + #reportParameterSaveBtn (-> /Report/SaveParameter)
//   Scope       header [data-containerkey="Page.EditReport.ReportBasicInfo"] "Scope: Global, Account, Project"

const { expect } = require('@playwright/test');
const { ReportEditPage } = require('./reportEditPage');

const clean = s => (s || '').replace(/\s+/g, ' ').trim();

class ReportPublishPage extends ReportEditPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Pop-ups ---------------------------------------------------------------------
    this.publishSupersededModal = page.locator('#modal-publish-superseded');
    this.unpublishModal = page.locator('#modal-unpublish-report');
    this.shownPublishModal = page.locator('#modal-publish-draft.show, #modal-publish-superseded.show').first();

    // ---- Parameters tab --------------------------------------------------------------
    this.parametersPane = page.locator('#pane-parameters');
    this.paramRows = page.locator('#pane-parameters .report-param-row');
    this.noParameters = page.locator('#pane-parameters').getByText('No parameters to display.');
    this.paramDrawer = page.locator('#slideOutPanel.is-open');
    this.paramRequired = page.locator('#paramIsRequired');
    this.paramSave = page.locator('#reportParameterSaveBtn');
  }

  // ------------------------------------------------------------------ publish
  /**
   * Press Publish: the header command when `number` is omitted, otherwise the Publish button of that version card.
   * Returns { title, body } of the pop-up that opens (draft or superseded version).
   */
  async openPublish(number) {
    if (number === undefined) {
      await this.pressPublishDisplayed();   // header button, or the "Viewing now" card when the header has none
    } else {
      await this.openTab('All Versions');
      await this.card(number).locator('.btn-publish-version').click();
    }
    await expect(this.shownPublishModal, 'a publish pop-up opens').toBeVisible({ timeout: 15_000 });
    return this.modalInfo(this.shownPublishModal);
  }

  /** Publish in the open pop-up: posts /Report/Publish and waits for the reloaded page. Returns { status, message }. */
  async confirmPublish() {
    const modal = this.shownPublishModal;
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Report\/Publish\/\d+/i.test(r.url()), { timeout: 60_000 }),
      modal.locator('button[type="submit"]').click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await this.page.waitForLoadState('domcontentloaded');
    await expect(this.flash, 'publish answers with an alert').toBeVisible({ timeout: 60_000 });
    return { status: response.status(), message: clean(await this.flash.innerText()) };
  }

  /** openPublish + confirmPublish. */
  async publish(number) {
    await this.openPublish(number);
    return this.confirmPublish();
  }

  // ------------------------------------------------------------------ unpublish
  /** Press Unpublish: the header command when `number` is omitted, otherwise the Unpublish button of that version card. */
  async openUnpublish(number) {
    if (number === undefined && await this.headerUnpublish.isVisible()) {
      await this.headerUnpublish.click();
    } else if (number === undefined) {
      await this.openTab('All Versions');
      await this.versionCards.filter({ hasText: /Viewing now/i }).locator('.btn-unpublish-report').click();
    } else {
      await this.openTab('All Versions');
      await this.card(number).locator('.btn-unpublish-report').click();
    }
    return this.modalInfo(this.unpublishModal);
  }

  /** Unpublish in its pop-up: posts /Report/Unpublish and waits for the reloaded page. Returns the alert. */
  async confirmUnpublish() {
    await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Report\/Unpublish\/\d+/i.test(r.url()), { timeout: 60_000 }),
      this.unpublishModal.locator('button[type="submit"]').click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await this.page.waitForLoadState('domcontentloaded');
    await expect(this.flash, 'unpublish answers with an alert').toBeVisible({ timeout: 60_000 });
    return clean(await this.flash.innerText());
  }

  /** openUnpublish + confirmUnpublish. */
  async unpublish(number) {
    await this.openUnpublish(number);
    return this.confirmUnpublish();
  }

  /** Commands of the header and of every version card: { header: [...], cards: { <number>: [...] } }. */
  async commands() {
    const header = (await this.header()).commands;
    const cards = {};
    for (const c of await this.cards()) cards[c.number] = c.commands;
    return { header, cards };
  }

  // ------------------------------------------------------------------ scope parameters
  /** Parameters tab (the grid is loaded after the tab opens): [{ name, required }] in the order shown. */
  async parameters() {
    await this.openTab('Parameters');
    await expect(this.paramRows.first().or(this.noParameters), 'parameter grid loaded').toBeVisible({ timeout: 60_000 });
    return this.paramRows.evaluateAll(rows => rows.map(r => ({
      name: ((r.querySelector('.fw-bold') || {}).textContent || '').trim(),
      required: !!(r.querySelector('input[type="checkbox"]') || {}).checked,
    })));
  }

  paramRow(name) {
    return this.paramRows.filter({ has: this.page.locator('.fw-bold', { hasText: new RegExp(`^\\s*${name}\\s*$`) }) });
  }

  /**
   * Opens the drawer of one parameter, sets Required and saves. Returns the application's alert
   * ("Your changes have been saved." or the reason it was refused).
   */
  async setRequired(name, required) {
    await this.parameters();
    await this.paramRow(name).click();
    await expect(this.paramDrawer, `drawer of ${name}`).toBeVisible({ timeout: 15_000 });
    await this.paramRequired.setChecked(required);
    await this.clearMessages();
    await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Report\/SaveParameter/i.test(r.url()), { timeout: 60_000 }),
      this.paramSave.click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await expect(this.flash, 'parameter save answers with an alert').toBeVisible({ timeout: 60_000 });
    return clean(await this.flash.innerText());
  }

  // ------------------------------------------------------------------ query builder: save that the application may refuse
  /**
   * Save in the Query Builder when the application is expected to refuse it: stays on the builder and shows the alert.
   * Returns the alert text.
   */
  async saveQueryExpectingRefusal() {
    await this.builderReportTab.click();
    await this.clearMessages();
    await this.builderSave.click({ noWaitAfter: true, timeout: 60_000 });
    await expect(this.flash, 'the Query Builder shows why the query was not saved').toBeVisible({ timeout: 60_000 });
    return clean(await this.flash.innerText());
  }

  /** Types T-SQL in the Query Builder of a draft and saves it expecting a refusal. Returns the alert text. */
  async defineQueryExpectingRefusal(id, versionId, sql) {
    await this.openBuilder(id, versionId);
    await this.setSql(sql);
    return this.saveQueryExpectingRefusal();
  }

  /** Header "Scope" value, e.g. "Global, Account, Project". */
  async scope() {
    return (await this.header()).scope;
  }
}

module.exports = { ReportPublishPage };
