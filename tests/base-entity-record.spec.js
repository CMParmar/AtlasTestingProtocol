const { test, expect } = require('../fixtures/fixtures');
const { ENTITIES } = require('../pages/core/baseEntityRecordPage');
const { MODULE, SEEDS, MESSAGES, neg, cases: c } = require('../testData/baseEntityRecordData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * 62382 CORE.Base Add, View or Update Entity Record (docs/62382 Base Add, View or Update Entity Record.md).
 * Run on Person; the update / audit, dirty-record and Recently Viewed flows are repeated on Company.
 * Every test creates its own record(s) ("Playwright" keyword + run tag); records are not deleted.
 *
 * Not automated: the Audit tab for a user WITHOUT PERM.CORE.Audit.View and the "lacking permission" affordances of MF-1
 * (need a second, restricted user); whether an entity is listed in CORE.RecentlyViewed.EnabledEntitiesJSON (setting not
 * exposed in the UI - the Recently Viewed cases assume Person and Company are enabled).
 */

const shot = async (page, testInfo, name) => testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
let counter = 0;
/** Unique suffix per seeded record inside the run. */
const next = () => `${Date.now().toString().slice(-6)}${++counter}`;

/** Creates the record of `name` this test works on; returns { name, s (SEEDS entry), record }. */
async function seedRecord(p, testInfo, tcase, name = 'Person') {
  return test.step(`Seed: create the ${name} to work on`, async () => {
    const s = SEEDS[name](next());
    const record = await p.seed(name, s.seed);
    await recordCreated(testInfo, name, tcase, s.seed, record);
    return { name, s, record };
  });
}

test.describe('Base Add, View or Update Entity Record (62382)', () => {
  test.beforeEach(async ({}, testInfo) => {
    knownDefectFor(testInfo, c); // confirmed app deviations (cases with `defect`) are expected to fail
  });

  // ================= MF-1: open detail page =================

  test(tcTitle(c.addMode), tcDetails(c.addMode, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.addMode, MODULE);
    await p.person.gotoCreate();
    const ids = await p.visibleFieldIds();
    await recordTestValues(testInfo, { 'Opened via': ENTITIES.Person.createPath });
    testInfo.annotations.push({ type: 'Observed', description: `Visible fields: ${ids.join(', ')}` });
    await shot(page, testInfo, 'add-mode');
    expect(ids, 'name, handle and e-mail fields shown').toEqual(expect.arrayContaining(['FirstName', 'MiddleName', 'LastName', 'Handle', 'PrimaryEmail']));
    for (const f of [p.person.firstName, p.person.middleName, p.person.lastName, p.person.handle, p.person.email]) await expect(f).toHaveValue('');
    await expect(p.person.addPersonButton, 'Add command shown').toBeVisible();
    await expect(page).toHaveURL(/\/Person\/Create/);
    await expect(p.auditPane, 'no Audit tab content before the record exists').toBeHidden();
    await expect(page.locator('main button.nav-link', { hasText: 'Audit' }), 'no Audit tab in Add mode').toHaveCount(0);
  });

  test(tcTitle(c.editMode), tcDetails(c.editMode, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.editMode, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.editMode);
    await recordTestValues(testInfo, s.seed);
    await p.gotoEdit('Person', record.id);
    await p.person.expectDetails(s.seed);
    await expect(p.saveButtonOf('Person'), 'Save command shown').toBeVisible();
    for (const name of ['Details', 'Audit']) await expect(p.tab(name), `"${name}" tab`).toBeVisible();
    await shot(page, testInfo, 'edit-mode');
  });

  test(tcTitle(c.readOnly), tcDetails(c.readOnly, MODULE), async ({ baseEntityRecordPage: p }, testInfo) => {
    await applyAllureLabels(c.readOnly, MODULE);
    const { record } = await seedRecord(p, testInfo, c.readOnly);
    await p.gotoEdit('Person', record.id);
    const readOnly = await p.readOnlyFieldIds();
    await recordTestValues(testInfo, { 'Read-only fields': readOnly.length ? readOnly.join(', ') : '(none on this page)' });
    for (const id of readOnly) await expect(p.page.locator(`#${id}`), `read-only field #${id} is not editable`).not.toBeEditable();
    for (const f of [p.person.firstName, p.person.middleName, p.person.lastName, p.person.handle, p.person.email]) await expect(f).toBeEditable();
  });

  test(tcTitle(c.auditTabPermission), tcDetails(c.auditTabPermission, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.auditTabPermission, MODULE);
    const { record } = await seedRecord(p, testInfo, c.auditTabPermission);
    await p.gotoEdit('Person', record.id);
    await expect(p.tab('Audit'), 'Audit tab visible').toBeVisible();
    await p.openAudit();
    const headers = await p.auditHeaders();
    await recordTestValues(testInfo, { 'Audit groups': headers.length });
    await shot(page, testInfo, 'audit-tab');
    expect(await p.auditEntries(), 'audit entries listed').not.toHaveLength(0);
  });

  // ================= MF-2 / MF-3: validation =================

  test(tcTitle(c.addValidation), tcDetails(c.addValidation, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.addValidation, MODULE);
    const data = neg.noNameNoEmail.data;
    await recordTestValues(testInfo, data);
    await p.person.gotoCreate();
    await p.person.fillForm(data);
    const result = await p.person.trySubmit(neg.noNameNoEmail.message);
    await shot(page, testInfo, 'add-validation');
    expect(result.saved, 'DEFECT: the record was saved without any name or e-mail').toBe(false);
    await expect(p.validationMessage(neg.noNameNoEmail.message)).toBeVisible();
    await expect(page).toHaveURL(/\/Person\/Create/);
    await expect(p.person.handle, 'entered data kept').toHaveValue(data.handle);
  });

  test(tcTitle(c.editValidation), tcDetails(c.editValidation, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.editValidation, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.editValidation);
    const bad = `${s.seed.email.split('@')[0]}.example.com`;
    await recordTestValues(testInfo, { email: bad });
    await p.gotoEdit('Person', record.id);
    await p.typeInto(p.person.email, bad);
    await p.person.trySave(neg.invalidEmail.message);
    await shot(page, testInfo, 'edit-validation');
    await expect(p.savedMessage, 'DEFECT: the invalid change was saved').toBeHidden();
    await expect(p.validationMessage(neg.invalidEmail.message)).toBeVisible();
    await p.gotoEdit('Person', record.id);
    await expect(p.person.email, 'stored e-mail unchanged').toHaveValue(s.seed.email);
  });

  test(tcTitle(c.validationBanner), tcDetails(c.validationBanner, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.validationBanner, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.validationBanner);
    await p.gotoEdit('Person', record.id);
    await p.typeInto(p.person.email, `${s.seed.email.split('@')[0]}.example.com`);
    await p.person.trySave(neg.invalidEmail.message);
    await shot(page, testInfo, 'validation-message');
    await expect(page.getByText(MESSAGES.validation).filter({ visible: true }).first(), 'CORE-3 message').toBeVisible({ timeout: 5_000 });
  });

  // ================= MF-4 / MF-6: persist, audit, confirm =================

  test(tcTitle(c.insert), tcDetails(c.insert, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.insert, MODULE);
    const s = SEEDS.Person(next());
    await recordTestValues(testInfo, s.seed);
    const record = await p.seed('Person', s.seed);
    await recordCreated(testInfo, 'Person', c.insert, s.seed, record);
    await shot(page, testInfo, 'record-added');
    await expect(page).toHaveURL(/\/Person\/Edit\/\d+/);
    await expect(p.recordAddedMessage.first(), 'add confirmation').toBeVisible();
    await expect(page.getByText(MESSAGES.added).first()).toBeVisible();
    await p.person.expectPersonSaved(s.seed);
  });

  test(tcTitle(c.insertAudit), tcDetails(c.insertAudit, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.insertAudit, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.insertAudit);
    await recordTestValues(testInfo, s.seed);
    await p.gotoEdit('Person', record.id);
    await p.openAudit();
    const entries = await p.auditEntries();
    const headers = await p.auditHeaders();
    await recordTestValues(testInfo, { 'Audit header': headers[0] || '-', 'Audit rows (page 1)': entries.length });
    await shot(page, testInfo, 'insert-audit');
    const row = f => entries.find(e => e.field === f);
    expect(row('FirstName'), 'FirstName audited').toMatchObject({ newValue: s.seed.firstName, action: 'Added' });
    expect(row('LastName'), 'LastName audited').toMatchObject({ newValue: s.seed.lastName, action: 'Added' });
    expect(headers[0], 'audit header names the date and the user').toMatch(/Date:.*changed by\s+\S+/);
  });

  for (const name of Object.keys(ENTITIES)) {
    test(`${tcTitle(c.update)} [${name}]`, tcDetails(c.update, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
      await applyAllureLabels(c.update, MODULE);
      const { s, record } = await seedRecord(p, testInfo, c.update, name);
      const after = { ...s.seed, [s.field]: s.editedValue };
      await recordTestValues(testInfo, { [s.field]: s.editedValue });
      await p.gotoEdit(name, record.id);
      await test.step('Change the field and Save (MF-3, MF-4)', async () => {
        await p.typeInto(p.fieldOf(name), s.editedValue);
        await p.save(name);
        await recordUpdated(testInfo, name, c.update, s.seed, after, { url: page.url(), id: p.recordIdFromUrl() });
      });
      await test.step('Re-open: the change persisted', async () => {
        await p.gotoEdit(name, record.id);
        await expect(p.fieldOf(name)).toHaveValue(s.editedValue);
      });
      await test.step('Audit tab: Changed row with old and new value', async () => {
        await p.openAudit();
        const entries = await p.auditEntries();
        await shot(page, testInfo, 'update-audit');
        expect(entries.find(e => e.field === s.fieldLabel && e.action !== 'Added'), `${s.fieldLabel} change audited (old -> new)`)
          .toMatchObject({ oldValue: s.seed[s.field], newValue: s.editedValue });
      });
    });
  }

  test(tcTitle(c.savedMessage), tcDetails(c.savedMessage, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.savedMessage, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.savedMessage);
    await p.gotoEdit('Person', record.id);
    await p.typeInto(p.person.lastName, s.editedValue);
    await p.save('Person');
    const shown = (await p.successAlert.innerText()).trim();
    await recordTestValues(testInfo, { 'Message shown': shown });
    await shot(page, testInfo, 'saved-message');
    expect(shown, 'CORE-2 confirmation text').toBe(MESSAGES.saved);
  });

  test(tcTitle(c.saveFailure), tcDetails(c.saveFailure, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.saveFailure, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.saveFailure);
    await p.gotoEdit('Person', record.id);
    await p.typeInto(p.person.lastName, s.editedValue);
    let failed = 0;
    await page.route(u => /\/Person\/Edit\//i.test(u.pathname), route => {
      if (route.request().method() !== 'POST') return route.continue();
      failed++;
      return route.fulfill({ status: 500, contentType: 'text/html', body: 'Simulated failure' });
    });
    await test.step('Click Save while the save request fails', async () => {
      await p.person.saveButton.click();
      await page.waitForTimeout(4_000);
    });
    await page.unroute(u => /\/Person\/Edit\//i.test(u.pathname)).catch(() => {});
    await recordTestValues(testInfo, { 'Simulated failure': 'POST save -> HTTP 500', 'Requests failed': failed });
    await shot(page, testInfo, 'save-failed');
    expect(failed, 'the save request was sent').toBeGreaterThan(0);
    await expect(page.getByText(MESSAGES.saveError).filter({ visible: true }).first(), 'CORE-4 message').toBeVisible({ timeout: 5_000 });
    await expect(p.person.lastName, 'entered data retained for a retry').toHaveValue(s.editedValue);
    await p.gotoEdit('Person', record.id).catch(() => {});
    await expect(p.person.lastName, 'stored record unchanged').toHaveValue(s.seed.lastName);
  });

  // ================= MF-5: recently viewed =================

  for (const name of Object.keys(ENTITIES)) {
    test(`${tcTitle(c.recentAdd)} [${name}]`, tcDetails(c.recentAdd, MODULE), async ({ baseEntityRecordPage: p }, testInfo) => {
      await applyAllureLabels(c.recentAdd, MODULE);
      const { record } = await seedRecord(p, testInfo, c.recentAdd, name);
      const href = ENTITIES[name].editPath(record.id);
      // other specs / workers add records for the same user at the same time, so "newest" means among the first entries
      await expect.poll(async () => (await p.recentlyViewedHrefs()).slice(0, 10), { message: 'added record is among the newest Recently Viewed entries', timeout: 15_000 }).toContain(href);
      await recordTestValues(testInfo, { 'Recently Viewed (newest first)': (await p.recentlyViewedHrefs()).slice(0, 3).join(', ') });
    });
  }

  test(tcTitle(c.recentRefresh), tcDetails(c.recentRefresh, MODULE), async ({ baseEntityRecordPage: p }, testInfo) => {
    await applyAllureLabels(c.recentRefresh, MODULE);
    const older = await seedRecord(p, testInfo, c.recentRefresh);
    const newer = await seedRecord(p, testInfo, c.recentRefresh);
    const olderHref = ENTITIES.Person.editPath(older.record.id);
    await expect.poll(async () => (await p.recentlyViewedHrefs())[0], { timeout: 15_000 }).toBe(ENTITIES.Person.editPath(newer.record.id));
    await p.gotoEdit('Person', older.record.id);
    await expect.poll(async () => (await p.recentlyViewedHrefs())[0], { message: 'reopened record moves to the top', timeout: 15_000 }).toBe(olderHref);
    const list = await p.recentlyViewedHrefs();
    await recordTestValues(testInfo, { 'Reopened record': olderHref, 'Entries for it': list.filter(h => h === olderHref).length });
    expect(list.filter(h => h === olderHref), 'listed exactly once').toHaveLength(1);
  });

  // ================= MF-7: navigate away =================

  for (const name of Object.keys(ENTITIES)) {
    test(`${tcTitle(c.dirtyWarn)} [${name}]`, tcDetails(c.dirtyWarn, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
      await applyAllureLabels(c.dirtyWarn, MODULE);
      const { s, record } = await seedRecord(p, testInfo, c.dirtyWarn, name);
      await recordTestValues(testInfo, { [s.field]: s.editedValue });
      await p.gotoEdit(name, record.id);
      await p.typeInto(p.fieldOf(name), s.editedValue);
      const text = await p.dirtyWarningText();
      await shot(page, testInfo, 'unsaved-changes-warning');
      await recordTestValues(testInfo, { 'Warning shown': text || '(none)' });
      expect(text, 'CORE-1 warning shown').toBe(MESSAGES.dirty);
      await expect(p.dirtyModal.locator('.modal-footer [data-action="cancel"]').first()).toBeVisible();
      await expect(p.dirtyModal.locator('.modal-footer [data-action="continue"]')).toBeVisible();
    });
  }

  test(tcTitle(c.dirtyCancel), tcDetails(c.dirtyCancel, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.dirtyCancel, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.dirtyCancel);
    await p.gotoEdit('Person', record.id);
    await p.typeInto(p.person.lastName, s.editedValue);
    expect(await p.dirtyWarningText(), 'warning shown').not.toBe('');
    await p.cancelWarning();
    await expect(page, 'stays on the record').toHaveURL(new RegExp(`/Person/Edit/${record.id}\\b`));
    await expect(p.person.lastName, 'unsaved value preserved').toHaveValue(s.editedValue);
    expect(await p.dirtyWarningText(), 'dirty tracking continues: warned again').not.toBe('');
    await shot(page, testInfo, 'warned-again');
  });

  test(tcTitle(c.dirtyContinue), tcDetails(c.dirtyContinue, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.dirtyContinue, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.dirtyContinue);
    await p.gotoEdit('Person', record.id);
    await p.typeInto(p.person.lastName, s.editedValue);
    expect(await p.dirtyWarningText(), 'warning shown').not.toBe('');
    await p.continueWithoutSaving();
    await expect(page, 'record page left').not.toHaveURL(/\/Person\/Edit\//);
    await p.gotoEdit('Person', record.id);
    await expect(p.person.lastName, 'changes discarded').toHaveValue(s.seed.lastName);
  });

  test(tcTitle(c.noWarnClean), tcDetails(c.noWarnClean, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.noWarnClean, MODULE);
    const { record } = await seedRecord(p, testInfo, c.noWarnClean);
    await p.gotoEdit('Person', record.id);
    await p.leaveLink.click();
    await expect(page, 'left without a warning').not.toHaveURL(/\/Person\/Edit\//);
    await expect(p.dirtyModal).toBeHidden();
  });

  test(tcTitle(c.dirtyResetAfterSave), tcDetails(c.dirtyResetAfterSave, MODULE), async ({ baseEntityRecordPage: p, page }, testInfo) => {
    await applyAllureLabels(c.dirtyResetAfterSave, MODULE);
    const { s, record } = await seedRecord(p, testInfo, c.dirtyResetAfterSave);
    await p.gotoEdit('Person', record.id);
    await p.typeInto(p.person.lastName, s.editedValue);
    await p.save('Person');
    await recordUrl(testInfo, page.url(), 'Saved record');
    const warning = await p.dirtyWarningText();
    expect(warning, 'no warning after the save').toBe('');
    await expect(page).not.toHaveURL(/\/Person\/Edit\//);
  });
});
