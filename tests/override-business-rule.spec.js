const { test, expect } = require('../fixtures/fixtures');
const { MODULE, DATA, MISSING_PATHS, overrideCases: c, notAutomated: na } = require('../testData/overrideBusinessRuleData');
const { resolveProjectAccount } = require('../utils/projectAccount');
const { tcDetails, tcTitle, applyAllureLabels, recordTestValues, recordUrl } = require('../utils/testCase');

/**
 * Use case 62529 - Override Business Rule (module CORE). The use case has no screen: an invoking use case raises the interrupt.
 * Entry point used here: View & Edit Project (/Project/Edit/{id}), where Reopen of a terminal project is the invoking use case.
 *
 * 4 automated cases (TC_OBR_001 - TC_OBR_004): the sandbox does not raise the override interface yet, so they prove
 * Project Status is read-only on Completed / Canceled projects, no override dialog or markup appears, an allowed status change is
 * not interrupted, and the Business Rule screens do not exist.
 * Not automated (8 cases, TC_OBR_005 - TC_OBR_012, reasons in testData/overrideBusinessRuleData.js): the dialog content, justification
 * required / optional, completing and declining the override, inactive rule, record not found and the database level rules.
 *
 * Projects are named "Playwright OBR <label> <MMDD-HHmmss>-<random>". NO CLEANUP: every project stays in the sandbox.
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1).
 */

/** Existing Account the projects are created on: { id, name, url }. */
let account;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  account = await resolveProjectAccount(browser);
});

test.describe('Core - Override Business Rule (62529)', () => {
  test.describe.configure({ mode: 'default', timeout: 300_000 });

  /** Creates an Active project on the existing Account and opens its Edit page. Returns { id, url }. */
  async function seedProject({ projectPage, projectEditPage }, testInfo, tc, label) {
    await applyAllureLabels(tc, MODULE);
    const values = DATA.project(label);
    await recordTestValues(testInfo, { 'Project Name': values.projectName, Account: account.name });
    return test.step(`Seed: project "${values.projectName}"`, async () => {
      await projectPage.gotoCreate(account.id);
      await projectPage.fillForm({ projectName: values.projectName, accountId: account.id, details: values.details });
      const record = await projectPage.submitNew();
      await projectEditPage.expectEditOpen();
      await recordUrl(testInfo, record.url, `Project #${record.id}`);
      return record;
    });
  }

  /** Moves the open project to a status and saves it, then re-opens it. */
  async function setStatus(projectEditPage, record, status) {
    await projectEditPage.update({ projectStatus: status });
    await projectEditPage.save();
    await projectEditPage.gotoEdit(record.id);
  }

  async function expectNoOverride(obr) {
    await test.step('Project Status is read-only and no override interface is offered', async () => {
      expect(await obr.statusEditable(), 'Project Status of a terminal project is read-only').toBe(false);
      expect(await obr.dialogAppears(), 'override dialog').toBe(false);
      expect(await obr.overrideMarkupCount(), 'override wording in the page').toBe(0);
    });
  }

  // ================================================================== MF-1 invoke
  test(tcTitle(c.completedNoDialog), tcDetails(c.completedNoDialog, MODULE), async ({ projectPage, projectEditPage, overrideBusinessRulePage: obr }, testInfo) => {
    const record = await seedProject({ projectPage, projectEditPage }, testInfo, c.completedNoDialog, 'Completed');
    await setStatus(projectEditPage, record, 'Completed');
    await expectNoOverride(obr);
  });

  test(tcTitle(c.canceledNoDialog), tcDetails(c.canceledNoDialog, MODULE), async ({ projectPage, projectEditPage, overrideBusinessRulePage: obr }, testInfo) => {
    const record = await seedProject({ projectPage, projectEditPage }, testInfo, c.canceledNoDialog, 'Canceled');
    await setStatus(projectEditPage, record, 'Canceled');
    await expectNoOverride(obr);
  });

  test(tcTitle(c.noInterruptNormalSave), tcDetails(c.noInterruptNormalSave, MODULE), async ({ projectPage, projectEditPage, overrideBusinessRulePage: obr }, testInfo) => {
    const record = await seedProject({ projectPage, projectEditPage }, testInfo, c.noInterruptNormalSave, 'Normal Save');
    await test.step('Change Active to Completed and save', async () => {
      await projectEditPage.update({ projectStatus: 'Completed' });
      await projectEditPage.save();
    });
    expect(await obr.dialogShown(), 'no override dialog after the save').toBe(false);
    await projectEditPage.gotoEdit(record.id);
    expect((await projectEditPage.values()).projectStatus, 'the status change was saved').toBe('Completed');
  });

  // ================================================================== out of scope
  test(tcTitle(c.noScreens), tcDetails(c.noScreens, MODULE), async ({ overrideBusinessRulePage: obr }) => {
    await applyAllureLabels(c.noScreens, MODULE);
    for (const path of MISSING_PATHS) {
      await test.step(`${path} does not exist`, async () => {
        expect(await obr.statusOf(path), `${path} status`).toBe(404);
      });
    }
  });

  // ================================================================== not automated
  for (const tc of Object.values(na)) {
    test.skip(tcTitle(tc), tcDetails(tc, MODULE), async () => { /* see the case description */ });
  }
});
