// View & Edit Report (use case 62889, module CORE - Reporting): Create Report seed (/Report/Create), the report page
// /Report/Edit/{id}[?versionId=], the Query Builder /Report/CreateAQBQuery/{id}?reportVersionId= and the run page /Report/Run.
// Rules from BasePage apply: locators in the constructor, no assertions here (waits for the application's answer are fine).
//
// Sandbox (observed with the Super Admin sandbox user):
//   Create       #ReportName, #Description, #KeyWords, "Save & View" -> /Report/Edit/{id} ("Query report created.")
//   Header       .page-heading-sec: .badges (status badge + .report-version-card__badge "Version n"), .page-title, .actions-group
//                (Publish Report .btn-publish-version | Edit .btn-create-draft + Unpublish .btn-unpublish-report | Signals);
//                [data-containerkey="Page.EditReport.ReportBasicInfo"] = Created by / Created on / Scope
//   Tabs         #report-edit-tabs button[data-bs-target="#pane-details|sqlquery|versions|parameters|history|tasks|audit"]
//   Details      form #form-report: #ReportName, #KeyWords, #Description, #OwnerPersonIDF, #ReportKey, #ReportTypeIDF (disabled),
//                #ReportQuerySourceTypeIDF (disabled), #PublishedAtUtc / #SupersededAtUtc (read-only), .report-scope-flag (calculated);
//                Save posts /Report/Edit/{id} (a new Report Key first asks "Save Report Key?" #modal-save-report-key)
//   All Versions .report-version-card[--draft|--published]: .report-version-card__title "Version n", __badge, __meta, buttons
//                View (link) / Edit .btn-create-draft / Run Report .btn-run-report[data-version-id] / Publish .btn-publish-version /
//                Unpublish .btn-unpublish-report
//   Pop-ups      #modal-create-draft "Edit version n?" (form #form-create-draft -> /Report/CreateDraft/{id}, Continue / Go Back),
//                #modal-publish-draft "Publish version?" (form #form-publish-draft -> /Report/Publish/{id}),
//                #modal-abandon-draft "Abandon Draft version?" (-> /Report/AbandonDraft/{id}), #modal-delete-report (-> /Report/SoftDelete/{id})
//   Actions      #reportActionsDropdown: Abandon Draft (draft + published exist) and Delete report
//   Query Builder  textarea[name="sql-code"] (Full Report Text) + .qb-ui-editor-refresh-button, Save (-> /Report/SaveAQBQuery),
//                #tab-report-results = preview (#aqb-results-error / #aqb-results-meta / #aqb-results-tbody)
//   Run page     #report-run-preview-note ("5 rows"), #report-run-results-card, #report-run-error, Export CSV / Export Excel
//   History      .report-run-stat__value (Total Runs, Succeeded, Failed) + one row per run

const { expect } = require('@playwright/test');
const { BasePage } = require('../basePage');

const EDIT_PATH = /\/Report\/Edit\/(\d+)/i;
const clean = s => (s || '').replace(/\s+/g, ' ').trim();
const PANES = { 'Details': 'details', 'SQL Query': 'sqlquery', 'All Versions': 'versions', 'Parameters': 'parameters', 'History': 'history', 'Tasks': 'tasks', 'Audit': 'audit' };

class ReportEditPage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Create / Details form (the ids are shared by /Report/Create and /Report/Edit) -------------
    this.createButton = page.getByRole('button', { name: /Save & View/ });
    this.reportName = page.locator('#ReportName');
    this.keywords = page.locator('#KeyWords');
    this.description = page.locator('#Description');
    this.owner = page.locator('#OwnerPersonIDF');
    this.reportKey = page.locator('#ReportKey');
    this.reportType = page.locator('#ReportTypeIDF');
    this.querySource = page.locator('#ReportQuerySourceTypeIDF');
    this.publishedDate = page.locator('#PublishedAtUtc');
    this.supersededDate = page.locator('#SupersededAtUtc');
    this.saveButton = page.locator('#form-report button[type="submit"]');
    this.scopeFlags = page.locator('#pane-details .report-scope-flag');
    this.scopeControls = page.locator('#pane-details .report-scope-panel input:not([type="hidden"])');

    // ---- Messages ------------------------------------------------------------------
    this.flash = page.locator('.alert').filter({ visible: true }).filter({ hasText: /\S/ }).first();
    this.successFlash = page.locator('.alert-success').filter({ visible: true }).first();
    this.errorFlash = page.locator('.alert-danger').filter({ visible: true }).first();
    this.fieldErrors = page.locator('.field-validation-error').filter({ visible: true }).filter({ hasText: /\S/ });

    // ---- Header ----------------------------------------------------------------------
    this.heading = page.locator('main .page-heading-sec').first();
    this.title = this.heading.locator('.page-title .h4');
    this.statusBadge = this.heading.locator('.badges > .badge').first();
    this.versionBadge = this.heading.locator('.report-version-card__badge').first();
    this.headerPublish = this.heading.locator('.btn-publish-version');
    this.headerUnpublish = this.heading.locator('.btn-unpublish-report');
    this.headerEdit = this.heading.locator('.btn-create-draft');
    this.basicInfo = page.locator('[data-containerkey="Page.EditReport.ReportBasicInfo"]');

    // ---- Tabs / Actions menu ----------------------------------------------------------
    this.tabs = page.locator('#report-edit-tabs');
    this.actionsButton = page.locator('#reportActionsDropdown');
    this.actionsMenu = page.locator('#reportActionsDropdown + .dropdown-menu');
    this.abandonItem = this.actionsMenu.locator('.dropdown-item[data-bs-target="#modal-abandon-draft"]');
    this.deleteItem = this.actionsMenu.locator('.dropdown-item[data-bs-target="#modal-delete-report"]');

    // ---- Pop-ups ---------------------------------------------------------------------
    this.keyModal = page.locator('#modal-save-report-key');
    this.keyConfirm = page.locator('#modal-save-report-key-confirm');
    this.keyGoBack = page.locator('#modal-save-report-key-cancel');
    this.createDraftModal = page.locator('#modal-create-draft');
    this.publishDraftModal = page.locator('#modal-publish-draft');
    this.abandonModal = page.locator('#modal-abandon-draft');
    this.deleteModal = page.locator('#modal-delete-report');

    // ---- All Versions / History / Audit --------------------------------------------------
    this.versionCards = page.locator('#pane-versions .report-version-card');
    this.historyStats = page.locator('#pane-history .report-run-stat__value');
    this.historyRows = page.locator('#pane-history .report-run-history__table tbody tr').filter({ has: page.locator('.report-run-history__name') });
    this.auditPane = page.locator('#pane-audit');
    this.sqlQueryPane = page.locator('#pane-sqlquery');
    this.builderLink = page.locator('#btn-select-query-builder');
    this.aiButton = page.locator('#btn-generate-ai-query');

    // ---- Query Builder page ------------------------------------------------------------
    this.sqlText = page.locator('textarea[name="sql-code"]').first();
    this.sqlRefresh = page.locator('.qb-ui-editor-refresh-button').filter({ visible: true }).first();
    this.builderSave = page.getByRole('button', { name: 'Save', exact: true });
    this.builderReportTab = page.locator('#tab-report');
    this.builderResultsTab = page.locator('#tab-report-results');
    this.builderError = page.locator('#aqb-results-error');
    this.builderMeta = page.locator('#aqb-results-meta');
    this.builderResultRows = page.locator('#aqb-results-tbody tr');
    this.builderResultHead = page.locator('#aqb-results-thead th');

    // ---- Run page ----------------------------------------------------------------------
    this.runNote = page.locator('#report-run-preview-note');
    this.runRows = page.locator('#report-run-results-card tbody tr');
    this.runError = page.locator('#report-run-error');
    this.runBack = page.getByRole('link', { name: 'Back to Report' });
  }

  // ------------------------------------------------------------------ create (seed, use case 62557)
  async gotoCreate() {
    await this.openRecord('/Report/Create');
    await expect(this.reportName, 'Create Report form').toBeVisible({ timeout: 60_000 });
  }

  /** Creates a report with "Save & View" and returns { id, url, name }. */
  async createReport({ reportName, description, keywords }) {
    await this.gotoCreate();
    await this.reportName.fill(reportName);
    if (description) await this.description.fill(description);
    if (keywords) await this.keywords.fill(keywords);
    await this.createButton.click({ noWaitAfter: true, timeout: 60_000 });
    await this.page.waitForURL(EDIT_PATH, { timeout: 90_000 });
    await expect(this.tabs, 'Report page opens after Save & View').toBeVisible({ timeout: 60_000 });
    return this.record(reportName);
  }

  /** The report that is open: { id, url, name }. */
  record(name = '') {
    const m = EDIT_PATH.exec(this.page.url());
    return { id: m ? m[1] : '', url: this.page.url(), name };
  }

  // ------------------------------------------------------------------ open
  /** Opens a report (optionally one version of it) and waits for the tabs. */
  async openReport(id, versionId) {
    await this.openCreatedRecord(`/Report/Edit/${id}${versionId ? `?versionId=${versionId}` : ''}`);
    await expect(this.tabs, `Report ${id} page`).toBeVisible({ timeout: 60_000 });
  }

  tabButton(name) {
    return this.tabs.locator(`button[data-bs-target="#pane-${PANES[name]}"]`);
  }

  async openTab(name) {
    await this.tabButton(name).click();
    await expect(this.page.locator(`#pane-${PANES[name]}`)).toHaveClass(/\bshow\b/, { timeout: 10_000 });
  }

  // ------------------------------------------------------------------ read
  /** The Details tab values (what is displayed). */
  async details() {
    await this.openTab('Details');
    const selected = l => l.evaluate(e => (e.options[e.selectedIndex] ? e.options[e.selectedIndex].text.trim() : ''));
    return {
      reportName: await this.reportName.inputValue(),
      keywords: await this.keywords.inputValue(),
      description: await this.description.inputValue(),
      owner: await selected(this.owner),
      reportKey: await this.reportKey.inputValue(),
      reportType: await selected(this.reportType),
      querySource: await selected(this.querySource),
      publishedDate: await this.publishedDate.inputValue(),
      supersededDate: await this.supersededDate.inputValue(),
    };
  }

  /** Header: { title, status, version, createdBy, createdOn, scope, commands }. */
  async header() {
    const info = clean(await this.basicInfo.innerText());
    const pick = label => { const m = new RegExp(`${label}:\\s*(.*?)(?=\\s+(Created by|Created on|Scope):|$)`).exec(info); return m ? m[1].trim() : ''; };
    return {
      title: clean(await this.title.innerText()),
      status: clean(await this.statusBadge.innerText()),
      version: clean(await this.versionBadge.innerText()),
      createdBy: pick('Created by'), createdOn: pick('Created on'), scope: pick('Scope'),
      commands: (await this.heading.locator('.actions-group button, .actions-group a').allInnerTexts()).map(clean),
    };
  }

  /** True when the field cannot be changed (disabled or read-only). */
  async isLocked(locator) {
    return locator.evaluate(e => !!(e.disabled || e.readOnly));
  }

  /** Supported Scopes panel: [{ name, on }] plus the number of editable controls. */
  async scopes() {
    await this.openTab('Details');
    const flags = await this.scopeFlags.evaluateAll(list => list.map(f => ({
      name: (f.querySelector('.report-scope-flag__label') || {}).textContent.trim(),
      on: f.classList.contains('report-scope-flag--on'),
    })));
    return { flags, controls: await this.scopeControls.count() };
  }

  // ------------------------------------------------------------------ save
  async clearMessages() {
    await this.page.evaluate(() => document.querySelectorAll('.alert').forEach(a => a.remove()));
  }

  /** Fills the Details fields that are given. */
  async fill({ reportName, keywords, description, reportKey }) {
    await this.openTab('Details');
    if (reportName !== undefined) await this.reportName.fill(reportName);
    if (keywords !== undefined) await this.keywords.fill(keywords);
    if (description !== undefined) await this.description.fill(description);
    if (reportKey !== undefined) await this.reportKey.fill(reportKey);
  }

  async selectOwner(label) {
    await this.openTab('Details');
    await this.owner.selectOption({ label });
  }

  /** Presses Save only (a new Report Key then shows its confirmation). */
  async clickSave() {
    await this.clearMessages();
    await this.saveButton.click({ noWaitAfter: true, timeout: 60_000 });
  }

  /**
   * Saves and waits for the application's answer. A "Save Report Key?" confirmation is confirmed with Save.
   * Returns { success, message } - the page alert, or the first field validation message.
   */
  async submit() {
    await this.clickSave();
    const outcome = this.successFlash.or(this.errorFlash).or(this.fieldErrors.first()).or(this.keyModal.filter({ visible: true }));
    await expect(outcome.first(), 'Save answers with a message').toBeVisible({ timeout: 60_000 });
    if (await this.keyModal.isVisible()) {
      await expect(this.keyModal).toHaveClass(/\bshow\b/);
      await this.page.waitForTimeout(400);
      await this.keyConfirm.click({ noWaitAfter: true, timeout: 60_000 });
      await expect(this.successFlash.or(this.errorFlash).first(), 'Save answers after the key confirmation').toBeVisible({ timeout: 60_000 });
    }
    return this.outcome();
  }

  /** { success, message } of what the page shows now. */
  async outcome() {
    if (await this.successFlash.isVisible()) return { success: true, message: clean(await this.successFlash.innerText()) };
    if (await this.errorFlash.isVisible()) return { success: false, message: clean(await this.errorFlash.innerText()) };
    const field = await this.fieldErrors.allInnerTexts();
    return { success: false, message: clean(field.join(' ')) };
  }

  // ------------------------------------------------------------------ pop-ups
  /** Waits for a pop-up to be fully shown (clicks during the fade are lost) and returns { title, body }. */
  async modalInfo(modal) {
    await expect(modal, 'pop-up opens').toHaveClass(/\bshow\b/, { timeout: 15_000 });
    await this.page.waitForTimeout(400);
    return {
      modal,
      title: clean(await modal.locator('h5').first().innerText()),
      body: clean(await modal.locator('.modal-body').innerText()).replace(clean(await modal.locator('h5').first().innerText()), '').trim(),
    };
  }

  async goBack(modal) {
    await modal.getByRole('button', { name: 'Go Back' }).click();
    await expect(modal).toBeHidden({ timeout: 15_000 });
  }

  // ------------------------------------------------------------------ versions
  card(number) {
    return this.versionCards.filter({ has: this.page.locator('.report-version-card__title', { hasText: new RegExp(`^\\s*Version ${number}\\s*$`) }) });
  }

  /** All Versions tab: [{ number, versionId, status, isDraft, meta, viewing, commands }] sorted by number. */
  async cards() {
    await this.openTab('All Versions');
    await expect(this.versionCards.first(), 'version cards').toBeVisible({ timeout: 30_000 });
    const cards = await this.versionCards.evaluateAll(list => list.map(c => ({
      number: Number(((c.querySelector('.report-version-card__title') || {}).textContent.match(/\d+/) || [])[0]),
      versionId: (c.querySelector('[data-version-id]') || { getAttribute: () => null }).getAttribute('data-version-id'),
      status: ((c.querySelector('.report-version-card__badge') || {}).textContent || '').trim(),
      isDraft: c.classList.contains('report-version-card--draft'),
      meta: ((c.querySelector('.report-version-card__meta') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
      viewing: /Viewing now/i.test(c.textContent),
      commands: [...c.querySelectorAll('.report-version-card__actions button, .report-version-card__actions a')].map(b => b.textContent.replace(/\s+/g, ' ').trim()),
    })));
    return cards.sort((a, b) => a.number - b.number);
  }

  /** "v1 Published, v2 Draft" - the state of every version. */
  static summary(cards) {
    return cards.map(c => `v${c.number} ${c.status}`).join(', ');
  }

  /** Re-opens the report (fresh page, default version) and returns its version cards. */
  async reloadCards(id) {
    await this.openReport(id);
    return this.cards();
  }

  /**
   * Presses Publish for the version that is displayed: the header button when the page has one, otherwise the Publish
   * button of the "Viewing now" card (All Versions tab).
   */
  async pressPublishDisplayed() {
    if (await this.headerPublish.isVisible()) {
      await this.headerPublish.click();
      return;
    }
    await this.openTab('All Versions');
    await this.versionCards.filter({ hasText: /Viewing now/i }).locator('.btn-publish-version').click();
  }

  /** Publishes the version that is displayed (a draft or an Unpublished version). Returns the alert. */
  async publishDisplayed() {
    await this.pressPublishDisplayed();
    const info = await this.modalInfo(this.publishDraftModal);
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Report\/Publish\/\d+/i.test(r.url()), { timeout: 60_000 }),
      info.modal.locator('#form-publish-draft button[type="submit"]').click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await this.page.waitForLoadState('domcontentloaded');
    await expect(this.flash, 'publish answers with an alert').toBeVisible({ timeout: 60_000 });
    return { status: response.status(), message: clean(await this.flash.innerText()) };
  }

  /** Edit on a version (the header command when `number` is omitted). Returns the opened "Edit version n?" pop-up. */
  async openCreateDraft(number) {
    if (number === undefined && await this.headerEdit.isVisible()) {
      await this.headerEdit.click();
    } else if (number === undefined) {
      await this.openTab('All Versions');
      await this.versionCards.locator('.btn-create-draft').first().click();
    } else {
      await this.openTab('All Versions');
      await this.card(number).locator('.btn-create-draft').click();
    }
    return this.modalInfo(this.createDraftModal);
  }

  /** Continue in the "Edit version n?" pop-up: posts /Report/CreateDraft and waits for the reloaded page. Returns the alert. */
  async confirmCreateDraft() {
    await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Report\/CreateDraft\/\d+/i.test(r.url()), { timeout: 60_000 }),
      this.createDraftModal.locator('#form-create-draft button[type="submit"]').click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await this.page.waitForLoadState('domcontentloaded');
    await expect(this.flash, 'draft creation answers with an alert').toBeVisible({ timeout: 60_000 });
    return clean(await this.flash.innerText());
  }

  /** Actions menu items (the menu is opened and closed again). */
  async actionItems() {
    await this.actionsButton.click();
    await expect(this.actionsMenu).toBeVisible();
    const items = (await this.actionsMenu.locator('.dropdown-item').allInnerTexts()).map(clean);
    await this.actionsButton.click();
    await expect(this.actionsMenu).toBeHidden();
    return items;
  }

  async openAbandon() {
    await this.actionsButton.click();
    await this.abandonItem.click();
    return this.modalInfo(this.abandonModal);
  }

  /** Abandon Draft in its pop-up; waits for the reloaded page. Returns the alert. */
  async confirmAbandon() {
    await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Report\/AbandonDraft\/\d+/i.test(r.url()), { timeout: 60_000 }),
      this.abandonModal.locator('button[type="submit"]').click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await this.page.waitForLoadState('domcontentloaded');
    await expect(this.flash, 'abandon answers with an alert').toBeVisible({ timeout: 60_000 });
    return clean(await this.flash.innerText());
  }

  async openDelete() {
    await this.actionsButton.click();
    await this.deleteItem.click();
    return this.modalInfo(this.deleteModal);
  }

  /** Delete in its pop-up. The application answers with a redirect (the user is signed out afterwards). */
  async confirmDelete() {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /\/Report\/SoftDelete\/\d+/i.test(r.url()), { timeout: 60_000 }),
      this.deleteModal.locator('button[type="submit"]').click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await this.page.waitForLoadState('domcontentloaded');
    return { status: response.status(), url: this.page.url(), message: clean(await this.flash.innerText().catch(() => '')) };
  }

  // ------------------------------------------------------------------ Query Builder
  /** Opens the Query Builder of a version (a draft opens the builder; any other version is sent back to the report page). */
  async openBuilder(id, versionId) {
    await this.openCreatedRecord(`/Report/CreateAQBQuery/${id}?reportVersionId=${versionId}`);
  }

  async waitForBuilder() {
    await expect(this.sqlText, 'Query Builder').toBeVisible({ timeout: 90_000 });
    await expect(this.builderResultsTab).toBeVisible();
  }

  /** The T-SQL the builder currently shows (Full Report Text), one line. */
  async builderSql() {
    return clean(await this.sqlText.inputValue());
  }

  /** Types T-SQL into Full Report Text and applies it to the visual query. */
  async setSql(sql) {
    await this.waitForBuilder();
    await this.sqlText.click();
    await this.sqlText.fill(sql);
    await this.page.keyboard.press('Tab');
    await Promise.all([
      this.page.waitForResponse(r => r.request().method() === 'POST' && /ActiveQueryBuilder\/Handler\/actions\/setSql/i.test(r.url()), { timeout: 60_000 }),
      this.sqlRefresh.dispatchEvent('click'),
    ]);
    await this.page.waitForTimeout(500);
  }

  /** Report Results tab: runs the current builder state. Returns { error, meta, rows, columns }. */
  async preview() {
    await this.builderResultsTab.click();
    await expect(this.builderError.or(this.builderMeta.filter({ hasText: /\S/ })).first(), 'preview answers').toBeVisible({ timeout: 90_000 });
    return {
      error: (await this.builderError.isVisible()) ? clean(await this.builderError.innerText()) : '',
      meta: clean(await this.builderMeta.innerText().catch(() => '')),
      rows: await this.builderResultRows.count(),
      columns: (await this.builderResultHead.allInnerTexts()).map(clean),
    };
  }

  /** Save in the builder: stores the query and lands on the report page. Returns the alert. */
  async saveQuery() {
    await this.builderReportTab.click();
    await Promise.all([
      this.page.waitForURL(EDIT_PATH, { timeout: 90_000 }),
      this.builderSave.click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
    await expect(this.tabs).toBeVisible({ timeout: 60_000 });
    await expect(this.flash, 'Query saved alert').toBeVisible({ timeout: 30_000 });
    return clean(await this.flash.innerText());
  }

  /** Seeds the displayed draft with a query through the builder. */
  async defineQuery(id, versionId, sql) {
    await this.openBuilder(id, versionId);
    await this.setSql(sql);
    return this.saveQuery();
  }

  // ------------------------------------------------------------------ run / history / audit
  /** Run Report on version `number`: opens /Report/Run. */
  async runVersion(number) {
    await this.openTab('All Versions');
    await Promise.all([
      this.page.waitForURL(/\/Report\/Run\?/i, { timeout: 60_000 }),
      this.card(number).locator('.btn-run-report').click({ noWaitAfter: true, timeout: 60_000 }),
    ]);
  }

  /** The run page: { note, rows, error }. */
  async runResult() {
    await expect(this.runNote.or(this.runError).filter({ hasText: /\S/ }).first(), 'run page answers').toBeVisible({ timeout: 90_000 });
    return {
      note: clean(await this.runNote.innerText()),
      rows: await this.runRows.count(),
      error: (await this.runError.isVisible()) ? clean(await this.runError.innerText()) : '',
    };
  }

  /** History tab: { total, succeeded, failed, runs }. */
  async history() {
    await this.openTab('History');
    await expect(this.historyStats.first()).toBeVisible({ timeout: 30_000 });
    const [total, succeeded, failed] = (await this.historyStats.allInnerTexts()).map(t => Number(clean(t)));
    return { total, succeeded, failed, runs: await this.historyRows.count() };
  }

  /** Audit tab text as one line. */
  async auditText() {
    await this.openTab('Audit');
    await expect(this.auditPane).toContainText('changed by', { timeout: 30_000 });
    return clean(await this.auditPane.innerText());
  }
}

module.exports = { ReportEditPage };
