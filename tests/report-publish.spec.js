const { test, expect } = require('../fixtures/fixtures');
const { MODULE, TEXT, SQL, reportPublishCases: c, notAutomated: na } = require('../testData/reportPublishData');
const { ReportPublishPage } = require('../pages/report/reportPublishPage');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Use case 62909 - Publish Report Version (module CORE - Reporting): publish / unpublish on /Report/Edit/{id}[?versionId=].
 *
 * 22 automated cases (TC_RPP_001 - TC_RPP_022) + 5 cases that are skipped with their reason (TC_RPP_023 - TC_RPP_027):
 *   publish draft      confirmation + Go Back, first publish, supersedes the published version, no Publish on a published version,
 *                      no T-SQL refused (MF-1, MF-2, MF-4, MF-5, BR-2, BR-4 - BR-7, BR-14)
 *   publish superseded rollback confirmation + Go Back, rollback, rollback keeps the draft, publish again after unpublish
 *                      (MF-3, MF-5, BR-5, BR-6, BR-8)
 *   audit              publish / unpublish audited, publish executes no T-SQL (BR-18, BR-19)
 *   unpublish          confirmation + Go Back, unpublish, keeps the draft, not offered without a published version
 *                      (MF-6, MF-7, BR-9, BR-10, BR-11)
 *   scope parameters   optional / required combinations that publish, less specific parameter refused (parameter save and query save),
 *                      non-integer scope parameter refused (BR-16, AF-4, AF-6)
 * Not automated: permission BR-1 (needs another user), version of another report AF-1, PDF reports BR-15, multi-value scope parameter,
 * parameter synchronization D-3 (see the case descriptions).
 *
 * Every test builds its own report first (testData/reportPublishData.js): "Playwright RPP <label> <MMDD-HHmmss>" through Create Report,
 * a query typed in the Query Builder, optional scope parameters and the version history it needs (publish / Edit = new draft).
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1).
 * NO CLEANUP: every report stays in the sandbox and is listed in
 * reports/excel/publish-report-version/Atlas_PublishReportVersion_<date>.xlsx.
 */

const allCases = Object.fromEntries(Object.values(c).map(tc => [tc.id, tc]));
const summary = ReportPublishPage.summary;
const DATE = /\d{4}-\d{2}-\d{2}/;

test.describe('Report - Publish Report Version (62909)', () => {
  // one worker, in file order (also when the whole suite runs with several workers)
  test.describe.configure({ mode: 'default', timeout: 600_000 });

  // confirmed app defects (cases with `defect` in the test data) are expected to fail
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, allCases));

  async function observe(testInfo, text) {
    testInfo.annotations.push({ type: 'Observed', description: text });
  }

  const historyText = s => {
    const steps = s.history.length
      ? s.history.map(a => (typeof a === 'string' ? a : `Edit v${a.draftFrom}`)).join(' > ')
      : 'draft only';
    return s.required.length ? `${steps}; required: ${s.required.join(', ')}` : steps;
  };

  /** One version-history action of the seed: 'publish' (the draft) | 'draft' (Edit) | { draftFrom: n } (Edit on version n). */
  async function applyHistory(rp, record, action) {
    await rp.openReport(record.id);
    if (action === 'publish') {
      const r = await rp.publish();
      expect(r.message, `Setup: publish answered "${r.message}"`).toBe(TEXT.published_msg);
    } else {
      await rp.openCreateDraft(typeof action === 'object' ? action.draftFrom : undefined);
      expect(await rp.confirmCreateDraft(), 'Setup: draft created').toBe(TEXT.draftCreated);
    }
  }

  /**
   * Builds a test's report: Create Report -> query typed in the Query Builder -> scope parameters -> version history.
   * Logs it as created and returns { id, url, name, cards }.
   */
  async function build(rp, testInfo, tc, s = tc.seed) {
    return test.step(`Build "${s.reportName}" - ${historyText(s)}`, async () => {
      const record = await rp.createReport(s);
      if (s.sql) {
        const [draft] = await rp.cards();
        const saved = await rp.defineQuery(record.id, draft.versionId, s.sql);
        expect(saved, 'Setup: query saved').toBe(TEXT.querySaved);
      }
      if (s.required.length) {
        await rp.openReport(record.id);
        for (const param of s.required) {
          expect(await rp.setRequired(param, true), `Setup: ${param} required`).toBe(TEXT.saved);
        }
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

  /** Logs the version states before / after the action under test (Excel "Updates" sheet). */
  async function logVersions(testInfo, tc, record, before, after) {
    await recordUpdated(testInfo, MODULE, tc, { reportName: tc.seed.reportName, versions: before }, { reportName: tc.seed.reportName, versions: after }, record);
  }

  const versionOf = (cards, n) => cards.find(v => v.number === n);

  // ================================================================== MF-1 / MF-2 publish a draft
  test(tcTitle(c.publishConfirm), tcDetails(c.publishConfirm, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.publishConfirm);
    await rp.openReport(rec.id);
    expect((await rp.header()).commands, 'a draft offers Publish Report').toContain('Publish Report');
    const info = await rp.openPublish();
    expect(info.title).toBe(TEXT.publishTitle);
    expect(info.body).toBe(TEXT.publishBody);
    await rp.goBack(rp.publishDraftModal);
    expect(summary(await rp.reloadCards(rec.id)), 'nothing was published').toBe('v1 Draft');
    expect((await rp.header()).status).toBe(TEXT.draft);
  });

  test(tcTitle(c.publishFirst), tcDetails(c.publishFirst, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const tc = c.publishFirst;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    const r = await rp.publish();
    expect(r.message, 'publish confirmation').toBe(TEXT.published_msg);

    const h = await rp.header();
    expect(h.status, 'the version is Published').toBe(TEXT.published);
    expect(h.version).toBe('Version 1');
    expect(h.commands, 'Edit and Unpublish are offered').toEqual(expect.arrayContaining(['Edit', 'Unpublish']));
    expect(h.commands, 'the draft reference is cleared: no Publish Report').not.toContain('Publish Report');
    expect((await rp.details()).publishedDate, 'Published Date is set').toMatch(DATE);

    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'the report has a published version and no draft').toBe('v1 Published');
    expect(versionOf(cards, 1).isDraft).toBe(false);
    await logVersions(testInfo, tc, rec, 'v1 Draft', summary(cards));
  });

  test(tcTitle(c.publishSupersedes), tcDetails(c.publishSupersedes, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const tc = c.publishSupersedes;
    const rec = await start(rp, testInfo, tc);
    expect(summary(rec.cards)).toBe('v1 Published, v2 Draft');
    await rp.openReport(rec.id);
    expect((await rp.header()).version, 'the draft is displayed').toBe('Version 2');
    const r = await rp.publish();
    expect(r.message).toBe(TEXT.published_msg);

    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'v2 replaces v1; the draft is cleared').toBe('v1 Unpublished, v2 Published');
    expect(versionOf(cards, 1).meta, 'v1 shows when it was unpublished').toMatch(/Unpublished \d{1,2} \w+ \d{4}/);
    expect(versionOf(cards, 2).meta, 'v2 shows its publisher').toMatch(/^Published .* · \S/);
    const h = await rp.header();
    expect(h.status).toBe(TEXT.published);
    expect(h.version).toBe('Version 2');
    await logVersions(testInfo, tc, rec, 'v1 Published, v2 Draft', summary(cards));
  });

  test(tcTitle(c.publishedNotOffered), tcDetails(c.publishedNotOffered, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.publishedNotOffered);
    await rp.openReport(rec.id);
    const cmd = await rp.commands();
    expect(cmd.header, 'no Publish Report on the published version').not.toContain('Publish Report');
    expect(cmd.cards[1], 'no Publish on the published version card').not.toContain('Publish');
    expect(cmd.cards[1], 'Unpublish is offered instead').toContain('Unpublish');
    await expect(rp.headerPublish, 'no Publish button in the header').toHaveCount(0);
  });

  test(tcTitle(c.noQueryRefused), tcDetails(c.noQueryRefused, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.noQueryRefused);
    await rp.openReport(rec.id);
    const r = await rp.publish();
    expect(r.message, 'refusal reason').toBe(TEXT.queryRequired);
    expect(summary(await rp.reloadCards(rec.id)), 'the version stays a draft').toBe('v1 Draft');
    expect((await rp.header()).status).toBe(TEXT.draft);
  });

  // ================================================================== MF-3 publish a superseded version (rollback)
  test(tcTitle(c.rollbackConfirm), tcDetails(c.rollbackConfirm, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.rollbackConfirm);
    expect(summary(rec.cards)).toBe('v1 Unpublished, v2 Published');
    expect(versionOf(rec.cards, 1).commands, 'Publish is offered on a superseded version').toContain('Publish');
    await rp.openReport(rec.id);
    const info = await rp.openPublish(1);
    expect(info.title).toBe(TEXT.supersededTitle);
    expect(info.body).toBe(TEXT.supersededBody);
    await rp.goBack(rp.publishSupersededModal);
    expect(summary(await rp.reloadCards(rec.id)), 'nothing changed').toBe('v1 Unpublished, v2 Published');
  });

  test(tcTitle(c.rollbackPublish), tcDetails(c.rollbackPublish, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const tc = c.rollbackPublish;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    await rp.openPublish(1);
    const r = await rp.confirmPublish();
    expect(r.message).toBe(TEXT.published_msg);

    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'v1 is published again, v2 is superseded').toBe('v1 Published, v2 Unpublished');
    expect(versionOf(cards, 1).meta, 'v1 shows its publisher').toMatch(/^Published .* · \S/);
    expect(versionOf(cards, 2).meta, 'v2 shows when it was unpublished').toMatch(/Unpublished \d{1,2} \w+ \d{4}/);

    await rp.openReport(rec.id, versionOf(cards, 1).versionId);
    const d = await rp.details();
    expect(d.publishedDate, 'Published Date is set').toMatch(DATE);
    expect(d.supersededDate, 'Unpublished Date of v1 is not cleared').toMatch(DATE);
    await logVersions(testInfo, tc, rec, 'v1 Unpublished, v2 Published', summary(cards));
  });

  test(tcTitle(c.rollbackKeepsDraft), tcDetails(c.rollbackKeepsDraft, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const tc = c.rollbackKeepsDraft;
    const rec = await start(rp, testInfo, tc);
    expect(summary(rec.cards)).toBe('v1 Unpublished, v2 Published, v3 Draft');
    await rp.openReport(rec.id);
    const r = await rp.publish(1);
    expect(r.message).toBe(TEXT.published_msg);

    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'the existing draft is unchanged').toBe('v1 Published, v2 Unpublished, v3 Draft');
    expect(versionOf(cards, 3).isDraft).toBe(true);
    await logVersions(testInfo, tc, rec, 'v1 Unpublished, v2 Published, v3 Draft', summary(cards));
  });

  test(tcTitle(c.republishAfterUnpublish), tcDetails(c.republishAfterUnpublish, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const tc = c.republishAfterUnpublish;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    expect(await rp.unpublish(), 'unpublish').toBe(TEXT.unpublished_msg);
    expect((await rp.header()).commands, 'the report has no published version').toContain('Publish Report');

    const info = await rp.openPublish();
    expect(info.title, 'an unpublished version is a superseded version').toBe(TEXT.supersededTitle);
    const r = await rp.confirmPublish();
    expect(r.message).toBe(TEXT.published_msg);
    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'published again').toBe('v1 Published');
    expect((await rp.header()).status).toBe(TEXT.published);
    await logVersions(testInfo, tc, rec, 'v1 Unpublished', summary(cards));
  });

  // ================================================================== BR-18 / BR-19 audit
  test(tcTitle(c.publishAudit), tcDetails(c.publishAudit, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.publishAudit);
    await rp.openReport(rec.id);
    expect((await rp.publish()).message).toBe(TEXT.published_msg);
    await rp.openReport(rec.id);
    const audit = await rp.auditText();
    expect(audit, 'an audit group with the user and the date').toMatch(/Date: .* changed by \S/);
    expect(audit, 'the publish changed the version status or the report version reference').toMatch(/PublishedAtUtc|PublishedReportVersionIDF|ReportVersionStatusIDF/);
    await observe(testInfo, `Audit text: ${audit.slice(0, 400)}`);
  });

  test(tcTitle(c.publishNoExecution), tcDetails(c.publishNoExecution, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.publishNoExecution);
    await rp.openReport(rec.id);
    const before = await rp.history();
    expect((await rp.publish()).message).toBe(TEXT.published_msg);
    await rp.openReport(rec.id);
    const after = await rp.history();
    expect(after.total, 'publishing executes no T-SQL: no run is recorded').toBe(before.total);
    expect(after.runs).toBe(before.runs);
  });

  // ================================================================== MF-6 / MF-7 unpublish
  test(tcTitle(c.unpublishConfirm), tcDetails(c.unpublishConfirm, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.unpublishConfirm);
    await rp.openReport(rec.id);
    const info = await rp.openUnpublish();
    expect(info.title).toBe(TEXT.unpublishTitle);
    expect(info.body).toBe(TEXT.unpublishBody);
    await rp.goBack(rp.unpublishModal);
    expect(summary(await rp.reloadCards(rec.id)), 'still published').toBe('v1 Published');
    expect((await rp.header()).status).toBe(TEXT.published);
  });

  test(tcTitle(c.unpublishConfirmed), tcDetails(c.unpublishConfirmed, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const tc = c.unpublishConfirmed;
    const rec = await start(rp, testInfo, tc);
    await rp.openReport(rec.id);
    expect(await rp.unpublish(), 'unpublish confirmation').toBe(TEXT.unpublished_msg);

    const h = await rp.header();
    expect(h.status, 'the version is superseded').toBe(TEXT.unpublished);
    expect(h.commands, 'Publish Report and Edit are offered').toEqual(expect.arrayContaining(['Publish Report', 'Edit']));
    expect(h.commands, 'no Unpublish any more').not.toContain('Unpublish');
    expect((await rp.details()).supersededDate, 'Unpublished Date is set').toMatch(DATE);

    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'no draft is created and no version is published').toBe('v1 Unpublished');
    expect(versionOf(cards, 1).isDraft, 'the version is not converted to a draft').toBe(false);
    await logVersions(testInfo, tc, rec, 'v1 Published', summary(cards));
  });

  test(tcTitle(c.unpublishKeepsDraft), tcDetails(c.unpublishKeepsDraft, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const tc = c.unpublishKeepsDraft;
    const rec = await start(rp, testInfo, tc);
    expect(summary(rec.cards)).toBe('v1 Published, v2 Draft');
    await rp.openReport(rec.id);
    expect(await rp.unpublish(1), 'unpublish from the published version card').toBe(TEXT.unpublished_msg);

    const cards = await rp.reloadCards(rec.id);
    expect(summary(cards), 'the draft is unchanged').toBe('v1 Unpublished, v2 Draft');
    expect(versionOf(cards, 2).isDraft).toBe(true);
    await logVersions(testInfo, tc, rec, 'v1 Published, v2 Draft', summary(cards));
  });

  test(tcTitle(c.unpublishNotOffered), tcDetails(c.unpublishNotOffered, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.unpublishNotOffered);
    await rp.openReport(rec.id);
    const cmd = await rp.commands();
    expect(cmd.header, 'no Unpublish in the header').not.toContain('Unpublish');
    expect(cmd.cards[1], 'no Unpublish on the version card').not.toContain('Unpublish');
    await expect(rp.headerUnpublish).toHaveCount(0);
  });

  test(tcTitle(c.unpublishAudit), tcDetails(c.unpublishAudit, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.unpublishAudit);
    await rp.openReport(rec.id);
    expect(await rp.unpublish()).toBe(TEXT.unpublished_msg);
    await rp.openReport(rec.id);
    const audit = await rp.auditText();
    expect(audit, 'an audit group with the user and the date').toMatch(/Date: .* changed by \S/);
    expect(audit, 'the unpublish changed the version status or the report version reference').toMatch(/SupersededAtUtc|PublishedReportVersionIDF|ReportVersionStatusIDF/);
    await observe(testInfo, `Audit text: ${audit.slice(0, 400)}`);
  });

  // ================================================================== BR-16 scope parameters
  test(tcTitle(c.scopeOptional), tcDetails(c.scopeOptional, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.scopeOptional);
    await rp.openReport(rec.id);
    expect(await rp.parameters(), 'the parameters come from the T-SQL').toEqual([
      { name: 'ScopeAccountID', required: false }, { name: 'ScopeProjectID', required: false }]);
    expect((await rp.publish()).message).toBe(TEXT.published_msg);
    await rp.openReport(rec.id);
    const scope = await rp.scope();
    expect(scope, 'supported scopes derived from the scope parameters').toBe('Global, Account, Project');
    expect((await rp.header()).status).toBe(TEXT.published);
  });

  test(tcTitle(c.scopeAccountRequired), tcDetails(c.scopeAccountRequired, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.scopeAccountRequired);
    await rp.openReport(rec.id);
    expect((await rp.parameters()).find(p => p.name === 'ScopeAccountID').required, 'ScopeAccountID is required').toBe(true);
    expect((await rp.publish()).message).toBe(TEXT.published_msg);
    await rp.openReport(rec.id);
    expect((await rp.header()).status).toBe(TEXT.published);
    await observe(testInfo, `Scope shown after publish: ${await rp.scope()}`);
  });

  test(tcTitle(c.scopeProjectRequired), tcDetails(c.scopeProjectRequired, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.scopeProjectRequired);
    await rp.openReport(rec.id);
    expect((await rp.parameters()).find(p => p.name === 'ScopeProjectID').required, 'ScopeProjectID is required').toBe(true);
    expect((await rp.publish()).message).toBe(TEXT.published_msg);
    await rp.openReport(rec.id);
    expect((await rp.header()).status).toBe(TEXT.published);
    await observe(testInfo, `Scope shown after publish: ${await rp.scope()}`);
  });

  test(tcTitle(c.scopeLessSpecificParameter), tcDetails(c.scopeLessSpecificParameter, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.scopeLessSpecificParameter);
    await rp.openReport(rec.id);
    const message = await rp.setRequired('ScopeProjectID', true);
    expect(message, 'refusal names the required and the less specific parameter').toBe(TEXT.lessSpecific('ScopeProjectID', 'Account', 'ScopeAccountID'));

    await rp.openReport(rec.id);
    expect(await rp.parameters(), 'nothing was stored').toEqual([
      { name: 'ScopeAccountID', required: false }, { name: 'ScopeProjectID', required: false }]);
    await observe(testInfo, 'The sandbox refuses the combination when the parameter is saved ("This query cannot be saved. ..."), so the version never reaches Publish (use case AF-4: "This report version cannot be published").');
  });

  test(tcTitle(c.scopeLessSpecificQuery), tcDetails(c.scopeLessSpecificQuery, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.scopeLessSpecificQuery);
    const draft = versionOf(rec.cards, 1);
    const message = await rp.defineQueryExpectingRefusal(rec.id, draft.versionId, SQL.accountProject);
    expect(message, 'refusal names the required and the less specific parameter').toBe(TEXT.lessSpecific('ScopeProjectID', 'Account', 'ScopeAccountID'));

    await rp.openReport(rec.id);
    expect(await rp.parameters(), 'the stored query keeps its single parameter').toEqual([{ name: 'ScopeProjectID', required: true }]);
    expect(summary(await rp.cards())).toBe('v1 Draft');
  });

  test(tcTitle(c.scopeTypeInvalid), tcDetails(c.scopeTypeInvalid, MODULE), async ({ reportPublishPage: rp }, testInfo) => {
    const rec = await start(rp, testInfo, c.scopeTypeInvalid, { 'Invalid Query': SQL.textScope });
    const draft = versionOf(rec.cards, 1);
    const message = await rp.defineQueryExpectingRefusal(rec.id, draft.versionId, SQL.textScope);
    expect(message, 'refusal names the parameter').toBe(TEXT.scopeType('ScopeAccountID'));

    await rp.openReport(rec.id);
    expect(await rp.parameters(), 'no parameter is stored for the invalid query').toEqual([]);
    expect(summary(await rp.cards()), 'the version is still a draft').toBe('v1 Draft');
    await observe(testInfo, 'The sandbox refuses the data type when the query is saved ("This query cannot be saved. ..."), so the version never reaches Publish (use case AF-6: "This report version cannot be published").');
  });

  // ================================================================== not automated
  for (const tc of Object.values(na)) {
    test.skip(tcTitle(tc), tcDetails(tc, MODULE), async () => { /* see the case description */ });
  }
});
