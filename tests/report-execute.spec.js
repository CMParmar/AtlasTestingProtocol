const { test, expect } = require('../fixtures/fixtures');
const { MODULE, TEXT, ROWS, COLUMNS, DATA, reportExecuteCases: c, notAutomated: na } = require('../testData/reportExecuteData');
const { ReportExecutePage } = require('../pages/report/reportExecutePage');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUrl } = require('../utils/testCase');

/**
 * Use case 62690 - Execute Report (module CORE - Reporting): Run Report -> Report Parameters panel -> /Report/Run, exports, History.
 * Message presentation follows 62727 (validation = inline message next to the field, no pop-up).
 *
 * 27 automated cases (TC_RER_001 - TC_RER_027) + 7 cases that are skipped with their reason (TC_RER_028 - TC_RER_034):
 *   run without parameters  executes at once on the run page, grid, version run, Back to Report (MF-1 - MF-5, v2)
 *   parameters              panel instead of a run, View, optional blank, required blank, invalid whole number, text parameter, no rows,
 *                           pre-filled with the last values (MF-1, MF-2, BR-6, AF-3, AF-4)
 *   downloads               Export CSV / Excel from the run page and from the panel, file name pattern, invalid characters, spaces (BR-9, BR-13)
 *   audit                   successful run in History with its parameters (MF-3, BR-10)
 *   failures                failed run, failure message, failed export, its message (AF-8, BR-10)
 *   re-run                  History Re-run with and without parameters
 *   crafted requests        version of another report, delivery format not valid for a Query report (BR-5, BR-9, AF-2, AF-7)
 * Not automated: permissions AF-1 / BR-1 / BR-2 / BR-3, no supported scope AF-6, collection scope AF-5, PDF reports, timeout BR-12, no
 * Document record BR-11 (see the case descriptions).
 * Cases with `defect` in the test data check the use case and are expected to fail (confirmed sandbox deviations).
 *
 * Every test builds its own published report first (testData/reportExecuteData.js): "Playwright RER <label> <MMDD-HHmmss>" through Create
 * Report, a query typed in the Query Builder, the required parameters and the version history it needs.
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1).
 * NO CLEANUP: every report stays in the sandbox and is listed in reports/excel/execute-report/Atlas_ExecuteReport_<date>.xlsx.
 */

const allCases = Object.fromEntries(Object.values(c).map(tc => [tc.id, tc]));
const summary = ReportExecutePage.summary;
const squash = s => s.replace(/\s+/g, ' ').trim();
/** The file name the use case asks for: characters that are not valid in a file name (and, in the sandbox, spaces) become "_". */
const sandboxStem = reportName => reportName.replace(/[\s<>:"/\\|?*]/g, '_');
const NAMES = ['Active', 'Canceled', 'Completed', 'Draft', 'Pause'];

test.describe('Report - Execute Report (62690)', () => {
  // one worker, in file order (also when the whole suite runs with several workers)
  test.describe.configure({ mode: 'default', timeout: 600_000 });

  // confirmed app defects (cases with `defect` in the test data) are expected to fail
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, allCases));

  async function observe(testInfo, text) {
    testInfo.annotations.push({ type: 'Observed', description: text });
  }

  const historyText = s => {
    const steps = s.history.length ? s.history.join(' > ') : 'draft only';
    return s.required.length ? `${steps}; required: ${s.required.join(', ')}` : steps;
  };

  /** Builds a report: Create Report -> query -> required parameters -> version history. Logs it and returns { id, url, name, cards }. */
  async function build(rp, testInfo, tc, s = tc.seed) {
    return test.step(`Build "${s.reportName}" - ${historyText(s)}`, async () => {
      const record = await rp.createReport(s);
      const [draft] = await rp.cards();
      expect(await rp.defineQuery(record.id, draft.versionId, s.sql), 'Setup: query saved').toBe(TEXT.querySaved);
      if (s.required.length) {
        await rp.openReport(record.id);
        for (const param of s.required) {
          expect(await rp.setRequired(param, true), `Setup: ${param} required`).toBe(TEXT.saved);
        }
      }
      for (const action of s.history) {
        await rp.openReport(record.id);
        if (action === 'publish') {
          expect((await rp.publish()).message, 'Setup: published').toBe(TEXT.published);
        } else {
          await rp.openCreateDraft();
          expect(await rp.confirmCreateDraft(), 'Setup: draft created').toBe(TEXT.draftCreated);
        }
      }
      const cards = await rp.reloadCards(record.id);
      await recordCreated(testInfo, MODULE, tc, {
        reportName: s.reportName, description: s.description, keywords: s.keywords, setup: historyText(s),
        versionStatus: summary(cards), versionNumber: String(cards[cards.length - 1].number),
      }, record);
      await recordUrl(testInfo, record.url, `Report #${record.id}`);
      return { ...record, cards };
    });
  }

  async function start(rp, testInfo, tc, values = {}) {
    await applyAllureLabels(tc, MODULE);
    const s = tc.seed;
    await recordTestValues(testInfo, { 'Report Name': s.reportName, Keywords: s.keywords, Setup: historyText(s), ...values });
    return build(rp, testInfo, tc);
  }

  /** History counters of a freshly opened report page. */
  async function runs(rp, id) {
    await rp.openReport(id);
    return rp.history();
  }

  /** A download is a file named <ReportName>_<yyyyMMdd-HHmmss>.<ext> stamped with (about) now. */
  function expectFileName(file, ext) {
    expect(file, 'a file was offered').not.toBeNull();
    expect(file.name, 'file name pattern [ReportName]_[yyyyMMdd-HHmmss].[extension]').toMatch(DATA.filePattern);
    const parsed = ReportExecutePage.parseFileName(file.name);
    expect(parsed.ext, 'extension').toBe(ext);
    const d = parsed.date;
    const stamped = Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
    expect(Math.abs(Date.now() - stamped), 'the file name carries the execution date').toBeLessThan(2 * 24 * 3600 * 1000);
    return parsed;
  }

  // ================================================================== run without parameters (use case v2)
  test(tcTitle(c.runDirect), tcDetails(c.runDirect, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const tc = c.runDirect;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await expect(rp.runPanel, 'no parameters are asked for').toBeHidden();
    expect(page.url()).toContain(`/Report/Run?id=${rec.id}&versionId=${rec.cards[0].versionId}`);

    const r = await rp.runOutcome();
    expect(r.error, 'no failure').toBe('');
    expect(r.title, 'report name').toBe(tc.seed.reportName);
    expect(r.version).toBe('Version 1');
    expect(r.note, 'the report returned all rows').toBe(`${ROWS.all} rows`);
    expect(r.rows.length).toBe(ROWS.all);
    await expect(rp.exportCsv, 'Export CSV').toBeVisible();
    await expect(rp.exportExcel, 'Export Excel').toBeVisible();
    await expect(rp.runBack, 'Back to Report').toBeVisible();
  });

  test(tcTitle(c.resultGrid), tcDetails(c.resultGrid, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.resultGrid);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    const r = await rp.runOutcome();
    expect(r.columns, 'query columns').toEqual(COLUMNS);
    expect(r.rows.map(row => row[1]).sort(), 'one row per status').toEqual(NAMES);
    expect(r.rows.find(row => row[1] === 'Active')[0]).toBe('1');
    expect(r.rows.find(row => row[1] === 'Pause')[0]).toBe('2');
  });

  test(tcTitle(c.versionRun), tcDetails(c.versionRun, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.versionRun);
    expect(summary(rec.cards)).toBe('v1 Published, v2 Draft');
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    const published = await rp.runOutcome();
    expect(published.version, 'the published version was run').toBe('Version 1');
    expect(published.rows.length).toBe(ROWS.all);

    await rp.openReport(rec.id);
    await rp.runDirect(2);
    const draft = await rp.runOutcome();
    expect(draft.version, 'the draft version was run').toBe('Version 2');
    expect(draft.rows.length).toBe(ROWS.all);
  });

  test(tcTitle(c.backToReport), tcDetails(c.backToReport, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const tc = c.backToReport;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await rp.runOutcome();
    const href = await rp.backToReport();
    expect(href, 'the link names the report and version').toContain(`/Report/Edit/${rec.id}?versionId=${rec.cards[0].versionId}`);
    expect(page.url()).toContain(`/Report/Edit/${rec.id}`);
    expect((await rp.header()).title, 'the same report').toBe(tc.seed.reportName);
  });

  // ================================================================== parameters
  test(tcTitle(c.panelOpens), tcDetails(c.panelOpens, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.panelOpens);
    const before = await runs(rp, rec.id);
    const info = await rp.openPanel(1);
    expect(info.title).toBe(TEXT.panelTitle);
    expect(info.version).toBe('Version 1');
    expect(info.fields, 'one field per parameter').toEqual([
      { name: 'ScopeProjectID', label: 'ScopeProjectID', type: 'number', dataType: 'whole number', required: false, value: '' },
    ]);
    expect(info.actions).toEqual(['View', 'Export CSV', 'Export Excel']);
    expect(page.url(), 'the report was not executed').toContain(`/Report/Edit/${rec.id}`);
    const after = await runs(rp, rec.id);
    expect(after.total, 'nothing was executed').toBe(before.total);
  });

  test(tcTitle(c.viewValue), tcDetails(c.viewValue, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.viewValue, { ScopeProjectID: '2' });
    const before = await runs(rp, rec.id);
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 2);
    await rp.view();
    const r = await rp.runOutcome();
    expect(r.error).toBe('');
    expect(r.note, 'only the statuses up to 2').toBe(`${ROWS.two} rows`);
    expect(r.rows.map(row => row[1]).sort()).toEqual(['Active', 'Pause']);
    const after = await runs(rp, rec.id);
    expect(after.total, 'the run is audited').toBe(before.total + 1);
    expect(after.succeeded).toBe(before.succeeded + 1);
  });

  test(tcTitle(c.optionalBlank), tcDetails(c.optionalBlank, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.optionalBlank);
    const info = await rp.openPanel(1);
    expect(info.fields[0].required, 'the parameter is optional').toBe(false);
    expect(info.fields[0].value, 'a new report has no previous value').toBe('');
    await rp.view();
    const r = await rp.runOutcome();
    expect(r.error, 'an empty optional parameter does not block the run').toBe('');
    expect(r.empty, 'NULL matches no status').toBe(TEXT.noRows);
    expect(r.rows.length).toBe(0);
  });

  test(tcTitle(c.requiredBlank), tcDetails(c.requiredBlank, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.requiredBlank);
    const before = await runs(rp, rec.id);
    const info = await rp.openPanel(1);
    expect(info.fields[0].required, 'the parameter is marked required').toBe(true);
    await rp.view();
    expect(await rp.panelMessages(), 'inline message next to the field').toEqual([TEXT.paramRequired]);
    expect(page.url(), 'the user stays on the report page').toContain(`/Report/Edit/${rec.id}`);
    await expect(rp.runPanel, 'the panel stays open').toBeVisible();
    expect(await rp.shownModals.count(), '62727: validation is inline, not a pop-up').toBe(0);
    expect(await rp.toasts.count(), '62727: validation is not a toast').toBe(0);
    const after = await runs(rp, rec.id);
    expect(after.total, 'a refused request is not audited').toBe(before.total);
  });

  test(tcTitle(c.invalidWholeNumber), tcDetails(c.invalidWholeNumber, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.invalidWholeNumber, { ScopeProjectID: 'abc' });
    const before = await runs(rp, rec.id);
    await rp.openPanel(1);
    await rp.forceParameter('ScopeProjectID', 'abc');
    await rp.view();
    expect(await rp.panelMessages()).toEqual([TEXT.paramInvalid('ScopeProjectID', 'whole number')]);
    expect(page.url()).toContain(`/Report/Edit/${rec.id}`);
    expect(await rp.shownModals.count(), '62727: validation is inline').toBe(0);
    await observe(testInfo, 'The field is a number input, so a browser user cannot type letters; the value was forced into the field to check the application message.');
    expect((await runs(rp, rec.id)).total, 'a refused request is not audited').toBe(before.total);
  });

  test(tcTitle(c.textParameter), tcDetails(c.textParameter, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.textParameter, { StatusName: 'Active' });
    const info = await rp.openPanel(1);
    expect(info.fields).toEqual([{ name: 'StatusName', label: 'StatusName', type: 'text', dataType: 'text', required: false, value: '' }]);
    await rp.setParameter('StatusName', 'Active');
    await rp.view();
    const r = await rp.runOutcome();
    expect(r.error).toBe('');
    expect(r.note).toBe('1 row');
    expect(r.rows).toEqual([['Active']]);
  });

  test(tcTitle(c.noRows), tcDetails(c.noRows, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.noRows, { StatusName: 'NoSuchStatus' });
    const before = await runs(rp, rec.id);
    await rp.openPanel(1);
    await rp.setParameter('StatusName', 'NoSuchStatus');
    await rp.view();
    const r = await rp.runOutcome();
    expect(r.empty, 'empty-result message').toBe(TEXT.noRows);
    expect(r.rows.length).toBe(0);
    expect(r.error).toBe('');
    const after = await runs(rp, rec.id);
    expect(after.succeeded, 'an empty result is a successful run').toBe(before.succeeded + 1);
  });

  test(tcTitle(c.prefill), tcDetails(c.prefill, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.prefill, { ScopeProjectID: '2' });
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 2);
    await rp.view();
    await rp.runOutcome();

    await rp.openReport(rec.id);
    const info = await rp.openPanel(1);
    expect(info.fields[0].value, 'the last value used is pre-filled').toBe('2');
  });

  // ================================================================== downloads
  test(tcTitle(c.exportCsvRun), tcDetails(c.exportCsvRun, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const tc = c.exportCsvRun;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await rp.runOutcome();
    const file = await rp.download(rp.exportCsv);
    const parsed = expectFileName(file, 'csv');
    expect(parsed.stem, 'the report name leads the file name').toBe(sandboxStem(tc.seed.reportName));
    const lines = ReportExecutePage.csvLines(file);
    expect(lines[0], 'header row').toBe(COLUMNS.join(','));
    expect(lines.length, 'header + rows').toBe(ROWS.all + 1);
    expect(lines).toContain('1,Active');
    expect(lines).toContain('2,Pause');
  });

  test(tcTitle(c.exportExcelRun), tcDetails(c.exportExcelRun, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.exportExcelRun);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await rp.runOutcome();
    const file = await rp.download(rp.exportExcel);
    expectFileName(file, 'xlsx');
    expect(file.bytes.subarray(0, 2).toString(), 'an .xlsx file is a zip archive').toBe('PK');
    expect(file.bytes.length).toBeGreaterThan(1000);
  });

  test(tcTitle(c.exportCsvPanel), tcDetails(c.exportCsvPanel, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.exportCsvPanel, { ScopeProjectID: '2' });
    const before = await runs(rp, rec.id);
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 2);
    const file = await rp.download(rp.panelCsv);
    expectFileName(file, 'csv');
    const lines = ReportExecutePage.csvLines(file);
    expect(lines.length, 'header + the 2 matching rows').toBe(ROWS.two + 1);
    expect(lines).toContain('1,Active');
    expect(lines).toContain('2,Pause');
    expect(page.url(), 'the user stays on the report page').toContain(`/Report/Edit/${rec.id}`);
    const after = await runs(rp, rec.id);
    expect(after.total, 'the export is audited').toBe(before.total + 1);
  });

  test(tcTitle(c.exportExcelPanel), tcDetails(c.exportExcelPanel, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.exportExcelPanel, { ScopeProjectID: '2' });
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 2);
    const file = await rp.download(rp.panelExcel);
    expectFileName(file, 'xlsx');
    expect(file.bytes.subarray(0, 2).toString()).toBe('PK');
    expect(page.url()).toContain(`/Report/Edit/${rec.id}`);
  });

  test(tcTitle(c.fileNameChars), tcDetails(c.fileNameChars, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const tc = c.fileNameChars;
    const rec = await start(rp, testInfo, tc);
    expect((await rp.header()).title, 'the report name keeps the special characters').toBe(tc.seed.reportName);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await rp.runOutcome();
    const file = await rp.download(rp.exportCsv);
    const parsed = expectFileName(file, 'csv');
    expect(file.name, 'no character that is invalid in a file name').not.toMatch(DATA.invalidFileChars);
    expect(parsed.stem, 'the invalid characters were replaced').toContain('A_B_C_D_E');
  });

  test(tcTitle(c.fileNameSpaces), tcDetails(c.fileNameSpaces, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const tc = c.fileNameSpaces;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await rp.runOutcome();
    const file = await rp.download(rp.exportCsv);
    const parsed = expectFileName(file, 'csv');
    expect(parsed.stem, 'spaces are valid in file names and stay').toBe(tc.seed.reportName);
  });

  // ================================================================== audit
  test(tcTitle(c.auditSuccess), tcDetails(c.auditSuccess, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.auditSuccess, { ScopeProjectID: '2' });
    const before = await runs(rp, rec.id);
    expect(before.total, 'a new report has no runs').toBe(0);
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 2);
    await rp.view();
    await rp.runOutcome();

    await rp.openReport(rec.id);
    const createdBy = (await rp.header()).createdBy;
    const after = await rp.history();
    expect(after.total).toBe(1);
    expect(after.succeeded).toBe(1);
    expect(after.failed).toBe(0);
    const [run] = await rp.historyRuns();
    expect(run.version, 'executed version').toBe('v1');
    expect(run.user, 'executed by').toBe(createdBy);
    expect(run.parameters, 'submitted parameter values').toBe('ScopeProjectID: 2');
    expect(run.date, 'execution time').toMatch(/\S/);
    expect(run.result).toBe(TEXT.succeeded);
  });

  // ================================================================== execution failure
  test(tcTitle(c.failedRun), tcDetails(c.failedRun, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.failedRun, { ScopeProjectID: '5' });
    const before = await runs(rp, rec.id);
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 5);
    await rp.view();
    const r = await rp.runOutcome();
    expect(r.error, 'the failure is shown').toMatch(/\S/);
    expect(r.error).toContain(TEXT.divideByZero);
    expect(r.rows.length, 'no result rows').toBe(0);
    expect(r.note, 'no row count').toBe('');
    await observe(testInfo, `Failure shown as an inline alert on the run page (not a pop-up, no Support-staff wording): "${r.error}"`);

    const after = await runs(rp, rec.id);
    expect(after.total, 'the failed attempt is audited').toBe(before.total + 1);
    expect(after.failed).toBe(before.failed + 1);
    expect(after.succeeded).toBe(before.succeeded);
    const [run] = await rp.historyRuns();
    expect(run.result).toBe(TEXT.failed);
    expect(run.parameters, 'the submitted value is recorded for a failed run as well').toBe('ScopeProjectID: 5');

    await rp.openReport(rec.id);
    expect((await rp.openPanel(1)).fields[0].value, 'the failed value is pre-filled next time').toBe('5');
  });

  test(tcTitle(c.failureMessage), tcDetails(c.failureMessage, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.failureMessage, { ScopeProjectID: '5' });
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 5);
    await rp.view();
    const r = await rp.runOutcome();
    expect(squash(r.error), 'Scenario - Report Execution Failed').toBe(squash(TEXT.executionFailed));
    expect(r.error, 'the raw SQL Server error is not shown to the user').not.toContain(TEXT.divideByZero);
  });

  test(tcTitle(c.failedExport), tcDetails(c.failedExport, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.failedExport, { ScopeProjectID: '5' });
    const before = await runs(rp, rec.id);
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 5);
    const file = await rp.download(rp.panelCsv, 20_000);
    expect(file, 'no file is offered for a failed report').toBeNull();
    expect(page.url()).toContain(`/Report/Edit/${rec.id}`);
    const after = await runs(rp, rec.id);
    expect(after.total, 'the failed export is audited').toBe(before.total + 1);
    expect(after.failed).toBe(before.failed + 1);
    expect((await rp.historyRuns())[0].result).toBe(TEXT.failed);
  });

  test(tcTitle(c.failedExportMessage), tcDetails(c.failedExportMessage, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.failedExportMessage, { ScopeProjectID: '5' });
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 5);
    const file = await rp.download(rp.panelCsv, 20_000);
    expect(file).toBeNull();
    await expect(rp.shownModals.or(rp.flash).first(), 'the user is told the export failed').toBeVisible({ timeout: 10_000 });
  });

  // ================================================================== History re-run
  test(tcTitle(c.rerunDirect), tcDetails(c.rerunDirect, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.rerunDirect);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await rp.runOutcome();
    const before = await runs(rp, rec.id);
    expect(before.total).toBe(1);

    await rp.rerunNewest();
    await page.waitForURL(/\/Report\/Run/i, { timeout: 60_000 });
    const r = await rp.runOutcome();
    expect(r.note, 'the report ran again').toBe(`${ROWS.all} rows`);
    const after = await runs(rp, rec.id);
    expect(after.total, 'the re-run is audited').toBe(before.total + 1);
  });

  test(tcTitle(c.rerunParameters), tcDetails(c.rerunParameters, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.rerunParameters, { ScopeProjectID: '2' });
    await rp.openPanel(1);
    await rp.setParameter('ScopeProjectID', 2);
    await rp.view();
    await rp.runOutcome();

    await rp.openReport(rec.id);
    await rp.rerunNewest();
    await expect(rp.runPanel, 'the parameter panel opens').toBeVisible({ timeout: 30_000 });
    await expect(rp.runForm).toBeVisible({ timeout: 30_000 });
    expect((await rp.panelInfo()).fields[0].value, 'pre-filled with the previous value').toBe('2');
  });

  // ================================================================== crafted requests
  test(tcTitle(c.versionMismatch), tcDetails(c.versionMismatch, MODULE), async ({ reportExecutePage: rp, page }, testInfo) => {
    const a = await start(rp, testInfo, c.versionMismatch);
    const b = await build(rp, testInfo, c.versionMismatch, c.versionMismatch.other);
    await rp.openRunUrl(a.id, b.cards[0].versionId);
    await expect(page, 'the pair is refused').toHaveURL(TEXT.notFoundUrl, { timeout: 30_000 });
    await expect(page.getByText('Record Not Found').first()).toBeVisible();
    await expect(rp.runPage, 'no run page').toHaveCount(0);
    expect((await runs(rp, a.id)).total, 'report A was not executed').toBe(0);
    expect((await runs(rp, b.id)).total, 'report B was not executed').toBe(0);
  });

  test(tcTitle(c.invalidFormat), tcDetails(c.invalidFormat, MODULE), async ({ reportExecutePage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.invalidFormat);
    await rp.openReport(rec.id);
    await rp.runDirect(1);
    await rp.runOutcome();
    const res = await rp.postExport(rec.id, rec.cards[0].versionId, 'pdf');
    expect(res.status, `a PDF delivery is not valid for a Query report (answered ${res.status} ${res.type}: ${res.head})`).toBeGreaterThanOrEqual(400);
  });

  // ================================================================== not automated
  for (const tc of Object.values(na)) {
    test.skip(tcTitle(tc), tcDetails(tc, MODULE), async () => { /* see the case description */ });
  }
});
