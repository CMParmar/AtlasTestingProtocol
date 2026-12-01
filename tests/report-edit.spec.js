const { test, expect } = require('../fixtures/fixtures');
const { MODULE, TEXT, SQL, ROWS, DATA, unique, reportEditCases: c, notAutomated: na } = require('../testData/reportEditData');
const { ReportEditPage } = require('../pages/report/reportEditPage');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Use case 62889 - View & Edit Report (module CORE - Reporting): /Report/Edit/{id}[?versionId=].
 *
 * 30 automated cases (TC_RPT_001 - TC_RPT_030) + 7 cases that are skipped with their reason (TC_RPT_031 - TC_RPT_037):
 *   view              header / version / tabs / Details, draft or published shown by default, read-only identity fields,
 *                     calculated scopes, version cards, previous (superseded) version (MF-1, MF-6, BR-5, BR-11, BR-12, BR-14, BR-15, BR-19)
 *   save              name / keywords / description, blank and duplicate name, audit, report key, ownership transfer,
 *                     description of a published version (MF-7, BR-3, BR-4, BR-6, BR-7, BR-10, BR-11, AF-4)
 *   drafts            Edit -> draft copy (from published / superseded), draft keeps the query, Query Builder save, published
 *                     version refused by the builder (MF-2, MF-3, BR-12, BR-13, BR-15)
 *   abandon           confirmation + Go Back, abandon, not offered for an only draft (MF-8, BR-21, BR-22)
 *   preview           unsaved builder preview, failing preview, Run Report on a draft / published version + History (MF-5, BR-17,
 *                     BR-18, AF-6)
 *   delete            confirmation + Go Back; the delete itself is opt-in (REPORT_ALLOW_DELETE=true) (MF-9)
 * Not automated: permissions BR-1 / BR-2 / BR-3 (need other users), supported scope editing (the sandbox calculates the scopes),
 * restore (no Restore command), PDF reports (cannot be created) and parameter pre-fill (needs parameter definitions).
 *
 * Every test builds its own report first (testData/reportEditData.js): "Playwright RPT <label> <MMDD-HHmmss>" through Create
 * Report, a query typed in the Query Builder, and the version history it needs (publish / Edit = new draft).
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1).
 * NO CLEANUP: every report stays in the sandbox and is listed in
 * reports/excel/view-edit-report/Atlas_ViewEditReport_<date>.xlsx.
 */

const allCases = Object.fromEntries(Object.values(c).map(tc => [tc.id, tc]));
const summary = ReportEditPage.summary;
const norm = s => s.replace(/\s+/g, ' ').trim().toLowerCase();

test.describe('Report - View & Edit Report (62889)', () => {
  // one worker, in file order (also when the whole suite runs with several workers)
  test.describe.configure({ mode: 'default', timeout: 600_000 });

  // confirmed app defects (cases with `defect` in the test data) are expected to fail
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, allCases));

  async function observe(testInfo, text) {
    testInfo.annotations.push({ type: 'Observed', description: text });
  }

  const historyText = s => (s.history.length
    ? s.history.map(a => (typeof a === 'string' ? a : `Edit v${a.draftFrom}`)).join(' > ')
    : 'draft only');

  /** One version-history action of the seed: 'publish' (the draft) | 'draft' (Edit) | { draftFrom: n } (Edit on version n). */
  async function applyHistory(rp, record, action) {
    await rp.openReport(record.id);
    if (action === 'publish') {
      const r = await rp.publishDisplayed();
      expect(r.message, `Setup: publish answered "${r.message}"`).toMatch(/published/i);
    } else {
      await rp.openCreateDraft(typeof action === 'object' ? action.draftFrom : undefined);
      expect(await rp.confirmCreateDraft(), 'Setup: draft created').toBe(TEXT.draftCreated);
    }
  }

  /**
   * Builds a test's report: Create Report -> query typed in the Query Builder -> version history. Logs it as created and
   * returns { id, url, name, cards }.
   */
  async function build(rp, testInfo, tc, s = tc.seed) {
    return test.step(`Build "${s.reportName}" - ${historyText(s)}`, async () => {
      const record = await rp.createReport(s);
      if (s.sql) {
        const [draft] = await rp.cards();
        const saved = await rp.defineQuery(record.id, draft.versionId, s.sql);
        expect(saved, 'Setup: query saved').toBe(TEXT.querySaved);
      }
      for (const action of s.history) await applyHistory(rp, record, action);
      const cards = await rp.reloadCards(record.id);
      const latest = cards[cards.length - 1];
      await recordCreated(testInfo, MODULE, tc, {
        reportName: s.reportName, description: s.description, keywords: s.keywords, setup: historyText(s),
        versionStatus: summary(cards), versionNumber: String(latest.number),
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

  /** Logs the stored values before / after the action under test (Excel "Updates" sheet). */
  async function logChange(testInfo, tc, record, before, after) {
    await recordUpdated(testInfo, MODULE, tc, before, after, record);
  }

  const versionOf = (cards, n) => cards.find(v => v.number === n);

  // ================================================================== MF-1 view
  test(tcTitle(c.view), tcDetails(c.view, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.view;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);

    await test.step('Header, attribution and tabs', async () => {
      const h = await rp.header();
      expect(h.title, 'title').toBe(tc.seed.reportName);
      expect(h.status, 'status').toBe(TEXT.draft);
      expect(h.version, 'version').toBe('Version 1');
      expect(h.createdBy, 'Created by').toMatch(/\S/);
      expect(h.createdOn, 'Created on').toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/);
      expect(h.scope, 'Scope').toBe('Global');
      expect(h.commands, 'a draft offers Publish Report').toContain('Publish Report');
      await expect(rp.tabs.locator('button.nav-link'), 'tabs').toHaveText(TEXT.tabs);
    });

    await test.step('Details values', async () => {
      const d = await rp.details();
      expect(d.reportName).toBe(tc.seed.reportName);
      expect(d.keywords).toBe(tc.seed.keywords);
      expect(d.description).toBe(tc.seed.description);
      expect(d.owner, 'a new report is owned by its creator').toBe((await rp.header()).createdBy);
    });
  });

  test(tcTitle(c.defaultDraft), tcDetails(c.defaultDraft, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.defaultDraft);
    await rp.openReport(rec.id);
    const h = await rp.header();
    expect(h.status, 'the draft is displayed by default').toBe(TEXT.draft);
    expect(h.version).toBe('Version 2');
    expect(h.commands).toContain('Publish Report');
    expect(summary(rec.cards)).toBe('v1 Published, v2 Draft');
  });

  test(tcTitle(c.defaultPublished), tcDetails(c.defaultPublished, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.defaultPublished);
    await rp.openReport(rec.id);
    const h = await rp.header();
    expect(h.status, 'the published version is displayed when there is no draft').toBe(TEXT.published);
    expect(h.version).toBe('Version 1');
    expect(h.commands, 'Edit and Unpublish are offered').toEqual(expect.arrayContaining(['Edit', 'Unpublish']));
    expect(h.commands, 'no Publish Report on a published version').not.toContain('Publish Report');
    expect(summary(rec.cards)).toBe('v1 Published');
  });

  test(tcTitle(c.identityReadOnly), tcDetails(c.identityReadOnly, MODULE), async ({ reportEditPage: rp, page }, testInfo) => {
    const rec = await start(rp, testInfo, c.identityReadOnly);
    await rp.openReport(rec.id);
    const d = await rp.details();
    expect(d.reportType, 'report type').toBe(TEXT.reportType);
    expect(d.querySource, 'the query source was set by the Query Builder').toBe(TEXT.queryBuilder);
    expect(d.publishedDate, 'Published Date is filled by the system').toMatch(/\d{4}-\d{2}-\d{2}/);
    for (const [label, field] of [['Report Type', rp.reportType], ['Query Source', rp.querySource], ['Published Date', rp.publishedDate], ['Unpublished Date', rp.supersededDate]]) {
      expect(await rp.isLocked(field), `${label} is read-only`).toBe(true);
    }
    await expect(page.locator('input[name*="VersionNumber" i], input[name*="ReportVersionStatus" i]:not([type="hidden"])'), 'version number / status are labels, not inputs').toHaveCount(0);
  });

  test(tcTitle(c.scopesCalculated), tcDetails(c.scopesCalculated, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.scopesCalculated);
    await rp.openReport(rec.id);
    const s = await rp.scopes();
    expect(s.flags.map(f => f.name), 'the four supported scopes').toEqual(TEXT.scopes);
    expect(Object.fromEntries(s.flags.map(f => [f.name, f.on])), 'only Global is on').toEqual({ Global: true, Account: false, Project: false, User: false });
    expect(s.controls, 'no control changes the scopes').toBe(0);
    await observe(testInfo, 'Supported scopes are calculated from the version scope parameters and cannot be edited (use case MF-4 / BR-9 expect a selection).');
  });

  test(tcTitle(c.versionsTab), tcDetails(c.versionsTab, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.versionsTab);
    const cards = await rp.reloadCards(rec.id);
    const [v1, v2] = cards;
    expect(summary(cards)).toBe('v1 Published, v2 Draft');
    expect(v2.viewing, 'the draft is being viewed').toBe(true);
    expect(v2.commands).toEqual(expect.arrayContaining(['Run Report', 'Publish']));
    expect(v1.viewing).toBe(false);
    expect(v1.commands, 'published card').toEqual(expect.arrayContaining(['View', 'Run Report', 'Unpublish']));
    expect(v1.commands, 'no Edit while a draft exists').not.toContain('Edit');
    expect(v1.meta, 'published by').toMatch(/^Published .* · \S/);
  });

  test(tcTitle(c.previousVersion), tcDetails(c.previousVersion, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.previousVersion);
    const v1 = versionOf(rec.cards, 1);
    expect(summary(rec.cards), 'v1 superseded by v2').toBe('v1 Unpublished, v2 Published');
    expect(v1.commands, 'Edit and Publish are offered on a superseded version').toEqual(expect.arrayContaining(['Edit', 'Publish']));

    await rp.openReport(rec.id, v1.versionId);
    const h = await rp.header();
    expect(h.status).toBe(TEXT.unpublished);
    expect(h.version).toBe('Version 1');
    expect(h.commands).toEqual(expect.arrayContaining(['Publish Report', 'Edit']));
    await rp.openTab('Details');
    expect(await rp.isLocked(rp.reportName), 'Report Name read-only on a superseded version').toBe(true);
    expect(await rp.isLocked(rp.description), 'Description read-only on a superseded version').toBe(true);
    expect((await rp.details()).supersededDate, 'Unpublished Date filled').toMatch(/\d{4}-\d{2}-\d{2}/);

    await rp.openBuilder(rec.id, v1.versionId);
    await expect(rp.flash, 'the Query Builder refuses a superseded version').toContainText(TEXT.builderDraftOnly);
    await observe(testInfo, 'Viewing a superseded version also makes the report header fields read-only.');
  });

  // ================================================================== MF-7 save report changes
  test(tcTitle(c.editHeader), tcDetails(c.editHeader, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.editHeader;
    const rec = await start(rp, testInfo, tc);
    const next = { reportName: DATA.edited.name('Edit Header'), keywords: DATA.edited.keywords, description: DATA.edited.description };
    await recordTestValues(testInfo, { 'New Report Name': next.reportName, 'New Keywords': next.keywords, 'New Description': next.description });
    await rp.openReport(rec.id);
    const before = await rp.details();
    await rp.fill(next);
    const r = await rp.submit();
    expect(r.success, `save answered "${r.message}"`).toBe(true);
    expect(r.message).toBe(TEXT.saved);

    await rp.openReport(rec.id);
    const after = await rp.details();
    expect(after.reportName, 'stored name').toBe(next.reportName);
    expect(after.keywords, 'stored keywords').toBe(next.keywords);
    expect(after.description, 'stored description').toBe(next.description);
    expect((await rp.header()).title, 'header shows the new name').toBe(next.reportName);
    await logChange(testInfo, tc, rec, { reportName: before.reportName, keywords: before.keywords, description: before.description }, next);
  });

  test(tcTitle(c.nameRequired), tcDetails(c.nameRequired, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.nameRequired;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.fill({ reportName: '' });
    const r = await rp.submit();
    expect(r.success).toBe(false);
    expect(r.message).toContain(TEXT.nameRequired);
    await rp.openReport(rec.id);
    expect((await rp.details()).reportName, 'stored name unchanged').toBe(tc.seed.reportName);
  });

  test(tcTitle(c.duplicateName), tcDetails(c.duplicateName, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.duplicateName;
    await applyAllureLabels(tc, MODULE);
    await recordTestValues(testInfo, { 'Report Name': tc.seed.reportName, 'Other Report Name': tc.other.reportName });
    const first = await build(rp, testInfo, tc, tc.seed);
    const second = await build(rp, testInfo, tc, tc.other);
    await rp.openReport(second.id);
    await rp.fill({ reportName: first.name });
    const r = await rp.submit();
    expect(r.success, `save answered "${r.message}"`).toBe(false);
    expect(r.message).toBe(TEXT.duplicate);
    await rp.openReport(second.id);
    expect((await rp.details()).reportName, 'the duplicate name is not stored').toBe(tc.other.reportName);
  });

  test(tcTitle(c.auditSave), tcDetails(c.auditSave, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.auditSave);
    await rp.openReport(rec.id);
    await rp.fill({ keywords: DATA.edited.keywords, description: DATA.edited.description });
    expect((await rp.submit()).success).toBe(true);
    await rp.openReport(rec.id);
    const audit = await rp.auditText();
    expect(audit, 'a change group with the user').toMatch(/Date: .* changed by \S/);
    expect(audit, 'Description row').toContain('Description');
    expect(audit, 'new description').toContain(DATA.edited.description);
    expect(audit, 'KeyWords row').toContain('KeyWords');
    expect(audit, 'new keywords').toContain(DATA.edited.keywords);
  });

  test(tcTitle(c.keySave), tcDetails(c.keySave, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.keySave;
    const rec = await start(rp, testInfo, tc);
    const key = `PWRPT${unique()}`;
    await recordTestValues(testInfo, { 'Report Key': key });
    await rp.openReport(rec.id);
    expect(await rp.isLocked(rp.reportKey), 'a null key is editable').toBe(false);
    await rp.fill({ reportKey: key });
    await rp.clickSave();
    const info = await rp.modalInfo(rp.keyModal);
    expect(info.title).toBe(TEXT.keyTitle);
    expect(info.body).toContain(TEXT.keyBody);
    await expect(rp.keyModal.locator('#modal-save-report-key-preview'), 'the confirmation previews the key').toHaveText(key);
    await rp.keyConfirm.click();
    await expect(rp.successFlash).toContainText(TEXT.saved, { timeout: 60_000 });

    await rp.openReport(rec.id);
    const d = await rp.details();
    expect(d.reportKey, 'stored key').toBe(key);
    expect(await rp.isLocked(rp.reportKey), 'a saved key is read-only').toBe(true);
  });

  test(tcTitle(c.keyGoBack), tcDetails(c.keyGoBack, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.keyGoBack);
    await rp.openReport(rec.id);
    await rp.fill({ reportKey: `PWRPT${unique()}` });
    await rp.clickSave();
    await rp.modalInfo(rp.keyModal);
    await rp.keyGoBack.click();
    await expect(rp.keyModal).toBeHidden({ timeout: 15_000 });
    await expect(rp.successFlash, 'nothing was saved').toBeHidden();

    await rp.openReport(rec.id);
    expect((await rp.details()).reportKey, 'no key stored').toBe('');
    expect(await rp.isLocked(rp.reportKey), 'the key is still editable').toBe(false);
  });

  test(tcTitle(c.transferOwner), tcDetails(c.transferOwner, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.transferOwner;
    const rec = await start(rp, testInfo, tc, { 'New Owner': DATA.transferOwner });
    await rp.openReport(rec.id);
    const before = await rp.details();
    await rp.selectOwner(DATA.transferOwner);
    const r = await rp.submit();
    expect(r.success, `save answered "${r.message}"`).toBe(true);

    await rp.openReport(rec.id);
    expect((await rp.details()).owner, 'stored owner').toBe(DATA.transferOwner);
    const audit = await rp.auditText();
    expect(audit, 'owner change audited').toContain('OwnerPersonIDF');
    expect(audit, 'previous owner').toContain(before.owner);
    expect(audit, 'new owner').toContain(DATA.transferOwner);
    expect(audit, 'the permission policy user follows the owner (BR-4)').toContain('UserIDF');
    await logChange(testInfo, tc, rec, { owner: before.owner }, { owner: DATA.transferOwner });
  });

  test(tcTitle(c.publishedDescription), tcDetails(c.publishedDescription, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.publishedDescription;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    expect((await rp.header()).status).toBe(TEXT.published);
    const before = await rp.details();
    await rp.fill({ description: DATA.edited.description });
    const r = await rp.submit();
    expect(r.success, `save answered "${r.message}"`).toBe(true);
    await rp.openReport(rec.id);
    expect((await rp.details()).description, 'stored description').toBe(DATA.edited.description);
    expect(summary(await rp.cards()), 'still one published version').toBe('v1 Published');
    await logChange(testInfo, tc, rec, { description: before.description }, { description: DATA.edited.description });
  });

  // ================================================================== MF-2 / MF-3 drafts
  test(tcTitle(c.draftGoBack), tcDetails(c.draftGoBack, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.draftGoBack);
    await rp.openReport(rec.id);
    const info = await rp.openCreateDraft();
    expect(info.title).toBe('Edit version 1?');
    expect(info.body).toMatch(TEXT.createDraftBody);
    expect(info.body).toContain('The published version will not be changed.');
    await rp.goBack(rp.createDraftModal);
    expect(summary(await rp.reloadCards(rec.id)), 'no draft created').toBe('v1 Published');
  });

  test(tcTitle(c.draftCreate), tcDetails(c.draftCreate, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.draftCreate;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.openCreateDraft();
    expect(await rp.confirmCreateDraft()).toBe(TEXT.draftCreated);
    const h = await rp.header();
    expect(h.status, 'the new draft is displayed').toBe(TEXT.draft);
    expect(h.version).toBe('Version 2');
    expect(h.commands).toContain('Publish Report');
    const cards = await rp.cards();
    expect(summary(cards)).toBe('v1 Published, v2 Draft');
    await recordUpdated(testInfo, MODULE, tc, { reportName: tc.seed.reportName, versions: 'v1 Published' }, { reportName: tc.seed.reportName, versions: summary(cards) }, rec);
  });

  test(tcTitle(c.draftFromSuperseded), tcDetails(c.draftFromSuperseded, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.draftFromSuperseded);
    expect(summary(rec.cards)).toBe('v1 Unpublished, v2 Published');
    await rp.openReport(rec.id);
    const info = await rp.openCreateDraft(1);
    expect(info.title, 'Edit on the superseded version 1').toBe('Edit version 1?');
    expect(await rp.confirmCreateDraft()).toBe(TEXT.draftCreated);
    const h = await rp.header();
    expect(h.version, 'max version + 1').toBe('Version 3');
    expect(h.status).toBe(TEXT.draft);
    expect(summary(await rp.cards())).toBe('v1 Unpublished, v2 Published, v3 Draft');
  });

  test(tcTitle(c.draftKeepsQuery), tcDetails(c.draftKeepsQuery, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.draftKeepsQuery);
    const draft = versionOf(rec.cards, 2);
    expect(draft.isDraft).toBe(true);
    await rp.openBuilder(rec.id, draft.versionId);
    await rp.waitForBuilder();
    expect(norm(await rp.builderSql()), 'the draft starts with the query of Version 1').toBe(norm(SQL.all));
  });

  test(tcTitle(c.builderSave), tcDetails(c.builderSave, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.builderSave;
    const rec = await start(rp, testInfo, tc, { 'New Query': SQL.two });
    const draft = versionOf(rec.cards, 1);
    await rp.openBuilder(rec.id, draft.versionId);
    await rp.setSql(SQL.two);
    expect(await rp.saveQuery()).toBe(TEXT.querySaved);
    expect((await rp.details()).querySource, 'Query Source set by the system').toBe(TEXT.queryBuilder);

    await rp.openBuilder(rec.id, draft.versionId);
    await rp.waitForBuilder();
    expect(await rp.builderSql(), 'stored query').toContain('<= 2');
    const p = await rp.preview();
    expect(p.error).toBe('');
    expect(p.rows, 'rows of the saved query').toBe(ROWS.two);
    await logChange(testInfo, tc, rec, { versions: SQL.all }, { versions: SQL.two });
  });

  test(tcTitle(c.builderPublishedRefused), tcDetails(c.builderPublishedRefused, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.builderPublishedRefused);
    await rp.openBuilder(rec.id, versionOf(rec.cards, 1).versionId);
    await expect(rp.tabs, 'back on the report page').toBeVisible({ timeout: 60_000 });
    await expect(rp.flash).toContainText(TEXT.builderDraftOnly);
    expect((await rp.header()).status).toBe(TEXT.published);
  });

  // ================================================================== MF-8 abandon draft
  test(tcTitle(c.abandonGoBack), tcDetails(c.abandonGoBack, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.abandonGoBack);
    await rp.openReport(rec.id);
    const info = await rp.openAbandon();
    expect(info.title).toBe(TEXT.abandonTitle);
    expect(info.body).toMatch(/This will permanently delete Draft v2\. v1 \(Published\) will remain unchanged\./);
    await rp.goBack(rp.abandonModal);
    expect(summary(await rp.reloadCards(rec.id)), 'the draft is kept').toBe('v1 Published, v2 Draft');
  });

  test(tcTitle(c.abandonConfirm), tcDetails(c.abandonConfirm, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.abandonConfirm;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.openAbandon();
    expect(await rp.confirmAbandon()).toBe(TEXT.draftAbandoned);
    const h = await rp.header();
    expect(h.status, 'the published version is displayed').toBe(TEXT.published);
    expect(h.version).toBe('Version 1');
    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'the draft record is gone').toBe('v1 Published');
    await recordUpdated(testInfo, MODULE, tc, { reportName: tc.seed.reportName, versions: 'v1 Published, v2 Draft' }, { reportName: tc.seed.reportName, versions: summary(cards) }, rec);
  });

  test(tcTitle(c.abandonOnlyDraft), tcDetails(c.abandonOnlyDraft, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.abandonOnlyDraft);
    await rp.openReport(rec.id);
    const items = await rp.actionItems();
    expect(items, 'Delete report is the only way out').toContain('Delete report');
    expect(items, 'a draft that is the only version cannot be abandoned').not.toContain('Abandon Draft');
  });

  // ================================================================== MF-5 preview
  test(tcTitle(c.previewBuilder), tcDetails(c.previewBuilder, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.previewBuilder, { 'Unsaved Query': SQL.two });
    const draft = versionOf(rec.cards, 1);
    await rp.openBuilder(rec.id, draft.versionId);
    await rp.setSql(SQL.two);
    const p = await rp.preview();
    expect(p.error).toBe('');
    expect(p.meta).toMatch(/2 row/);
    expect(p.rows, 'rows of the unsaved query').toBe(ROWS.two);
    expect(p.columns).toEqual(['ServiceStatusName']);

    // leaving without Save keeps the stored query
    await rp.openBuilder(rec.id, draft.versionId);
    await rp.waitForBuilder();
    expect(norm(await rp.builderSql()), 'the stored query is unchanged').toBe(norm(SQL.all));
  });

  test(tcTitle(c.previewFailed), tcDetails(c.previewFailed, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.previewFailed, { 'Failing Query': SQL.broken });
    await rp.openBuilder(rec.id, versionOf(rec.cards, 1).versionId);
    await rp.setSql(SQL.broken);
    const p = await rp.preview();
    expect(p.error).toContain(TEXT.previewFailed);
    expect(p.error, 'the SQL Server error is shown').toContain(TEXT.divideByZero);
    expect(p.rows).toBe(0);
  });

  test(tcTitle(c.runDraft), tcDetails(c.runDraft, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.runDraft);
    await rp.openReport(rec.id);
    const before = await rp.history();
    await rp.runVersion(1);
    const run = await rp.runResult();
    expect(run.error).toBe('');
    expect(run.note).toBe(`${ROWS.all} rows`);
    expect(run.rows).toBe(ROWS.all);

    await rp.openReport(rec.id);
    const after = await rp.history();
    expect(after.total, 'the run is audited').toBe(before.total + 1);
    expect(after.succeeded).toBe(before.succeeded + 1);
    expect(after.failed).toBe(before.failed);
    expect(after.runs, 'one history row per run').toBe(after.total);
  });

  test(tcTitle(c.runPublished), tcDetails(c.runPublished, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.runPublished);
    await rp.openReport(rec.id);
    await rp.runVersion(1);
    const run = await rp.runResult();
    expect(run.error).toBe('');
    expect(run.note).toBe(`${ROWS.all} rows`);
    await expect(rp.runBack, 'Back to Report').toBeVisible();
  });

  // ================================================================== MF-9 delete
  test(tcTitle(c.deleteGoBack), tcDetails(c.deleteGoBack, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    const tc = c.deleteGoBack;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    const info = await rp.openDelete();
    expect(info.title).toBe(TEXT.deleteTitle);
    await rp.goBack(rp.deleteModal);
    await rp.openReport(rec.id);
    expect((await rp.header()).title, 'the report is kept').toBe(tc.seed.reportName);
  });

  test(tcTitle(c.deleteReport), tcDetails(c.deleteReport, MODULE), async ({ reportEditPage: rp }, testInfo) => {
    test.skip(!DATA.allowDelete, 'Soft delete signs the user out in the sandbox: set REPORT_ALLOW_DELETE=true to run it');
    const rec = await start(rp, testInfo, c.deleteReport);
    await rp.openReport(rec.id);
    await rp.openDelete();
    const result = await rp.confirmDelete();
    expect(result.message, `the application answered at ${result.url}`).toContain(TEXT.reportDeleted);
  });

  // ================================================================== not automated
  for (const tc of Object.values(na)) {
    test.skip(tcTitle(tc), tcDetails(tc, MODULE), async () => { /* see the case description */ });
  }
});
