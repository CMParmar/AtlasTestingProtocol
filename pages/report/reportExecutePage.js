// Execute Report (use case 62690, module CORE - Reporting): "Run Report" on a version card of /Report/Edit/{id}, the Report Parameters
// panel, the run page /Report/Run?id=&versionId=, the exports (Export CSV / Export Excel) and the History tab (execution audit).
// Builds on ReportPublishPage (create / open / versions / query builder / parameters tab / publish helpers) and adds what is specific to running.
// Rules from BasePage apply: locators in the constructor, no assertions here (waits for the application's answer are fine).
//
// Sandbox (observed with the Super Admin sandbox user):
//   Run Report   .report-version-card .btn-run-report (All Versions tab). Report WITHOUT parameters -> opens /Report/Run?id=&versionId= and
//                executes at once (POST /Report/RunExecute). Report WITH parameters -> opens the panel #slideOutPanel.report-run-panel-drawer.is-open
//                ("Report Parameters", "Version n") and stays on /Report/Edit/{id}.
//   Panel        form #reportRunParametersForm: one .report-run-panel__field[data-param-field][data-data-type-name][data-required] per parameter
//                (label, input name=<parameter>, type number = whole number | text), inline message [data-param-error]
//                ("Parameter value is required" / "The <name> parameter value is not valid. The value must be a <type>."),
//                buttons View .report-run-panel__btn-view (-> /Report/Run), Export CSV / Export Excel .report-run-panel__btn-export[data-format]
//                (download, the panel stays open on the report page). The panel is pre-filled with the last values the user ran.
//   Run page     #report-run-page: .page-title .h4 (report name) + badge "Version n", #btn-export-csv, #btn-export-excel, "Back to Report",
//                #report-run-preview-note ("5 rows"), #report-run-thead / #report-run-tbody, #report-run-empty ("No rows were returned."),
//                #report-run-error (alert-danger, "The report preview could not be completed: SQL execution failed: ...")
//   Exports      POST /Report/Export?format=csv|excel -> "<ReportName>_<yyyyMMdd-HHmmss>.csv|.xlsx" (invalid characters and spaces become "_")
//   History      tab #pane-history: Total Runs / Succeeded / Failed and one row per run (newest first): .report-run-history__version,
//                __name (user), __parameters[title="Name: value"], __date, result text, Re-run .btn-rerun-report

const { expect } = require('@playwright/test');
const { ReportPublishPage } = require('./reportPublishPage');

const clean = s => (s || '').replace(/\s+/g, ' ').trim();
const RUN_PATH = /\/Report\/Run/i;

class ReportExecutePage extends ReportPublishPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Report Parameters panel -----------------------------------------------------------
    this.runPanel = page.locator('#slideOutPanel.report-run-panel-drawer.is-open');
    this.runForm = page.locator('#reportRunParametersForm');
    this.panelTitle = this.runPanel.locator('.report-run-panel__title');
    this.panelVersion = this.runPanel.locator('.report-run-panel__version');
    this.panelFields = this.runForm.locator('[data-param-field]');
    this.panelErrors = this.runForm.locator('[data-param-error]').filter({ hasText: /\S/ });
    this.panelView = this.runPanel.locator('.report-run-panel__btn-view');
    this.panelCsv = this.runPanel.locator('.report-run-panel__btn-export[data-format="csv"]');
    this.panelExcel = this.runPanel.locator('.report-run-panel__btn-export[data-format="excel"]');
    this.shownModals = page.locator('.modal.show');
    this.toasts = page.locator('.toast.show');

    // ---- Run page /Report/Run ----------------------------------------------------------------
    this.runPage = page.locator('#report-run-page');
    this.runTitle = this.runPage.locator('.page-title .h4');
    this.runVersion = this.runPage.locator('.page-title .badge');
    this.exportCsv = page.locator('#btn-export-csv');
    this.exportExcel = page.locator('#btn-export-excel');
    this.runHead = page.locator('#report-run-thead th');
    this.runBodyRows = page.locator('#report-run-tbody tr');
    this.runEmpty = page.locator('#report-run-empty:not(.d-none)');
    this.runFailure = page.locator('#report-run-error:not(.d-none)');

    // ---- History tab -------------------------------------------------------------------------
    this.rerunButtons = page.locator('#pane-history .btn-rerun-report');
  }

  // ------------------------------------------------------------------ run
  /** Presses Run Report on version `number` (All Versions tab) without waiting for what the application does. */
  async clickRun(number) {
    await this.openTab('All Versions');
    await this.card(number).locator('.btn-run-report').click({ noWaitAfter: true, timeout: 60_000 });
  }

  /** Run Report on a report WITHOUT parameters: waits for the run page. */
  async runDirect(number) {
    await this.clickRun(number);
    await this.page.waitForURL(RUN_PATH, { timeout: 60_000 });
    await expect(this.runPage, 'run page').toBeVisible({ timeout: 60_000 });
  }

  /** Run Report on a report WITH parameters: waits for the Report Parameters panel and returns what it offers. */
  async openPanel(number) {
    await this.clickRun(number);
    await expect(this.runPanel, 'Report Parameters panel').toBeVisible({ timeout: 30_000 });
    await expect(this.runForm, 'panel form is loaded').toBeVisible({ timeout: 30_000 });
    return this.panelInfo();
  }

  /** The panel: { title, version, fields: [{ name, label, type, dataType, required, value }], actions }. */
  async panelInfo() {
    return {
      title: clean(await this.panelTitle.innerText()),
      version: clean(await this.panelVersion.innerText()),
      fields: await this.panelFields.evaluateAll(list => list.map(f => {
        const input = f.querySelector('input');
        return {
          name: f.getAttribute('data-param-name'),
          label: (f.querySelector('label') || {}).textContent.trim(),
          type: input.getAttribute('type'),
          dataType: f.getAttribute('data-data-type-name'),
          required: f.getAttribute('data-required') === 'true',
          value: input.value,
        };
      })),
      actions: (await this.runPanel.locator('.report-run-panel__actions button').allInnerTexts()).map(clean),
    };
  }

  parameterInput(name) {
    return this.runForm.locator(`input[name="${name}"]`);
  }

  async setParameter(name, value) {
    await this.parameterInput(name).fill(String(value));
  }

  /**
   * Types a value the browser would not let the user type (the whole-number field is a number input): switches the input
   * to text first. The application must still refuse it.
   */
  async forceParameter(name, value) {
    await this.parameterInput(name).evaluate((e, v) => { e.type = 'text'; e.value = v; }, String(value));
  }

  /** Inline messages of the panel. */
  async panelMessages() {
    return (await this.panelErrors.allInnerTexts()).map(clean);
  }

  /** View in the panel: the application either opens the run page or shows an inline message. */
  async view() {
    await this.panelView.click({ noWaitAfter: true, timeout: 60_000 });
    await expect(this.runPage.or(this.panelErrors.first()), 'View answers').toBeVisible({ timeout: 60_000 });
  }

  /**
   * The run page once the report has answered: { title, version, note, columns, rows (cell texts), empty, error }.
   * (rows = what the grid shows; the preview note says how many rows the report returned.)
   */
  async runOutcome() {
    await expect(this.runPage, 'run page').toBeVisible({ timeout: 60_000 });
    await expect(this.runNote.filter({ hasText: /\S/ }).or(this.runFailure).or(this.runEmpty), 'run page answers').toBeVisible({ timeout: 90_000 });
    return {
      title: clean(await this.runTitle.innerText()),
      version: clean(await this.runVersion.innerText()),
      note: clean(await this.runNote.innerText()),
      columns: (await this.runHead.allInnerTexts()).map(clean),
      rows: await this.runBodyRows.evaluateAll(rows => rows.map(r => [...r.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim()))),
      empty: (await this.runEmpty.isVisible()) ? clean(await this.runEmpty.innerText()) : '',
      error: (await this.runFailure.isVisible()) ? clean(await this.runFailure.innerText()) : '',
    };
  }

  /** Back to Report on the run page. Returns the href it carries. */
  async backToReport() {
    const href = await this.runBack.getAttribute('href');
    await this.runBack.click();
    await expect(this.tabs, 'report page').toBeVisible({ timeout: 60_000 });
    return href;
  }

  // ------------------------------------------------------------------ exports
  /**
   * Presses an export button and waits for the download. Returns { name, bytes: Buffer, text } or null when no file was offered.
   * @param {import('@playwright/test').Locator} button
   */
  async download(button, waitMs = 60_000) {
    const pending = this.page.waitForEvent('download', { timeout: waitMs }).catch(() => null);
    await button.click({ noWaitAfter: true, timeout: 60_000 });
    const file = await pending;
    if (!file) return null;
    const bytes = await require('fs').promises.readFile(await file.path());
    return { name: file.suggestedFilename(), bytes, text: bytes.toString('utf8').replace(/^﻿/, '') };
  }

  /** The lines of a CSV download without the byte order mark: [header, ...rows]. */
  static csvLines(file) {
    return file.text.trim().split(/\r?\n/);
  }

  /** Splits "<name>_<yyyyMMdd-HHmmss>.<ext>" into { stem, stamp, ext } (null when it does not follow the pattern). */
  static parseFileName(name) {
    const m = /^(.*)_(\d{8})-(\d{6})\.([A-Za-z0-9]+)$/.exec(name);
    return m ? { stem: m[1], stamp: `${m[2]}-${m[3]}`, date: m[2], time: m[3], ext: m[4] } : null;
  }

  // ------------------------------------------------------------------ run URL / crafted requests
  /** Opens /Report/Run for any report / version pair (what a link or a bookmark would do). */
  async openRunUrl(reportId, versionId) {
    await this.page.goto(`/Report/Run?id=${reportId}&versionId=${versionId}`, { waitUntil: 'domcontentloaded' });
  }

  /**
   * POST /Report/Export with the format the user cannot choose in the UI (run page open, anti-forgery token read from the page).
   * Returns { status, type, head }.
   */
  async postExport(reportId, versionId, format) {
    return this.page.evaluate(async ({ reportId, versionId, format }) => {
      const token = document.querySelector('input[name="__RequestVerificationToken"]');
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.RequestVerificationToken = token.value;
      const r = await fetch(`/Report/Export?format=${format}`, { method: 'POST', headers, body: JSON.stringify({ reportID: Number(reportId), reportVersionID: Number(versionId), parameters: {} }) });
      return { status: r.status, type: r.headers.get('content-type') || '', head: (await r.text()).slice(0, 120) };
    }, { reportId, versionId, format });
  }

  // ------------------------------------------------------------------ History (execution audit)
  /** History tab rows, newest first: [{ version, user, parameters, date, result }]. */
  async historyRuns() {
    await this.history();
    return this.historyRows.evaluateAll(rows => rows.map(r => {
      const text = sel => ((r.querySelector(sel) || {}).textContent || '').replace(/\s+/g, ' ').trim();
      const params = r.querySelector('.report-run-history__parameters');
      return {
        version: text('.report-run-history__version'),
        user: text('.report-run-history__name'),
        parameters: params ? (params.getAttribute('title') || params.textContent || '').trim() : '',
        date: text('.report-run-history__date'),
        result: text('td:nth-child(4)'),
      };
    }));
  }

  /** Re-run on the newest History row (a report without parameters runs again, one with parameters opens the panel). */
  async rerunNewest() {
    await this.openTab('History');
    await expect(this.rerunButtons.first(), 'Re-run').toBeVisible({ timeout: 30_000 });
    await this.rerunButtons.first().click({ noWaitAfter: true, timeout: 60_000 });
  }
}

module.exports = { ReportExecutePage };
