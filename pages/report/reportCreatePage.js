// Create Query Report (use case 62557, module CORE - Reporting): the Create Report form /Report/Create and the report page it opens
// (/Report/Edit/{id}, View & Edit Query Report, 62889).
// Rules from BasePage apply: locators in the constructor, no assertions here (waits for the application's answer are fine).
//
// Sandbox (observed with the sandbox user, see docs/62557 Create Query Report Use Case.md):
//   Create form   form #form-report -> POST /Report/Create: #ReportName * (max 200), #Description, #KeyWords (max 1000),
//                 "Save & View" (the only button; the form has NO Supported Scopes control and no report type control)
//   Messages      blank name -> field message "Report name is required"; whitespace only -> "The Report Name field is required.";
//                 duplicate name of the same owner -> alert-danger "A report with this name already exists for this owner. ..."
//   After save    /Report/Edit/{id} + alert "Query report created."; header = Draft badge + "Version 1" + name + Created by / Created on / Scope;
//                 Details: #OwnerPersonIDF = creator, #ReportTypeIDF = "Data View" (the sandbox's name for a Query report), scope flags (Global on);
//                 All Versions: one Draft card; Parameters: "No parameters to display."; SQL Query: Query Builder / AI choice
//   Audit tab     table.audit-changes-table (Field / Old Value / New Value / Action, 10 per page, #dt-length-0 selects 100): the rows the
//                 creation wrote (ReportTypeIDF, VersionNumber, ReportVersionStatusIDF, OwnerPersonIDF, SettingScopeIDF, PermissionIDF, ...)

const { expect } = require('@playwright/test');
const { BasePage } = require('../basePage');

const EDIT_PATH = /\/Report\/Edit\/(\d+)/i;
const clean = s => (s || '').replace(/\s+/g, ' ').trim();

class ReportCreatePage extends BasePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Create Report form ---------------------------------------------------------
    this.form = page.locator('form#form-report');
    this.pageTitle = page.locator('[data-containerkey="Page.AddReport.PageTitle"] .page-title');
    this.reportName = page.locator('#ReportName');
    this.description = page.locator('#Description');
    this.keywords = page.locator('#KeyWords');
    this.saveButton = page.locator('#form-report button[type="submit"]');
    this.saveAndView = page.getByRole('button', { name: /Save & View/ });
    this.formButtons = this.form.locator('button, input[type="submit"]').filter({ visible: true });
    this.formFields = this.form.locator('input:not([type="hidden"]), textarea, select');
    this.scopeControls = this.form.locator('[name*="Scope" i]:not([type="hidden"]), [id*="Scope" i]:not([type="hidden"])');
    this.typeControls = this.form.locator('[name*="ReportType" i]:not([type="hidden"]), [id*="ReportType" i]:not([type="hidden"])');

    // ---- Messages ------------------------------------------------------------------
    this.flash = page.locator('.alert').filter({ visible: true }).filter({ hasText: /\S/ }).first();
    this.successFlash = page.locator('.alert-success').filter({ visible: true }).first();
    this.errorFlash = page.locator('.alert-danger').filter({ visible: true }).first();
    this.fieldErrors = page.locator('.field-validation-error').filter({ visible: true }).filter({ hasText: /\S/ });

    // ---- Report page (opened after creation) ------------------------------------------
    this.heading = page.locator('main .page-heading-sec').first();
    this.title = this.heading.locator('.page-title .h4');
    this.statusBadge = this.heading.locator('.badges > .badge').first();
    this.versionBadge = this.heading.locator('.report-version-card__badge').first();
    this.basicInfo = page.locator('[data-containerkey="Page.EditReport.ReportBasicInfo"]');
    this.tabs = page.locator('#report-edit-tabs');
    this.owner = page.locator('#OwnerPersonIDF');
    this.reportType = page.locator('#ReportTypeIDF');
    this.querySource = page.locator('#ReportQuerySourceTypeIDF');
    this.publishedDate = page.locator('#PublishedAtUtc');
    this.scopeFlags = page.locator('#pane-details .report-scope-flag');
    this.versionCards = page.locator('#pane-versions .report-version-card');
    this.parametersPane = page.locator('#pane-parameters');
    this.sqlQueryPane = page.locator('#pane-sqlquery');
    this.builderLink = page.locator('#btn-select-query-builder');
    this.aiButton = page.locator('#btn-generate-ai-query');
    this.auditPane = page.locator('#pane-audit');
    this.auditLength = page.locator('#pane-audit #dt-length-0');
    this.auditRows = page.locator('#pane-audit table.audit-changes-table tbody tr').filter({ hasNot: page.locator('td.dt-empty') });
  }

  // ------------------------------------------------------------------ Create Report form
  async gotoCreate() {
    await this.openRecord('/Report/Create');
    await expect(this.reportName, 'Create Report form').toBeVisible({ timeout: 60_000 });
  }

  /** Fills the fields that are given (undefined = leave untouched). */
  async fill({ reportName, description, keywords }) {
    if (reportName !== undefined) await this.reportName.fill(reportName);
    if (description !== undefined) await this.description.fill(description);
    if (keywords !== undefined) await this.keywords.fill(keywords);
  }

  /** Presses Save & View without waiting for the answer. */
  async clickSave() {
    await this.saveAndView.click({ noWaitAfter: true, timeout: 60_000 });
  }

  /**
   * Fills the form and presses Save & View. Waits for the application's answer: the report page (created) or a message
   * (refused). Returns { created, id, url, message }.
   */
  async submit(values) {
    await this.fill(values);
    await this.clickSave();
    const outcome = this.tabs.or(this.errorFlash).or(this.fieldErrors.first());
    await expect(outcome.first(), 'Save & View answers').toBeVisible({ timeout: 90_000 });
    return this.outcome();
  }

  /** { created, id, url, message } of what the page shows now. */
  async outcome() {
    const m = EDIT_PATH.exec(this.page.url());
    if (m && await this.tabs.isVisible()) {
      const flash = await this.flash.innerText().catch(() => '');
      return { created: true, id: m[1], url: this.page.url(), message: clean(flash) };
    }
    const alert = (await this.errorFlash.isVisible()) ? clean(await this.errorFlash.innerText()) : '';
    const field = clean((await this.fieldErrors.allInnerTexts()).join(' '));
    return { created: false, id: '', url: this.page.url(), message: alert || field };
  }

  /** Opens the form, creates a report and returns { created, id, url, message }. */
  async createReport(values) {
    await this.gotoCreate();
    return this.submit(values);
  }

  // ------------------------------------------------------------------ report page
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

  tabButton(pane) {
    return this.tabs.locator(`button[data-bs-target="#pane-${pane}"]`);
  }

  /** Opens a report tab by pane name: details | sqlquery | versions | parameters | history | tasks | audit. */
  async openPane(pane) {
    await this.tabButton(pane).click();
    await expect(this.page.locator(`#pane-${pane}`)).toHaveClass(/\bshow\b/, { timeout: 10_000 });
  }

  /** Details tab values (what is displayed). */
  async details() {
    await this.openPane('details');
    const selected = l => l.evaluate(e => (e.options[e.selectedIndex] ? e.options[e.selectedIndex].text.trim() : ''));
    return {
      reportName: await this.reportName.inputValue(),
      keywords: await this.keywords.inputValue(),
      description: await this.description.inputValue(),
      owner: await selected(this.owner),
      reportType: await selected(this.reportType),
      querySource: await selected(this.querySource),
      publishedDate: await this.publishedDate.inputValue(),
    };
  }

  /** Supported Scopes flags: { Global: true, Account: false, ... }. */
  async scopes() {
    await this.openPane('details');
    const flags = await this.scopeFlags.evaluateAll(list => list.map(f => [
      (f.querySelector('.report-scope-flag__label') || {}).textContent.trim(),
      f.classList.contains('report-scope-flag--on'),
    ]));
    return Object.fromEntries(flags);
  }

  /** All Versions tab: [{ number, status, isDraft, viewing, commands }]. */
  async versions() {
    await this.openPane('versions');
    await expect(this.versionCards.first(), 'version cards').toBeVisible({ timeout: 30_000 });
    return this.versionCards.evaluateAll(list => list.map(c => ({
      number: Number(((c.querySelector('.report-version-card__title') || {}).textContent.match(/\d+/) || [])[0]),
      status: ((c.querySelector('.report-version-card__badge') || {}).textContent || '').trim(),
      isDraft: c.classList.contains('report-version-card--draft'),
      viewing: /Viewing now/i.test(c.textContent),
      commands: [...c.querySelectorAll('.report-version-card__actions button, .report-version-card__actions a')].map(b => b.textContent.replace(/\s+/g, ' ').trim()),
    })));
  }

  /** Parameters tab text as one line. */
  async parametersText() {
    await this.openPane('parameters');
    await expect(this.parametersPane, 'parameters finish loading').not.toContainText('Loading parameters', { timeout: 30_000 });
    return clean(await this.parametersPane.innerText());
  }

  /** SQL Query tab text as one line (the Query Builder / AI choice of a report without a query). */
  async sqlQueryText() {
    await this.openPane('sqlquery');
    return clean(await this.sqlQueryPane.innerText());
  }

  /** Audit tab: every row the creation wrote, as [{ field, oldValue, newValue, action }] (all pages of the table). */
  async auditEntries() {
    await this.openPane('audit');
    await expect(this.auditPane).toContainText('changed by', { timeout: 30_000 });
    if (await this.auditLength.count()) {
      await this.auditLength.selectOption('100');
      await this.page.waitForTimeout(800);
    }
    return this.auditRows.evaluateAll(rows => rows.map(r => {
      const t = [...r.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim());
      return { field: t[0] || '', oldValue: t[1] || '', newValue: t[2] || '', action: t[3] || '' };
    }));
  }

  /** The audit rows of one field. */
  static auditOf(entries, field) {
    return entries.filter(e => e.field === field);
  }
}

module.exports = { ReportCreatePage };
