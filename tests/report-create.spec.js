const { test, expect } = require('../fixtures/fixtures');
const { MODULE, TEXT, LIMITS, DATA, reportCreateCases: c, notAutomated: na } = require('../testData/reportCreateData');
const { ReportCreatePage } = require('../pages/report/reportCreatePage');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUrl } = require('../utils/testCase');

/**
 * Use case 62557 - Create Query Report (module CORE - Reporting): form /Report/Create -> report page /Report/Edit/{id}.
 *
 * 20 automated cases (TC_RQC_001 - TC_RQC_020):
 *   form        fields of the Create Report form, no type / scope control (MF-1, BR-1)
 *   create      all fields / name only, query report type, owner, initial Draft Version 1, nothing published, Global scope,
 *               no query and no parameters, stored values, field limits (MF-2 - MF-8, BR-1 - BR-9, BR-11)
 *   audit       creation audit rows and the owner permission policy View + Update (MF-8, MF-9, BR-13), owner can open the report
 *   validation  blank / spaces-only name, duplicate name (also in another letter case), duplicate leaves the first report intact,
 *               200 character name limit (MF-4, BR-10, BR-12)
 * Not automated (the reason is also in testData/reportCreateData.js): no create permission (AF-1), the Supported Scopes selection
 * (the sandbox form has none), same name for another owner, atomic rollback and table level values.
 *
 * Report names are "Playwright RQC <label> <MMDD-HHmmss>-<random>". NO CLEANUP: every report stays in the sandbox.
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1).
 */

const allCases = Object.fromEntries(Object.values(c).map(tc => [tc.id, tc]));
const A = ReportCreatePage.auditOf;

test.describe('Report - Create Query Report (62557)', () => {
  test.describe.configure({ mode: 'default', timeout: 300_000 });

  // confirmed app defects (cases with `defect` in the test data) are expected to fail
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, allCases));

  async function observe(testInfo, text) {
    testInfo.annotations.push({ type: 'Observed', description: text });
  }

  /** Allure labels + the values the case uses. */
  async function begin(testInfo, tc, values) {
    await applyAllureLabels(tc, MODULE);
    await recordTestValues(testInfo, { 'Report Name': values.reportName, Description: values.description, Keywords: values.keywords });
  }

  /** Creates a report through the form, checks it was created and logs it. Returns { id, url, message }. */
  async function create(rp, testInfo, tc, values) {
    return test.step(`Create report "${values.reportName}"`, async () => {
      const result = await rp.createReport(values);
      expect(result.created, `Setup: "${values.reportName}" is created (${result.message})`).toBe(true);
      await recordCreated(testInfo, MODULE, tc, values, result);
      await recordUrl(testInfo, result.url, `Report #${result.id}`);
      return result;
    });
  }

  // ================================================================== MF-1 start
  test(tcTitle(c.form), tcDetails(c.form, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    await applyAllureLabels(c.form, MODULE);
    await rp.gotoCreate();

    await test.step('Title and fields', async () => {
      await expect(rp.pageTitle).toContainText('Create Report');
      await expect(rp.reportName, 'Report Name').toBeVisible();
      await expect(rp.description, 'Description').toBeVisible();
      await expect(rp.keywords, 'Keywords').toBeVisible();
      await expect(rp.form.locator('label[for="ReportName"] .text-error-500'), 'Report Name is required').toBeVisible();
      await expect(rp.reportName).toHaveAttribute('maxlength', String(LIMITS.name));
      await expect(rp.keywords).toHaveAttribute('maxlength', String(LIMITS.keywords));
    });

    await test.step('Save & View is the only command', async () => {
      await expect(rp.formButtons).toHaveCount(1);
      await expect(rp.saveAndView).toBeVisible();
      await expect(rp.saveAndView).toBeEnabled();
    });

    await test.step('Query reports only: no report type control', async () => {
      await expect(rp.typeControls, 'no report type is chosen on creation').toHaveCount(0);
    });

    await observe(testInfo, `Use case MF-1 lists a Supported Scopes field (default Global); the sandbox form has ${await rp.scopeControls.count()} scope control(s). ${na.scopeSelection.description}`);
  });

  // ================================================================== create
  test(tcTitle(c.createAll), tcDetails(c.createAll, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Create All');
    await begin(testInfo, c.createAll, values);
    const rec = await create(rp, testInfo, c.createAll, values);

    expect(rec.id, 'the report page of the new report').toMatch(/^\d+$/);
    expect(rec.message, 'success message').toBe(TEXT.created);
    const h = await rp.header();
    expect(h.title, 'title').toBe(values.reportName);
    await expect(rp.tabs.locator('button.nav-link'), 'tabs').toHaveText(TEXT.tabs);
    const d = await rp.details();
    expect(d.reportName).toBe(values.reportName);
    expect(d.description).toBe(values.description);
    expect(d.keywords).toBe(values.keywords);
  });

  test(tcTitle(c.createNameOnly), tcDetails(c.createNameOnly, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.nameOnly('Name Only');
    await begin(testInfo, c.createNameOnly, values);
    const rec = await create(rp, testInfo, c.createNameOnly, values);

    expect(rec.message).toBe(TEXT.created);
    const d = await rp.details();
    expect(d.reportName).toBe(values.reportName);
    expect(d.description, 'Description stays empty').toBe('');
    expect(d.keywords, 'Keywords stay empty').toBe('');
  });

  test(tcTitle(c.reportType), tcDetails(c.reportType, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Report Type');
    await begin(testInfo, c.reportType, values);
    await create(rp, testInfo, c.reportType, values);

    const d = await rp.details();
    expect(d.reportType, 'a query report is a Data View in the sandbox').toBe(TEXT.reportType);
    expect(await rp.reportType.evaluate(e => !!(e.disabled || e.readOnly)), 'Report Type is read-only').toBe(true);
  });

  test(tcTitle(c.owner), tcDetails(c.owner, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Owner');
    await begin(testInfo, c.owner, values);
    await create(rp, testInfo, c.owner, values);

    const h = await rp.header();
    const d = await rp.details();
    expect(h.createdBy, 'Created by').toMatch(/\S/);
    expect(d.owner, 'Owner is the creating user').toBe(h.createdBy);
  });

  test(tcTitle(c.initialDraft), tcDetails(c.initialDraft, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Initial Draft');
    await begin(testInfo, c.initialDraft, values);
    await create(rp, testInfo, c.initialDraft, values);

    const h = await rp.header();
    expect(h.status, 'status').toBe(TEXT.draft);
    expect(h.version, 'version').toBe(TEXT.version1);
    const versions = await rp.versions();
    expect(versions, 'exactly one version').toHaveLength(1);
    expect(versions[0]).toMatchObject({ number: 1, status: TEXT.draft, isDraft: true, viewing: true });
  });

  test(tcTitle(c.nothingPublished), tcDetails(c.nothingPublished, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Nothing Published');
    await begin(testInfo, c.nothingPublished, values);
    await create(rp, testInfo, c.nothingPublished, values);

    const h = await rp.header();
    expect(h.commands, 'no Edit (nothing published to copy)').not.toContain('Edit');
    expect(h.commands, 'no Unpublish').not.toContain('Unpublish');
    expect(h.commands, 'a draft without a query cannot be published yet').not.toContain('Publish Report');
    const d = await rp.details();
    expect(d.publishedDate, 'Published Date is empty').toBe('');
    const versions = await rp.versions();
    expect(versions.filter(v => v.status === 'Published'), 'no published version').toHaveLength(0);
  });

  test(tcTitle(c.defaultScope), tcDetails(c.defaultScope, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Default Scope');
    await begin(testInfo, c.defaultScope, values);
    await create(rp, testInfo, c.defaultScope, values);

    expect((await rp.header()).scope, 'header scope').toBe('Global');
    expect(await rp.scopes(), 'Supported Scopes panel').toEqual({ Global: true, Account: false, Project: false, User: false });
    await observe(testInfo, `Scope selection on creation is not offered by the sandbox. ${na.scopeSelection.description}`);
  });

  test(tcTitle(c.noQueryDefinition), tcDetails(c.noQueryDefinition, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('No Query');
    await begin(testInfo, c.noQueryDefinition, values);
    await create(rp, testInfo, c.noQueryDefinition, values);

    expect(await rp.parametersText(), 'no parameter definitions').toContain(TEXT.noParameters);
    expect(await rp.sqlQueryText(), 'the query is still to be defined').toContain('How do you want to define this query?');
    await expect(rp.builderLink, 'Query Builder is offered').toBeVisible();
    await expect(rp.aiButton, 'AI report builder is offered').toBeVisible();
    const entries = await rp.auditEntries();
    expect(A(entries, 'ReportQuerySourceTypeIDF'), 'no query source was written').toHaveLength(0);
  });

  test(tcTitle(c.persistedValues), tcDetails(c.persistedValues, MODULE), async ({ reportCreatePage: rp, page }, testInfo) => {
    const values = DATA.full('Persisted');
    await begin(testInfo, c.persistedValues, values);
    const rec = await create(rp, testInfo, c.persistedValues, values);

    await rp.openRecord(`/Report/Edit/${rec.id}`);
    await expect(rp.tabs).toBeVisible({ timeout: 60_000 });
    const d = await rp.details();
    expect(d.reportName).toBe(values.reportName);
    expect(d.description).toBe(values.description);
    expect(d.keywords).toBe(values.keywords);
    expect(page.url()).toContain(`/Report/Edit/${rec.id}`);
  });

  test(tcTitle(c.maxLengths), tcDetails(c.maxLengths, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const longName = DATA.longName();
    const longKeywords = DATA.longKeywords();
    await begin(testInfo, c.maxLengths, { ...longName, keywords: `${longKeywords.keywords.length} characters` });

    await test.step('200 character Report Name', async () => {
      expect(longName.reportName, 'test value').toHaveLength(LIMITS.name);
      await create(rp, testInfo, c.maxLengths, longName);
      expect((await rp.details()).reportName, 'stored in full').toBe(longName.reportName);
    });
    await test.step('1000 character Keywords', async () => {
      expect(longKeywords.keywords, 'test value').toHaveLength(LIMITS.keywords);
      await create(rp, testInfo, c.maxLengths, longKeywords);
      expect((await rp.details()).keywords, 'stored in full').toBe(longKeywords.keywords);
    });
  });

  // ================================================================== audit / permission
  test(tcTitle(c.auditCreated), tcDetails(c.auditCreated, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Audit');
    await begin(testInfo, c.auditCreated, values);
    await create(rp, testInfo, c.auditCreated, values);
    const h = await rp.header();

    const entries = await rp.auditEntries();
    expect(entries.length, 'the creation wrote audit rows').toBeGreaterThan(0);
    const one = field => { const rows = A(entries, field); expect(rows, `${field} audit row`).not.toHaveLength(0); return rows[0]; };
    expect(one('ReportName')).toMatchObject({ newValue: values.reportName, action: 'Added' });
    expect(one('Description')).toMatchObject({ newValue: values.description, action: 'Added' });
    expect(one('KeyWords')).toMatchObject({ newValue: values.keywords, action: 'Added' });
    expect(one('ReportTypeIDF')).toMatchObject({ newValue: TEXT.reportType, action: 'Added' });
    expect(one('OwnerPersonIDF')).toMatchObject({ newValue: h.createdBy, action: 'Added' });
    expect(one('VersionNumber')).toMatchObject({ newValue: '1', action: 'Added' });
    expect(one('ReportVersionStatusIDF')).toMatchObject({ newValue: TEXT.draft, action: 'Added' });
    expect(one('AllowGlobalScope')).toMatchObject({ newValue: 'True', action: 'Added' });
    expect(one('SettingScopeIDF')).toMatchObject({ newValue: 'Global', action: 'Added' });
    expect(one('DraftReportVersionIDF').newValue, 'the report references its draft version').toMatch(/v1/i);
    expect(A(entries, 'PublishedReportVersionIDF'), 'no published version reference').toHaveLength(0);
    await expect(rp.auditPane).toContainText(`changed by ${h.createdBy}`);
  });

  test(tcTitle(c.permissionPolicy), tcDetails(c.permissionPolicy, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Policy');
    await begin(testInfo, c.permissionPolicy, values);
    const rec = await create(rp, testInfo, c.permissionPolicy, values);

    const entries = await rp.auditEntries();
    const permissions = A(entries, 'PermissionIDF').map(e => e.newValue).sort();
    expect(permissions, 'owner View + edit (Update) permission').toEqual(['PERM.CORE.Report.Update', 'PERM.CORE.Report.View']);
    expect(A(entries, 'PermissionEffectIDF').map(e => e.newValue), 'both policies allow').toEqual(['Allow', 'Allow']);
    expect(A(entries, 'SubjectTypeIDF').map(e => e.newValue), 'granted to a user').toEqual(['User', 'User']);
    expect(A(entries, 'UserIDF').map(e => e.newValue), 'granted to the creating user').toEqual([expect.stringMatching(/@/), expect.stringMatching(/@/)]);
    expect(new Set(A(entries, 'UserIDF').map(e => e.newValue)).size, 'one user').toBe(1);
    expect(A(entries, 'TargetEntityRecordIDF').map(e => e.newValue), 'limited to this one report').toEqual([rec.id, rec.id]);
  });

  test(tcTitle(c.ownerCanOpen), tcDetails(c.ownerCanOpen, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Owner Opens');
    await begin(testInfo, c.ownerCanOpen, values);
    const rec = await create(rp, testInfo, c.ownerCanOpen, values);

    await rp.gotoCreate();   // leave the report, then open it again as a fresh page load
    await rp.openRecord(`/Report/Edit/${rec.id}`);
    await expect(rp.tabs, 'the owner sees the report').toBeVisible({ timeout: 60_000 });
    await expect(rp.errorFlash, 'no access error').toBeHidden();
    expect((await rp.details()).reportName).toBe(values.reportName);
    await expect(rp.reportName, 'the owner can edit: Report Name is editable').toBeEditable();
    await expect(rp.saveButton, 'the owner can save').toBeVisible();
  });

  // ================================================================== validation
  test(tcTitle(c.blankName), tcDetails(c.blankName, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    await begin(testInfo, c.blankName, { description: 'Description without a report name' });
    await rp.gotoCreate();
    const r = await rp.submit({ description: 'Description without a report name' });

    expect(r.created, 'no report is created').toBe(false);
    expect(r.message).toContain(TEXT.nameRequired);
    expect(rp.page.url(), 'still on the Create Report form').toMatch(/\/Report\/Create/i);
  });

  test(tcTitle(c.whitespaceName), tcDetails(c.whitespaceName, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    await begin(testInfo, c.whitespaceName, { reportName: '(spaces only)' });
    await rp.gotoCreate();
    const r = await rp.submit({ reportName: '     ' });

    expect(r.created, 'no report is created').toBe(false);
    expect(r.message).toMatch(/required/i);
    expect(rp.page.url(), 'still on the Create Report form').toMatch(/\/Report\/Create/i);
  });

  test(tcTitle(c.duplicateName), tcDetails(c.duplicateName, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Duplicate');
    await begin(testInfo, c.duplicateName, values);
    await create(rp, testInfo, c.duplicateName, values);

    const r = await rp.createReport({ reportName: values.reportName, description: 'second attempt' });
    expect(r.created, 'the duplicate is not created').toBe(false);
    expect(r.message).toContain(TEXT.duplicate);
    expect(rp.page.url(), 'still on the Create Report form').toMatch(/\/Report\/Create/i);
  });

  test(tcTitle(c.duplicateNameCase), tcDetails(c.duplicateNameCase, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Duplicate Case');
    await begin(testInfo, c.duplicateNameCase, values);
    await create(rp, testInfo, c.duplicateNameCase, values);

    const r = await rp.createReport({ reportName: values.reportName.toUpperCase() });
    expect(r.created, 'the name in another letter case is a duplicate').toBe(false);
    expect(r.message).toContain(TEXT.duplicate);
  });

  test(tcTitle(c.duplicateKeepsFirst), tcDetails(c.duplicateKeepsFirst, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    const values = DATA.full('Duplicate Intact');
    await begin(testInfo, c.duplicateKeepsFirst, values);
    const first = await create(rp, testInfo, c.duplicateKeepsFirst, values);

    const r = await rp.createReport({ reportName: values.reportName, description: 'must not overwrite', keywords: 'must-not-overwrite' });
    expect(r.created).toBe(false);

    await rp.openRecord(`/Report/Edit/${first.id}`);
    await expect(rp.tabs).toBeVisible({ timeout: 60_000 });
    const d = await rp.details();
    expect(d.description, 'description unchanged').toBe(values.description);
    expect(d.keywords, 'keywords unchanged').toBe(values.keywords);
    const versions = await rp.versions();
    expect(versions.map(v => `v${v.number} ${v.status}`), 'still one draft version').toEqual(['v1 Draft']);
  });

  test(tcTitle(c.maxNameLength), tcDetails(c.maxNameLength, MODULE), async ({ reportCreatePage: rp }, testInfo) => {
    await begin(testInfo, c.maxNameLength, { reportName: '201 x characters' });
    await rp.gotoCreate();
    await rp.reportName.fill('x'.repeat(LIMITS.name + 1));
    expect((await rp.reportName.inputValue()).length, 'the field stops at 200 characters').toBe(LIMITS.name);
  });

  // ================================================================== not automated
  for (const tc of Object.values(na)) {
    test.skip(tcTitle(tc), tcDetails(tc, MODULE), async () => { /* see the case description */ });
  }
});
