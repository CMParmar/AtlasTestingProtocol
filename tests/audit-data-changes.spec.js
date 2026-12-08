const { test, expect } = require('../fixtures/fixtures');
const { MODULE, ACTION, HEADER_RE, EXCLUDED_FIELDS, neg, cases: c, personSeed, companySeed } = require('../testData/auditDataChangesData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated } = require('../utils/testCase');

/**
 * 62456 CORE.Audit Data Changes (docs/62456 Audit Data Changes UC.md).
 * The use case is the shared backend mechanism that writes CORE.ActivityLog (one row per request) and CORE.AuditEntry (one row per
 * changed field). The sandbox exposes the result in the Audit tab of a record, so each test makes a real change on a Person (or
 * Company) and reads the Audit tab: one group = one ActivityLog, one row = one AuditEntry.
 * Every test creates its own record (keyword "Playwright" + run tag); records are not deleted.
 *
 * Not automated (no UI / API shows it, or it needs a second user or an injected failure):
 *   - MF-7 / TC-8: the business operation succeeding while the audit write fails + the silent alert to support (needs a forced audit failure).
 *   - MF-4 / CORE-4 / AF-3: redaction rules (AuditRedactionRule: mask, hash, truncate) - no Person / Company field is configured for redaction
 *     in the sandbox and the rules cannot be edited from the UI.
 *   - AF-1 / TC-5 / TC-6 as a configured case (an AuditExclusionTable row): the exclusion tables cannot be edited from the UI;
 *     TC_ADC_016 only proves the technical columns are not audited.
 *   - AF-4 / TC-7: null PersonIDF for background jobs, imports, webhooks (non-user processes) and ActivityLog.ActorTypeIDF (v2.0, DLV 62609)
 *     - neither the SignInLog link nor the actor type is shown on the Audit tab.
 *   - Bulk / batch updates (AF-2 with several records) - no bulk screen on Person / Company.
 *   - The audit of the Deleted action (hard delete) - no entity offers it; SoftDelete / Restore are covered.
 */

const shot = async (page, testInfo, name) => testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
let counter = 0;
/** Unique suffix per seeded record inside the run. */
const next = () => `${Date.now().toString().slice(-6)}${++counter}`;

/** Creates the Person this test works on; returns { s (seed), record }. */
async function seedPerson(p, testInfo, tcase) {
  return test.step('Seed: add the Person to work on', async () => {
    const s = personSeed(next());
    const record = await p.record.seed('Person', s);
    await recordCreated(testInfo, 'Person', tcase, s, record);
    return { s, record };
  });
}

/** Opens the Person and changes + saves `values` (keys: firstName, middleName, lastName, handle, email). */
async function changePerson(p, id, values) {
  await p.record.gotoEdit('Person', id);
  await p.updatePerson(values);
}

const byField = (rows, field) => rows.find(r => r.field === field);

test.describe('Audit Data Changes (62456)', () => {
  test.beforeEach(async ({}, testInfo) => {
    knownDefectFor(testInfo, c); // confirmed app deviations (cases with `defect`) are expected to fail
  });

  // ================= MF-2 / MF-5: insert =================

  test(tcTitle(c.insertGroup), tcDetails(c.insertGroup, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.insertGroup, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.insertGroup);
    await recordTestValues(testInfo, s);
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    await shot(page, testInfo, 'insert-group');
    expect(groups, 'one ActivityLog for the add request').toHaveLength(1);
    expect(groups[0].rows.length, 'AuditEntry rows of the add').toBeGreaterThan(0);
  });

  test(tcTitle(c.insertAdded), tcDetails(c.insertAdded, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.insertAdded, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.insertAdded);
    await p.openRecordAudit('Person', record.id);
    const [group] = await p.groups();
    await shot(page, testInfo, 'insert-added');
    for (const r of group.rows) {
      expect(r.action, `${r.field}: action`).toBe(ACTION.added);
      expect(r.oldValue, `${r.field}: no old value on insert`).toBe('');
    }
    expect(byField(group.rows, 'FirstName'), 'FirstName').toMatchObject({ newValue: s.firstName });
    expect(byField(group.rows, 'MiddleName'), 'MiddleName').toMatchObject({ newValue: s.middleName });
    expect(byField(group.rows, 'LastName'), 'LastName').toMatchObject({ newValue: s.lastName });
    expect(byField(group.rows, 'Handle'), 'Handle').toMatchObject({ newValue: s.handle });
    expect(byField(group.rows, 'PrimaryEmail'), 'PrimaryEmail').toMatchObject({ newValue: s.email });
  });

  test(tcTitle(c.oneRowPerField), tcDetails(c.oneRowPerField, MODULE), async ({ auditDataChangesPage: p }, testInfo) => {
    await applyAllureLabels(c.oneRowPerField, MODULE);
    const { record } = await seedPerson(p, testInfo, c.oneRowPerField);
    await p.openRecordAudit('Person', record.id);
    const [group] = await p.groups();
    const fields = group.rows.map(r => r.field);
    await recordTestValues(testInfo, { 'Audited fields': fields.length });
    expect(new Set(fields).size, `each field audited once: ${fields.join(', ')}`).toBe(fields.length);
  });

  test(tcTitle(c.header), tcDetails(c.header, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.header, MODULE);
    const { record } = await seedPerson(p, testInfo, c.header);
    await p.openRecordAudit('Person', record.id);
    const [group] = await p.groups();
    const today = await p.todayAsShown();
    await recordTestValues(testInfo, { 'Audit header': group.header });
    await shot(page, testInfo, 'header');
    expect(group.header, 'header format').toMatch(HEADER_RE);
    expect(group.date, 'change made today').toContain(today);
    expect(group.user.length, 'user named').toBeGreaterThan(0);
  });

  // ================= MF-5 / TC-1: update =================

  test(tcTitle(c.updateOldNew), tcDetails(c.updateOldNew, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.updateOldNew, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.updateOldNew);
    const edited = `${s.lastName}-Edited`;
    await recordTestValues(testInfo, { lastName: edited });
    await changePerson(p, record.id, { lastName: edited });
    await recordUpdated(testInfo, 'Person', c.updateOldNew, s, { ...s, lastName: edited }, { url: page.url(), id: record.id });
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    await shot(page, testInfo, 'update-old-new');
    expect(groups, 'add + update').toHaveLength(2);
    expect(byField(groups[0].rows, 'LastName'), 'LastName: old -> new').toMatchObject({ oldValue: s.lastName, newValue: edited, action: ACTION.updated });
  });

  test(tcTitle(c.updateMultiField), tcDetails(c.updateMultiField, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.updateMultiField, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.updateMultiField);
    const edit = { firstName: 'Audra', middleName: 'Zane', lastName: `${s.lastName}M` };
    await recordTestValues(testInfo, edit);
    await changePerson(p, record.id, edit);
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    await shot(page, testInfo, 'update-multi');
    expect(groups, 'one new ActivityLog for the save').toHaveLength(2);
    expect(byField(groups[0].rows, 'FirstName')).toMatchObject({ oldValue: s.firstName, newValue: edit.firstName, action: ACTION.updated });
    expect(byField(groups[0].rows, 'MiddleName')).toMatchObject({ oldValue: s.middleName, newValue: edit.middleName, action: ACTION.updated });
    expect(byField(groups[0].rows, 'LastName')).toMatchObject({ oldValue: s.lastName, newValue: edit.lastName, action: ACTION.updated });
  });

  test(tcTitle(c.updateOnlyChanged), tcDetails(c.updateOnlyChanged, MODULE), async ({ auditDataChangesPage: p }, testInfo) => {
    await applyAllureLabels(c.updateOnlyChanged, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.updateOnlyChanged);
    await changePerson(p, record.id, { lastName: `${s.lastName}O` });
    await p.openRecordAudit('Person', record.id);
    const [latest] = await p.groups();
    const fields = latest.rows.map(r => r.field);
    await recordTestValues(testInfo, { 'Audited in the update': fields.join(', ') });
    expect(fields, 'the changed field is audited').toContain('LastName');
    for (const f of ['Handle', 'PrimaryEmail', 'MiddleName']) expect(fields, `${f} did not change`).not.toContain(f);
  });

  test(tcTitle(c.derivedField), tcDetails(c.derivedField, MODULE), async ({ auditDataChangesPage: p }, testInfo) => {
    await applyAllureLabels(c.derivedField, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.derivedField);
    await changePerson(p, record.id, { firstName: 'Audra' });
    await p.openRecordAudit('Person', record.id);
    const [latest] = await p.groups();
    await recordTestValues(testInfo, { 'Display name row': JSON.stringify(byField(latest.rows, 'DisplayName') || null) });
    expect(byField(latest.rows, 'FirstName'), 'FirstName').toMatchObject({ oldValue: s.firstName, newValue: 'Audra', action: ACTION.updated });
    const display = byField(latest.rows, 'DisplayName');
    expect(display, 'DisplayName recalculated and audited in the same request').toBeTruthy();
    expect(display.oldValue.toLowerCase(), 'old display name').toContain(s.firstName.toLowerCase());
    expect(display.newValue.toLowerCase(), 'new display name').toContain('audra');
  });

  test(tcTitle(c.separateSaves), tcDetails(c.separateSaves, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.separateSaves, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.separateSaves);
    const first = `${s.lastName}A`;
    const second = `${s.lastName}B`;
    await changePerson(p, record.id, { lastName: first });
    await changePerson(p, record.id, { lastName: second });
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    await recordTestValues(testInfo, { 'Groups': groups.map(g => g.date).join(' | ') });
    await shot(page, testInfo, 'separate-saves');
    expect(groups, 'add + two saves').toHaveLength(3);
    expect(byField(groups[0].rows, 'LastName'), 'newest group = second save').toMatchObject({ oldValue: first, newValue: second });
    expect(byField(groups[1].rows, 'LastName'), 'middle group = first save').toMatchObject({ oldValue: s.lastName, newValue: first });
    expect(groups[2].rows.every(r => r.action === ACTION.added), 'oldest group = add').toBe(true);
    const times = groups.map(g => Date.parse(g.date));
    expect(times[0], 'newest first').toBeGreaterThanOrEqual(times[1]);
    expect(times[1], 'newest first').toBeGreaterThanOrEqual(times[2]);
  });

  // ================= TC-2: SoftDelete / Restore =================

  test(tcTitle(c.archiveSoftDelete), tcDetails(c.archiveSoftDelete, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.archiveSoftDelete, MODULE);
    const { record } = await seedPerson(p, testInfo, c.archiveSoftDelete);
    await p.record.gotoEdit('Person', record.id);
    await p.archive();
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    await shot(page, testInfo, 'archive-softdelete');
    expect(groups, 'add + archive').toHaveLength(2);
    expect(groups[0].rows, 'the archive writes one entry').toHaveLength(1);
    expect(groups[0].rows[0], 'SoftDelete entry').toMatchObject({ field: 'ArchivedAtUtc', oldValue: '', action: ACTION.softDelete });
    expect(groups[0].rows[0].newValue, 'archive timestamp').toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  test(tcTitle(c.restoreAudited), tcDetails(c.restoreAudited, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.restoreAudited, MODULE);
    const { record } = await seedPerson(p, testInfo, c.restoreAudited);
    await p.record.gotoEdit('Person', record.id);
    await p.archive();
    await p.restore();
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    await shot(page, testInfo, 'restore');
    expect(groups, 'add + archive + restore').toHaveLength(3);
    expect(groups[0].rows[0], 'Restore entry').toMatchObject({ field: 'ArchivedAtUtc', newValue: '', action: ACTION.restore });
    expect(groups[0].rows[0].oldValue, 'old value = the archive timestamp').toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  test(tcTitle(c.lifecycleOrder), tcDetails(c.lifecycleOrder, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.lifecycleOrder, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.lifecycleOrder);
    await changePerson(p, record.id, { lastName: `${s.lastName}L` });
    await p.archive();
    await p.restore();
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    const actions = groups.map(g => [...new Set(g.rows.map(r => r.action))].join('+'));
    await recordTestValues(testInfo, { 'Group actions (newest first)': actions.join(' > ') });
    await shot(page, testInfo, 'lifecycle');
    expect(actions).toEqual([ACTION.restore, ACTION.softDelete, ACTION.updated, ACTION.added]);
  });

  // ================= other entity =================

  test(tcTitle(c.companyUpdate), tcDetails(c.companyUpdate, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.companyUpdate, MODULE);
    const s = companySeed(next());
    const record = await test.step('Seed: add the Company', () => p.record.seed('Company', s));
    await recordCreated(testInfo, 'Company', c.companyUpdate, s, record);
    const edited = `${s.legalName} Holdings`;
    await recordTestValues(testInfo, { legalName: edited });
    await p.record.gotoEdit('Company', record.id);
    await p.record.typeInto(p.company.legalName, edited);
    await p.record.save('Company');
    await p.openRecordAudit('Company', record.id);
    const groups = await p.groups();
    await shot(page, testInfo, 'company-update');
    expect(groups.length, 'add + update').toBeGreaterThanOrEqual(2);
    expect(byField(groups[0].rows, 'LegalName'), 'LegalName: old -> new').toMatchObject({ oldValue: s.legalName, newValue: edited, action: ACTION.updated });
    expect(groups[0].header).toMatch(HEADER_RE);
  });

  // ================= nothing written =================

  test(tcTitle(c.viewNoAudit), tcDetails(c.viewNoAudit, MODULE), async ({ auditDataChangesPage: p }, testInfo) => {
    await applyAllureLabels(c.viewNoAudit, MODULE);
    const { record } = await seedPerson(p, testInfo, c.viewNoAudit);
    await p.openRecordAudit('Person', record.id);
    const before = await p.groupCount();
    await p.openRecordAudit('Person', record.id);
    await p.openRecordAudit('Person', record.id);
    const after = await p.groupCount();
    await recordTestValues(testInfo, { 'Groups before': before, 'Groups after': after });
    expect(after, 'viewing is not audited').toBe(before);
  });

  test(tcTitle(c.invalidSaveNoAudit), tcDetails(c.invalidSaveNoAudit, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.invalidSaveNoAudit, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.invalidSaveNoAudit);
    const bad = `${s.email.split('@')[0]}.example.com`;
    await recordTestValues(testInfo, { email: bad });
    await p.record.gotoEdit('Person', record.id);
    await p.tryUpdatePersonEmail(bad, neg.invalidEmail.message);
    await shot(page, testInfo, 'invalid-save');
    await expect(p.record.validationMessage(neg.invalidEmail.message), 'save refused').toBeVisible();
    await p.openRecordAudit('Person', record.id);
    const groups = await p.groups();
    expect(groups, 'only the add is audited').toHaveLength(1);
    expect(groups[0].rows.every(r => r.action === ACTION.added)).toBe(true);
  });

  // ================= exclusion =================

  test(tcTitle(c.excludedFields), tcDetails(c.excludedFields, MODULE), async ({ auditDataChangesPage: p }, testInfo) => {
    await applyAllureLabels(c.excludedFields, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.excludedFields);
    await changePerson(p, record.id, { lastName: `${s.lastName}E` });
    await p.openRecordAudit('Person', record.id);
    const fields = (await p.groups()).flatMap(g => g.rows.map(r => r.field));
    await recordTestValues(testInfo, { 'Audited fields': [...new Set(fields)].join(', ') });
    for (const f of EXCLUDED_FIELDS) expect(fields, `${f} is excluded`).not.toContain(f);
  });

  // ================= presentation =================

  test(tcTitle(c.pagedRows), tcDetails(c.pagedRows, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.pagedRows, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.pagedRows);
    await p.openRecordAudit('Person', record.id);
    const firstPage = await p.pageRows(0);
    await shot(page, testInfo, 'paged-rows');
    expect(firstPage, 'first page holds 10 rows').toHaveLength(10);
    expect(await p.rowsPerPageOptions(0), 'Rows per page').toEqual(['10', '25', '50', '100']);
    await expect(p.nextPage(0), 'Next page offered').toBeVisible();
    await p.nextPage(0).click();
    const secondPage = await p.pageRows(0);
    expect(secondPage.length, 'rest on the second page').toBeGreaterThan(0);
    const all = [...firstPage, ...secondPage];
    expect(byField(all, 'PrimaryEmail'), 'PrimaryEmail among the audited fields').toMatchObject({ newValue: s.email, action: ACTION.added });
  });

  test(tcTitle(c.sortByField), tcDetails(c.sortByField, MODULE), async ({ auditDataChangesPage: p }, testInfo) => {
    await applyAllureLabels(c.sortByField, MODULE);
    const { s, record } = await seedPerson(p, testInfo, c.sortByField);
    await changePerson(p, record.id, { firstName: 'Audra', lastName: `${s.lastName}S` });
    await p.openRecordAudit('Person', record.id);
    const ascending = await p.fieldOrder(0);
    expect(ascending.length, 'a group with several rows').toBeGreaterThan(1);
    expect(await p.fieldSort(0)).toBe('ascending');
    expect(ascending, 'sorted by Field ascending').toEqual([...ascending].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
    await p.sortByField(0);
    await expect.poll(() => p.fieldSort(0), { message: 'Field header inverts the sort', timeout: 5_000 }).toBe('descending');
    expect(await p.fieldOrder(0), 'Field header inverts the order').toEqual([...ascending].reverse());
  });

  test(tcTitle(c.readOnly), tcDetails(c.readOnly, MODULE), async ({ auditDataChangesPage: p, page }, testInfo) => {
    await applyAllureLabels(c.readOnly, MODULE);
    const { record } = await seedPerson(p, testInfo, c.readOnly);
    await p.openRecordAudit('Person', record.id);
    await shot(page, testInfo, 'audit-read-only');
    await expect(p.editControls, 'no edit / delete / save control in the Audit tab').toHaveCount(0);
  });
});
